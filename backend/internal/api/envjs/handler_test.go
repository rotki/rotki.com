package envjs

import (
	"context"
	"encoding/json"
	"maps"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rotki/rotki.com/backend/internal/config"
)

const (
	scriptPrefix = "window.__ROTKI_ENV__=Object.freeze("
	scriptSuffix = ");\n"
)

func get(t *testing.T, h http.Handler, header http.Header) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequestWithContext(context.Background(), http.MethodGet, "/env.js", nil)
	maps.Copy(req.Header, header)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w
}

// decode returns the object the script assigns, failing on any other shape.
func decode(t *testing.T, body string) map[string]string {
	t.Helper()
	if !strings.HasPrefix(body, scriptPrefix) || !strings.HasSuffix(body, scriptSuffix) {
		t.Fatalf("unexpected script shape: %q", body)
	}
	raw := strings.TrimSuffix(strings.TrimPrefix(body, scriptPrefix), scriptSuffix)
	var values map[string]string
	if err := json.Unmarshal([]byte(raw), &values); err != nil {
		t.Fatalf("decoding %q: %v", raw, err)
	}
	return values
}

func TestHandler_ServesConfiguredValues(t *testing.T) {
	h := NewHandler(&config.Config{
		GoogleClientID:         "google-id",
		MoneriumAuthBaseURL:    "https://api.monerium.app",
		MoneriumClientID:       "monerium-id",
		RecaptchaSiteKey:       "site-key",
		WalletConnectProjectID: "wc-project",
	})

	w := get(t, h, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}
	if ct := w.Header().Get("Content-Type"); ct != "text/javascript; charset=utf-8" {
		t.Errorf("Content-Type = %q", ct)
	}
	if cc := w.Header().Get("Cache-Control"); cc != "no-cache" {
		t.Errorf("Cache-Control = %q", cc)
	}
	if w.Header().Get("ETag") == "" {
		t.Error("expected an ETag")
	}

	want := map[string]string{
		"googleClientId":         "google-id",
		"moneriumAuthBaseUrl":    "https://api.monerium.app",
		"moneriumClientId":       "monerium-id",
		"recaptchaSiteKey":       "site-key",
		"walletConnectProjectId": "wc-project",
	}
	got := decode(t, w.Body.String())
	if len(got) != len(want) {
		t.Errorf("expected %d keys, got %v", len(want), got)
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s = %q, want %q", k, got[k], v)
		}
	}
}

// Unset values are sent empty, so the page falls back to its build value.
func TestHandler_EmptyValues(t *testing.T) {
	h := NewHandler(&config.Config{MoneriumAuthBaseURL: "https://api.monerium.dev"})
	got := decode(t, get(t, h, nil).Body.String())
	if got["googleClientId"] != "" || got["moneriumAuthBaseUrl"] != "https://api.monerium.dev" {
		t.Errorf("unexpected values: %v", got)
	}
}

func TestHandler_NotModified(t *testing.T) {
	h := NewHandler(&config.Config{GoogleClientID: "google-id"})
	etag := get(t, h, nil).Header().Get("ETag")

	w := get(t, h, http.Header{"If-None-Match": {etag}})
	if w.Code != http.StatusNotModified {
		t.Fatalf("expected 304, got %d", w.Code)
	}
	if w.Body.Len() != 0 {
		t.Errorf("expected an empty body, got %q", w.Body.String())
	}
}

// A changed value is a changed body, so the ETag changes and browsers that
// revalidate get the new script.
func TestHandler_ETagFollowsValues(t *testing.T) {
	a := NewHandler(&config.Config{GoogleClientID: "one"})
	b := NewHandler(&config.Config{GoogleClientID: "two"})
	if get(t, a, nil).Header().Get("ETag") == get(t, b, nil).Header().Get("ETag") {
		t.Error("expected different ETags for different values")
	}
}

// A value can never end the script element or inject markup.
func TestScript_EscapesMarkup(t *testing.T) {
	body := Script(Env{GoogleClientID: `</script><script>alert(1)</script>&`})
	for _, bad := range []string{"<", ">", "&"} {
		if strings.Contains(string(body), bad) {
			t.Errorf("script contains %q: %s", bad, body)
		}
	}
	if got := decode(t, string(body))["googleClientId"]; got != `</script><script>alert(1)</script>&` {
		t.Errorf("value did not round-trip: %q", got)
	}
}
