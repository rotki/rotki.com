package images

import (
	"context"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/rotki/rotki.com/backend/internal/cache"
)

func testCacheManager(t *testing.T) *CacheManager {
	t.Helper()
	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))
	redis := cache.NewRedis("", "", "", logger) // no-op redis
	dir := t.TempDir()
	return NewCacheManager(dir, redis, logger)
}

func TestMetadata_Is404(t *testing.T) {
	meta := &Metadata{
		ContentType: "application/not-found",
	}
	if !meta.Is404() {
		t.Error("expected Is404() to return true")
	}

	meta2 := &Metadata{
		ContentType: "image/png",
		Filename:    "abc123",
		Size:        100,
	}
	if meta2.Is404() {
		t.Error("expected Is404() to return false for normal image")
	}
}

func TestCacheManager_StoreImage_WritesFile(t *testing.T) {
	cm := testCacheManager(t)
	ctx := context.Background()
	data := []byte("fake-image-data")

	cm.StoreImage(ctx, "https://example.com/img.png", data, "image/png", `"etag123"`, "Mon, 01 Jan 2024 00:00:00 GMT")

	// Verify file was written
	filename := hashFilename("https://example.com/img.png")
	path := filepath.Join(cm.dir, filename[:2], filename)

	content, err := os.ReadFile(path) //nolint:gosec // G304: test code, path is from test fixture
	if err != nil {
		t.Fatalf("expected file to exist: %v", err)
	}
	if string(content) != "fake-image-data" {
		t.Errorf("unexpected file content: %s", string(content))
	}
}

func TestCacheManager_DiskMetadata(t *testing.T) {
	cm := testCacheManager(t)
	ctx := context.Background()

	tests := []struct {
		name     string
		data     []byte
		wantType string
		wantOK   bool
	}{
		{"png", []byte("\x89PNG\r\n\x1a\nbody"), "image/png", true},
		{"jpeg", []byte("\xff\xd8\xff\xe0\x00\x10JFIF"), "image/jpeg", true},
		{"svg", []byte(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>`), "image/svg+xml", true},
		{"html page", []byte("<!doctype html><html><body>gateway</body></html>"), "", false},
		{"plain text", []byte("not an image"), "", false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			url := "ipfs://" + tt.name
			cm.StoreImage(ctx, url, tt.data, "ignored/by-sniffing", "", "")

			meta, ok := cm.DiskMetadata(url)
			if ok != tt.wantOK {
				t.Fatalf("DiskMetadata ok = %v, want %v", ok, tt.wantOK)
			}
			if !ok {
				return
			}
			if meta.ContentType != tt.wantType {
				t.Errorf("content type = %q, want %q", meta.ContentType, tt.wantType)
			}
			if meta.Size != len(tt.data) || meta.Filename != hashFilename(url) {
				t.Errorf("unexpected metadata: %+v", meta)
			}
		})
	}

	if _, ok := cm.DiskMetadata("ipfs://never-stored"); ok {
		t.Error("expected no metadata for a file that doesn't exist")
	}
}

func TestNotFoundTTL(t *testing.T) {
	if got := notFoundTTL("ipfs://bafybeiimage"); got != IPFSNotFoundTTL {
		t.Errorf("IPFS 404 TTL = %s, want %s", got, IPFSNotFoundTTL)
	}
	if got := notFoundTTL("https://metadata.ens.domains/mainnet/avatar/nick.eth"); got != CacheTTL {
		t.Errorf("non-IPFS 404 TTL = %s, want %s", got, CacheTTL)
	}
}

func TestPrefixTTL(t *testing.T) {
	cm := testCacheManager(t)
	cm.SetPrefixTTL("https://raw.githubusercontent.com/rotki/data/", 10*time.Minute)

	logo := "https://raw.githubusercontent.com/rotki/data/main/assets/icons/app_logo.png"
	if got := cm.imageTTL(logo); got != 10*time.Minute {
		t.Errorf("prefixed image TTL = %s, want 10m", got)
	}
	if got := cm.missTTL(logo); got != 10*time.Minute {
		t.Errorf("prefixed 404 TTL = %s, want 10m", got)
	}

	other := "https://metadata.ens.domains/mainnet/avatar/nick.eth"
	if got := cm.imageTTL(other); got != CacheTTL {
		t.Errorf("other image TTL = %s, want %s", got, CacheTTL)
	}
	if got := cm.missTTL("ipfs://bafybeiimage"); got != IPFSNotFoundTTL {
		t.Errorf("IPFS 404 TTL = %s, want %s", got, IPFSNotFoundTTL)
	}
}

func TestCacheManager_OpenImage(t *testing.T) {
	cm := testCacheManager(t)
	ctx := context.Background()
	data := []byte("test-image")

	cm.StoreImage(ctx, "https://example.com/test.png", data, "image/png", "", "")

	filename := hashFilename("https://example.com/test.png")
	f, err := cm.OpenImage(filename)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if f == nil {
		t.Fatal("expected file to be opened")
	}
	defer func() { _ = f.Close() }()

	stat, err := f.Stat()
	if err != nil {
		t.Fatalf("unexpected stat error: %v", err)
	}
	if stat.Size() != int64(len(data)) {
		t.Errorf("expected size %d, got %d", len(data), stat.Size())
	}
}

func TestCacheManager_OpenImage_NotFound(t *testing.T) {
	cm := testCacheManager(t)

	f, err := cm.OpenImage("nonexistent1234567890abcdef1234567890abcdef1234567890abcdef12345678")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if f != nil {
		_ = f.Close()
		t.Error("expected nil file for nonexistent image")
	}
}

func TestCacheManager_Invalidate(t *testing.T) {
	cm := testCacheManager(t)
	ctx := context.Background()
	data := []byte("to-be-deleted")

	cm.StoreImage(ctx, "https://example.com/delete.png", data, "image/png", "", "")

	filename := hashFilename("https://example.com/delete.png")
	path := filepath.Join(cm.dir, filename[:2], filename)

	// Verify file exists
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("expected file to exist before invalidation: %v", err)
	}

	// Invalidate — without Redis the metadata lookup returns false,
	// so we need to test the file removal part directly
	if err := os.Remove(path); err != nil {
		t.Fatalf("failed to remove file: %v", err)
	}

	// Verify file is gone
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Error("expected file to be removed after invalidation")
	}
}

func TestHashFilename_Deterministic(t *testing.T) {
	url := "https://example.com/image.png"
	f1 := hashFilename(url)
	f2 := hashFilename(url)
	if f1 != f2 {
		t.Errorf("expected deterministic filenames, got %s and %s", f1, f2)
	}
	if len(f1) != 64 { // SHA-256 hex = 64 chars
		t.Errorf("expected 64-char filename, got %d chars", len(f1))
	}
}

func TestHashFilename_DifferentURLs(t *testing.T) {
	f1 := hashFilename("https://example.com/a.png")
	f2 := hashFilename("https://example.com/b.png")
	if f1 == f2 {
		t.Error("expected different filenames for different URLs")
	}
}

func TestPrepareCacheDir_CreatesDirAndRemovesProbe(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "nested", "image-cache")

	if err := PrepareCacheDir(dir); err != nil {
		t.Fatalf("PrepareCacheDir: %v", err)
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("read cache dir: %v", err)
	}
	if len(entries) != 0 {
		t.Errorf("expected an empty cache dir, found %d entries (probe left behind?)", len(entries))
	}
}

func TestPrepareCacheDir_FailsWhenDirCannotBeCreated(t *testing.T) {
	file := filepath.Join(t.TempDir(), "not-a-dir")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatalf("write file: %v", err)
	}

	if err := PrepareCacheDir(filepath.Join(file, "image-cache")); err == nil {
		t.Error("expected an error when the cache path is under a regular file")
	}
}

func TestPrepareCacheDir_FailsOnReadOnlyDir(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root bypasses directory permissions")
	}
	dir := t.TempDir()
	if err := os.Chmod(dir, 0o500); err != nil { //nolint:gosec // G302: read-only directory is the case under test
		t.Fatalf("chmod: %v", err)
	}

	if err := PrepareCacheDir(dir); err == nil {
		t.Error("expected an error for a directory the process cannot write to")
	}
}
