// Package images provides image fetching, caching, and proxy services.
package images

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/rotki/rotki.com/backend/internal/cache"
	"github.com/rotki/rotki.com/backend/internal/nft"
)

// Metadata holds cached image metadata stored in Redis.
type Metadata struct {
	ContentType  string `json:"contentType"`
	ETag         string `json:"etag,omitempty"`
	LastModified string `json:"lastModified,omitempty"`
	Filename     string `json:"filename"`
	Size         int    `json:"size"`
	CachedAt     string `json:"cachedAt"`
}

// Is404 returns true if this metadata represents a cached 404 response.
func (m *Metadata) Is404() bool {
	return m.Filename == "" && m.ContentType == "application/not-found"
}

// CacheManager handles filesystem-based image storage with Redis metadata.
type CacheManager struct {
	dir    string
	redis  *cache.Redis
	logger *slog.Logger

	prefixTTLMu sync.RWMutex
	prefixTTLs  []prefixTTL
}

// prefixTTL keeps images under a URL prefix for a shorter time than CacheTTL.
type prefixTTL struct {
	prefix string
	ttl    time.Duration
}

// SetPrefixTTL caches images and 404s whose URL starts with prefix for ttl instead of
// CacheTTL, for upstreams that change a file in place. A failed refetch after the entry
// expires still serves the copy on disk.
func (m *CacheManager) SetPrefixTTL(prefix string, ttl time.Duration) {
	m.prefixTTLMu.Lock()
	defer m.prefixTTLMu.Unlock()
	m.prefixTTLs = append(m.prefixTTLs, prefixTTL{prefix: prefix, ttl: ttl})
}

// prefixTTLFor returns the TTL registered for the URL's prefix, if any.
func (m *CacheManager) prefixTTLFor(url string) (time.Duration, bool) {
	m.prefixTTLMu.RLock()
	defer m.prefixTTLMu.RUnlock()
	for _, p := range m.prefixTTLs {
		if strings.HasPrefix(url, p.prefix) {
			return p.ttl, true
		}
	}
	return 0, false
}

// NewCacheManager creates a new image cache manager.
// The dir must already exist.
func NewCacheManager(dir string, redis *cache.Redis, logger *slog.Logger) *CacheManager {
	return &CacheManager{
		dir:    dir,
		redis:  redis,
		logger: logger.With("component", "image-cache"),
	}
}

// PrepareCacheDir creates dir if needed and checks the process can write to it,
// since MkdirAll succeeds on an existing directory it cannot write to.
func PrepareCacheDir(dir string) error {
	if err := os.MkdirAll(dir, dirPermissions); err != nil {
		return fmt.Errorf("create image cache directory: %w", err)
	}
	probe, err := os.CreateTemp(dir, ".write-probe-*")
	if err != nil {
		return fmt.Errorf("image cache directory is not writable: %w", err)
	}
	_ = probe.Close()
	if err := os.Remove(probe.Name()); err != nil {
		return fmt.Errorf("remove image cache write probe: %w", err)
	}
	return nil
}

// metadataKey returns the Redis key for image metadata.
func (m *CacheManager) metadataKey(url string) string {
	return nft.ImageCacheKey(url) + ":metadata"
}

// hashFilename returns a SHA-256 hex filename for a URL.
func hashFilename(url string) string {
	h := sha256.Sum256([]byte(url))
	return hex.EncodeToString(h[:])
}

// filePath returns the full filesystem path for a cached image.
// Uses a 2-char prefix subdirectory to avoid flat directories with many files.
func (m *CacheManager) filePath(filename string) string {
	return filepath.Join(m.dir, filename[:2], filename)
}

// GetMetadata retrieves cached image metadata from Redis.
func (m *CacheManager) GetMetadata(ctx context.Context, url string) (*Metadata, bool) {
	key := m.metadataKey(url)
	var meta Metadata
	if m.redis.Get(ctx, key, &meta) {
		return &meta, true
	}
	return nil, false
}

// SetMetadata stores image metadata in Redis.
func (m *CacheManager) SetMetadata(ctx context.Context, url string, meta *Metadata) {
	m.setMetadata(ctx, url, meta, m.imageTTL(url))
}

// imageTTL is how long a stored image's metadata is kept.
func (m *CacheManager) imageTTL(url string) time.Duration {
	if ttl, ok := m.prefixTTLFor(url); ok {
		return ttl
	}
	return CacheTTL
}

// missTTL is how long a 404 is kept: a registered prefix TTL, else notFoundTTL.
func (m *CacheManager) missTTL(url string) time.Duration {
	if ttl, ok := m.prefixTTLFor(url); ok {
		return ttl
	}
	return notFoundTTL(url)
}

func (m *CacheManager) setMetadata(ctx context.Context, url string, meta *Metadata, ttl time.Duration) {
	key := m.metadataKey(url)
	if err := m.redis.Set(ctx, key, meta, ttl); err != nil {
		m.logger.Error("failed to cache image metadata", "url", url, "error", err)
	}
}

// notFoundTTL is how long a 404 is cached. IPFS content can be pinned shortly after a
// release publishes its metadata, so an IPFS miss is only remembered briefly.
func notFoundTTL(url string) time.Duration {
	if isContentAddressed(url) {
		return IPFSNotFoundTTL
	}
	return CacheTTL
}

// OpenImage opens a cached image file for reading.
// Returns the open file or nil if the file doesn't exist.
func (m *CacheManager) OpenImage(filename string) (*os.File, error) {
	path := m.filePath(filename)
	f, err := os.Open(path) //nolint:gosec // G304: path is SHA-256 hash derived from URL, not user-controlled
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, fmt.Errorf("open cached image: %w", err)
	}
	return f, nil
}

// StoreImage writes image data to disk and stores metadata in Redis.
// The write is atomic: data goes to a temp file first, then renamed.
func (m *CacheManager) StoreImage(ctx context.Context, url string, data []byte, contentType, etag, lastModified string) {
	filename := hashFilename(url)
	path := m.filePath(filename)

	// Ensure subdirectory exists
	subdir := filepath.Dir(path)
	if err := os.MkdirAll(subdir, dirPermissions); err != nil { //nolint:gosec // G703: path is SHA-256 hash, not user input
		m.logger.Error("failed to create cache subdir", "path", subdir, "error", err)
		return
	}

	// Atomic write: temp file + rename
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, filePermissions); err != nil { //nolint:gosec // G703: path is SHA-256 hash, not user input
		m.logger.Error("failed to write image temp file", "path", tmp, "error", err)
		return
	}
	if err := os.Rename(tmp, path); err != nil { //nolint:gosec // G703: path is SHA-256 hash, not user input
		m.logger.Error("failed to rename image file", "from", tmp, "to", path, "error", err)
		_ = os.Remove(tmp) //nolint:gosec // G703: cleaning up temp file from SHA-256 path
		return
	}

	meta := &Metadata{
		ContentType:  contentType,
		ETag:         etag,
		LastModified: lastModified,
		Filename:     filename,
		Size:         len(data),
		CachedAt:     time.Now().UTC().Format(time.RFC3339),
	}
	m.SetMetadata(ctx, url, meta)
	m.logger.Debug("stored image", "url", url, "bytes", len(data), "file", filename)
}

// Store404 caches a 404 response to avoid repeated upstream requests.
func (m *CacheManager) Store404(ctx context.Context, url, etag, lastModified string) {
	meta := &Metadata{
		ContentType:  "application/not-found",
		ETag:         etag,
		LastModified: lastModified,
		CachedAt:     time.Now().UTC().Format(time.RFC3339),
	}
	ttl := m.missTTL(url)
	m.setMetadata(ctx, url, meta, ttl)
	m.logger.Debug("cached 404 response", "url", url, "ttl", ttl)
}

// DiskMetadata builds metadata for an image file that is still on disk after its Redis
// metadata is gone (expired, evicted, or cleared on a release). The content type is
// sniffed from the file; files that aren't a supported image type are ignored.
// No metadata is written: callers decide whether to store the rebuilt metadata.
func (m *CacheManager) DiskMetadata(url string) (*Metadata, bool) {
	filename := hashFilename(url)
	m.adoptLegacyFile(url, filename)
	f, err := m.OpenImage(filename)
	if err != nil || f == nil {
		return nil, false
	}
	defer func() { _ = f.Close() }()

	stat, err := f.Stat()
	if err != nil || stat.Size() == 0 {
		return nil, false
	}

	head := make([]byte, 512)
	n, err := io.ReadFull(f, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return nil, false
	}

	contentType := sniffImageType(head[:n])
	if !isAllowedContentType(contentType) {
		return nil, false
	}

	return &Metadata{
		ContentType: contentType,
		Filename:    filename,
		Size:        int(stat.Size()),
		CachedAt:    stat.ModTime().UTC().Format(time.RFC3339),
	}, true
}

// legacyIPFSPrefix is the gateway prefix ipfs:// image URLs used to be rewritten to before
// being cached, so files stored before 2026-10 are named after the hash of that URL.
const legacyIPFSPrefix = "https://ipfs.io/ipfs/"

// adoptLegacyFile renames the file of an ipfs:// image stored under its legacy name to
// its current one, so it is reused instead of fetched again. Redis metadata from before
// the rename still names the legacy file and keeps serving it until it expires; the
// rename only happens when that metadata is gone. It can be removed once the caches
// in use no longer hold legacy files (the cost is one refetch per remaining image).
func (m *CacheManager) adoptLegacyFile(url, filename string) {
	rest, ok := strings.CutPrefix(url, "ipfs://")
	if !ok {
		return
	}
	path := m.filePath(filename)
	if _, err := os.Stat(path); err == nil { //nolint:gosec // G703: path is SHA-256 hash, not user input
		return
	}
	legacy := m.filePath(hashFilename(legacyIPFSPrefix + rest))
	if _, err := os.Stat(legacy); err != nil { //nolint:gosec // G703: path is SHA-256 hash, not user input
		return
	}

	if err := os.MkdirAll(filepath.Dir(path), dirPermissions); err != nil { //nolint:gosec // G703: path is SHA-256 hash, not user input
		m.logger.Error("failed to create cache subdir", "path", filepath.Dir(path), "error", err)
		return
	}
	if err := os.Rename(legacy, path); err != nil { //nolint:gosec // G703: path is SHA-256 hash, not user input
		m.logger.Error("failed to rename legacy image file", "from", legacy, "to", path, "error", err)
		return
	}
	m.logger.Info("renamed legacy image file", "url", url, "file", filename)
}

// sniffImageType detects an image media type from the first bytes of a file.
// http.DetectContentType doesn't recognise SVG, so markup containing <svg is treated as SVG.
func sniffImageType(head []byte) string {
	detected := http.DetectContentType(head)
	mediaType, _, _ := strings.Cut(detected, ";")
	if strings.HasPrefix(mediaType, "image/") {
		return mediaType
	}
	if bytes.Contains(bytes.ToLower(head), []byte("<svg")) {
		return "image/svg+xml"
	}
	return mediaType
}

// Invalidate removes the cached file and Redis metadata for an image.
func (m *CacheManager) Invalidate(ctx context.Context, url string) {
	meta, ok := m.GetMetadata(ctx, url)
	if !ok {
		return
	}

	if meta.Filename != "" {
		path := m.filePath(meta.Filename)
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			m.logger.Error("failed to remove cached image", "path", path, "error", err)
		}
	}
	_ = m.redis.Delete(ctx, m.metadataKey(url))
	m.logger.Debug("invalidated image cache", "url", url)
}
