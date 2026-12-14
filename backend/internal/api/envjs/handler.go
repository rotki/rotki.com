// Package envjs serves /env.js, the public values the pages read at runtime
// instead of from the build, so changing one needs no new image.
package envjs

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/rotki/rotki.com/backend/internal/config"
)

// Env is the object /env.js assigns to window.__ROTKI_ENV__. The keys match
// RuntimeEnv in packages/website/app/utils/runtime-env.ts. An empty value
// tells the page to use the value it was built with.
type Env struct {
	GoogleClientID         string `json:"googleClientId"`
	MoneriumAuthBaseURL    string `json:"moneriumAuthBaseUrl"`
	MoneriumClientID       string `json:"moneriumClientId"`
	RecaptchaSiteKey       string `json:"recaptchaSiteKey"`
	WalletConnectProjectID string `json:"walletConnectProjectId"`
}

// FromConfig picks the public values out of the server configuration. The
// Monerium URL is the one the token exchange uses, so the login page and the
// server always talk to the same Monerium environment.
func FromConfig(cfg *config.Config) Env {
	return Env{
		GoogleClientID:         cfg.GoogleClientID,
		MoneriumAuthBaseURL:    cfg.MoneriumAuthBaseURL,
		MoneriumClientID:       cfg.MoneriumClientID,
		RecaptchaSiteKey:       cfg.RecaptchaSiteKey,
		WalletConnectProjectID: cfg.WalletConnectProjectID,
	}
}

// Script renders env as a classic script. json.Marshal escapes <, > and &, so
// no value can close the script or start markup.
func Script(env Env) []byte {
	data, err := json.Marshal(env)
	if err != nil {
		// Env holds only strings, which always encode.
		panic(fmt.Sprintf("encoding env.js: %v", err))
	}
	return fmt.Appendf(nil, "window.__ROTKI_ENV__=Object.freeze(%s);\n", data)
}

// NewHandler returns a handler for GET /env.js. The values only change with a
// restart, so the body and its ETag are built once. no-cache makes browsers
// revalidate on every page load and get a 304 while nothing changed, so a new
// value is picked up by the next load after a deploy.
func NewHandler(cfg *config.Config) http.Handler {
	body := Script(FromConfig(cfg))
	sum := sha256.Sum256(body)
	etag := `"` + hex.EncodeToString(sum[:8]) + `"`

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("ETag", etag)
		// ServeContent answers If-None-Match with a 304 and handles HEAD.
		http.ServeContent(w, r, "env.js", time.Time{}, bytes.NewReader(body))
	})
}
