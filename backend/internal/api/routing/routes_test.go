package routing

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/rotki/rotki.com/backend/internal/api/appconfig"
	"github.com/rotki/rotki.com/backend/internal/cache"
	"github.com/rotki/rotki.com/backend/internal/config"
)

func testRegister(mux *http.ServeMux, cfg *config.Config, logger *slog.Logger) {
	mem := cache.NewMemory()
	red := cache.NewRedis("", "", "", logger)
	lck := cache.NewLock(red, logger)
	Register(mux, cfg, logger, mem, red, lck)
}

func TestRobotsTxt(t *testing.T) {
	cfg := &config.Config{
		BaseURL:       "https://rotki.com",
		ImageCacheDir: t.TempDir(),
	}

	mux := http.NewServeMux()
	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))
	testRegister(mux, cfg, logger)

	req := httptest.NewRequestWithContext(context.Background(), http.MethodGet, "/robots.txt", nil)
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}

	body := w.Body.String()
	for _, s := range []string{"Disallow: /checkout/pay/method", "Disallow: /login", "Disallow: /health", "Sitemap:"} {
		if !strings.Contains(body, s) {
			t.Errorf("expected body to contain %q, got:\n%s", s, body)
		}
	}

	ct := w.Header().Get("Content-Type")
	if !strings.HasPrefix(ct, "text/plain") {
		t.Errorf("expected Content-Type text/plain, got %q", ct)
	}
}

func TestBespoke_ReturnsGone(t *testing.T) {
	cfg := &config.Config{BaseURL: "https://rotki.com", ImageCacheDir: t.TempDir()}
	mux := http.NewServeMux()
	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))
	testRegister(mux, cfg, logger)

	req := httptest.NewRequestWithContext(context.Background(), http.MethodGet, "/bespoke", nil)
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, req)

	if w.Code != http.StatusGone {
		t.Fatalf("expected 410, got %d", w.Code)
	}
}

func TestPermanentRedirects(t *testing.T) {
	cfg := &config.Config{BaseURL: "https://rotki.com", ImageCacheDir: t.TempDir()}
	mux := http.NewServeMux()
	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))
	testRegister(mux, cfg, logger)

	tests := []struct {
		from string
		to   string
	}{
		{"/sponsor", "/sponsor/mint"},
		{"/home/payment-methods", "/home/billing"},
		{"/home/saved-cards", "/home/billing"},
		{"/home/customer-information", "/home/billing"},
		{"/home/address", "/home/billing"},
		{"/home/email-preferences", "/home/account-details"},
		// Campaign tags and referral codes are carried over; everything else is dropped.
		{"/sponsor?utm_source=newsletter&utm_campaign=autumn", "/sponsor/mint?utm_campaign=autumn&utm_source=newsletter"},
		{"/sponsor?ref=CODE1&gclid=x&token=secret", "/sponsor/mint?ref=CODE1"},
		{"/sponsor?gclid=x", "/sponsor/mint"},
		{"/sponsor?utm_source=a&utm_source=b", "/sponsor/mint?utm_source=a"},
		{"/sponsor?utm_source=%20%20&utm_medium=email", "/sponsor/mint?utm_medium=email"},
		{"/sponsor?utm_source=a%26b%3Dc", "/sponsor/mint?utm_source=a%26b%3Dc"},
		{"/sponsor?utm_source=" + strings.Repeat("a", 300), "/sponsor/mint?utm_source=" + strings.Repeat("a", 200)},
	}

	for _, tt := range tests {
		t.Run(tt.from, func(t *testing.T) {
			req := httptest.NewRequestWithContext(context.Background(), http.MethodGet, tt.from, nil)
			w := httptest.NewRecorder()
			mux.ServeHTTP(w, req)

			if w.Code != http.StatusMovedPermanently {
				t.Fatalf("expected 301, got %d", w.Code)
			}
			if got := w.Header().Get("Location"); got != tt.to {
				t.Errorf("expected Location %q, got %q", tt.to, got)
			}
		})
	}
}

func TestConfigEndpoint(t *testing.T) {
	tests := []struct {
		name               string
		sponsorshipEnabled bool
	}{
		{"enabled", true},
		{"disabled", false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg := &config.Config{
				BaseURL:            "https://rotki.com",
				ImageCacheDir:      t.TempDir(),
				SponsorshipEnabled: tt.sponsorshipEnabled,
			}
			mux := http.NewServeMux()
			logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))
			testRegister(mux, cfg, logger)

			req := httptest.NewRequestWithContext(context.Background(), http.MethodGet, "/api/config", nil)
			w := httptest.NewRecorder()
			mux.ServeHTTP(w, req)

			if w.Code != http.StatusOK {
				t.Fatalf("expected 200, got %d", w.Code)
			}

			var resp appconfig.Response
			if err := json.NewDecoder(w.Body).Decode(&resp); err != nil {
				t.Fatalf("failed to decode response: %v", err)
			}

			if resp.SponsorshipEnabled != tt.sponsorshipEnabled {
				t.Errorf("expected sponsorshipEnabled=%v, got %v", tt.sponsorshipEnabled, resp.SponsorshipEnabled)
			}
		})
	}
}
