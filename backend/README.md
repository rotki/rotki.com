# rotki.com Go Backend

A lightweight Go server that serves the static Nuxt-generated site and a small set of `/api` routes (OAuth token exchange, NFT sponsorship, ENS avatars, releases, the seasonal logo and homepage messages, CSP and payment error reports).

It does not serve `/webapi` or `/media` in production: Traefik routes those to the Python backend. In dev mode it can proxy them to a remote backend (`PROXY_DOMAIN`).

## Quick Start

```bash
# Development (recommended — runs both in parallel from repo root)
make dev

# Or manually in two terminals:
# Terminal 1: Start Nuxt dev server on port 3001
make dev-web

# Terminal 2: Start Go backend on port 3000, proxying to Nuxt
make dev-go

# Open http://localhost:3000 — Go handles API routes, proxies pages/assets to Nuxt

# Production (Docker)
make build
STATIC_DIR=../dist ./server

# Local production-like setup (with rotkehlchen-web docker-compose)
cd .. && pnpm run build        # Nuxt SSG → .output/public/
cd backend && make build        # Go binary → ./server
PORT=3000 \
  STATIC_DIR=../.output/public \
  BASE_URL=https://localhost \
  LOG_LEVEL=debug \
  REDIS_HOST=localhost \
  REDIS_PASSWORD=<your-redis-password> \
  TLS_SKIP_VERIFY=true \
  ./server
```

## Requirements

- Go 1.27+
- golangci-lint v2 (for linting)
- Redis (optional — used for L2 cache; falls back to memory-only if unavailable)

## Environment Variables

| Variable                    | Default                    | Dev default             | Description                                                                |
| --------------------------- | -------------------------- | ----------------------- | -------------------------------------------------------------------------- |
| `PORT`                      | `4000`                     | `3000`                  | HTTP listen port                                                           |
| `STATIC_DIR`                | `./dist`                   | `./dist`                | Path to Nuxt-generated static files                                        |
| `BASE_URL`                  | `http://localhost:{PORT}`  | `http://localhost:3000` | Public base URL                                                            |
| `GOOGLE_CLIENT_SECRET`      | _(empty)_                  |                         | Google OAuth client secret                                                 |
| `MONERIUM_CLIENT_SECRET`    | _(empty)_                  |                         | Monerium OAuth client secret                                               |
| `MONERIUM_AUTH_BASE_URL`    | `https://api.monerium.dev` |                         | Monerium auth API base URL, for the token exchange and in `/env.js`        |
| `MONERIUM_CLIENT_ID`        | _(empty)_                  |                         | Monerium authorization code flow client ID, in `/env.js`                   |
| `GOOGLE_CLIENT_ID`          | _(empty)_                  |                         | Google OAuth client ID, in `/env.js`                                       |
| `RECAPTCHA_SITE_KEY`        | _(empty)_                  |                         | reCAPTCHA site key, in `/env.js`                                           |
| `WALLET_CONNECT_PROJECT_ID` | _(empty)_                  |                         | WalletConnect project ID, in `/env.js`                                     |
| `REDIS_HOST`                | _(empty)_                  |                         | Redis address (e.g. `localhost:6379`)                                      |
| `REDIS_USERNAME`            | _(empty)_                  |                         | Redis ACL user; empty logs in as the `default` user                        |
| `REDIS_PASSWORD`            | _(empty)_                  |                         | Redis password                                                             |
| `IMAGE_CACHE_DIR`           | `./image-cache`            |                         | Directory for filesystem image cache                                       |
| `IPFS_GATEWAYS`             | _(built-in list)_          |                         | Comma-separated https IPFS gateways in fallback order (`internal/ipfs`)    |
| `DEV_MODE`                  | `false`                    |                         | Enable dev-only features (changes defaults below)                          |
| `NUXT_DEV_URL`              | _(empty)_                  | `http://localhost:3001` | Nuxt dev server URL — proxies pages/assets instead of serving static files |
| `PROXY_DOMAIN`              | _(empty)_                  |                         | Dev only: backend domain for the `/webapi` + `/media` reverse proxy        |
| `PROXY_INSECURE`            | `false`                    |                         | Dev only: use HTTP instead of HTTPS for that proxy                         |
| `TLS_SKIP_VERIFY`           | `false`                    |                         | Skip TLS certificate verification for backend API calls (NFT config)       |
| `LOG_LEVEL`                 | `info`                     |                         | Log level: `debug`, `info`, `warn`, `error`                                |
| `GITHUB_WEBHOOK_SECRET`     | _(empty)_                  |                         | Shared secret for GitHub webhook signature verification                    |
| `SPONSORSHIP_ENABLED`       | `false`                    |                         | Expose sponsorship as enabled via `/api/config` (frontend feature flag)    |
| `MAINTENANCE`               | `false`                    |                         | Expose maintenance mode via `/api/config` (frontend feature flag)          |
| `TESTING`                   | `false`                    |                         | Expose testing mode via `/api/config` (frontend feature flag)              |
| `CAMPAIGN_CODE`             | _(empty)_                  |                         | Sitewide discount campaign code exposed via `/api/config`                  |
| `CAMPAIGN_PERCENT`          | `0`                        |                         | Campaign percentage off (1-100, required when `CAMPAIGN_CODE` is set)      |
| `CAMPAIGN_START`            | _(empty)_                  |                         | Campaign start (RFC 3339, e.g. `2026-07-01T00:00:00Z`; empty = unbounded)  |
| `CAMPAIGN_END`              | _(empty)_                  |                         | Campaign end (RFC 3339; empty = unbounded)                                 |

### Secrets from files (Docker swarm secrets)

`GOOGLE_CLIENT_SECRET`, `MONERIUM_CLIENT_SECRET`, `REDIS_PASSWORD` and `GITHUB_WEBHOOK_SECRET`
also accept a `_FILE` variant holding a path to read the value from, for example
`REDIS_PASSWORD_FILE=/run/secrets/redis_password`. Trailing newlines in the file are trimmed.
Setting both the plain variable and its `_FILE` variant is a startup error, and so is an empty
file or one over 64 KiB. The plain variables keep working, so local setups and `.env` files
need no change.

```yaml
services:
  app:
    image: <rotki.com image>
    environment:
      GOOGLE_CLIENT_SECRET_FILE: /run/secrets/google_client_secret
      MONERIUM_CLIENT_SECRET_FILE: /run/secrets/monerium_client_secret
      REDIS_PASSWORD_FILE: /run/secrets/redis_password
      GITHUB_WEBHOOK_SECRET_FILE: /run/secrets/github_webhook_secret
    secrets:
      - google_client_secret
      - monerium_client_secret
      - redis_password
      - github_webhook_secret

secrets:
  google_client_secret:
    external: true
  monerium_client_secret:
    external: true
  redis_password:
    external: true
  github_webhook_secret:
    external: true
```

Create each one with `printf '%s' "$VALUE" | docker secret create redis_password -`.

The campaign variables only advertise a code: the discount itself comes from the Python
backend. Before enabling a campaign, create a percentage `Discount` there whose `code_name`
matches `CAMPAIGN_CODE` exactly (the lookup is case-sensitive), whose amount equals
`CAMPAIGN_PERCENT`, and whose `valid_until` matches `CAMPAIGN_END`, with enough `uses_left`.
Otherwise the ribbon promises a discount checkout does not give. `CAMPAIGN_END` is the
instant the offer stops, so use midnight UTC: the site shows the day before it as the last day.

### Public values in `/env.js`

`/env.js` sets `window.__ROTKI_ENV__` from `GOOGLE_CLIENT_ID`, `MONERIUM_AUTH_BASE_URL`,
`MONERIUM_CLIENT_ID`, `RECAPTCHA_SITE_KEY` and `WALLET_CONNECT_PROJECT_ID`, so changing one
needs a restart, not a new image. Every page loads it as a deferred script placed before the
app module, so it runs first (`app.head` in `packages/website/nuxt.config.ts`), and
`useRuntimeEnv()` reads it. A value that is unset here is sent empty, and the page then uses the
`NUXT_PUBLIC_*` value it was built with.

The Monerium URL is the exception: `MONERIUM_AUTH_BASE_URL` has a default, so it is never empty
and `NUXT_PUBLIC_MONERIUM_AUTH_BASE_URL` only matters when Nuxt serves a page alone. That keeps
the login page and the token exchange on the same Monerium environment. Set it to
`https://api.monerium.app` in production. The client ID still falls back to the build value, and
the token exchange sends whichever client ID the page used, so set `MONERIUM_CLIENT_ID` for the
same environment as the URL.

Keep the `NUXT_PUBLIC_*` build arguments until every environment runs a release that serves
`/env.js`. During a start-first update the old task can still answer the request with a 404,
and the page then needs the build values.

The body is built once at startup and sent with `Cache-Control: no-cache` and an ETag:
browsers revalidate it on each page load and get a 304 until the values change. It is served
in dev mode too, ahead of the Nuxt proxy. When Nuxt serves a page alone (port 3001),
`packages/website/public/env.js` stands in and sets nothing.

## Architecture

```
cmd/server/main.go          Entry point, config loading, graceful shutdown
internal/
  config/                    Environment-based configuration
  server/                    HTTP server, middleware (security headers, recovery, access log)
    static.go                Static file serving with SPA fallback and cache control
    security.go              Default security headers
  api/
    routing/                 Route registration
    csp/                     CSP violation report endpoint
    ens/                     ENS avatar proxy (resolves ENS names to avatar images)
    logo/                    Seasonal logos from rotki/data, served same-origin
    messages/                Homepage dashboard messages from rotki/data, served same-origin
    nft/                     NFT tier-info, token metadata, image proxy
    oauth/                   OAuth token exchange (Google, Monerium)
    releases/                GitHub releases with multi-level caching
    webhooks/                GitHub webhook handler (release cache invalidation)
  cache/                     L1 (memory) + L2 (Redis) cache with distributed locking
  csp/                       CSP middleware (nonce injection into HTML responses)
  images/                    Image proxy with filesystem cache, dedup, conditional requests
  nft/                       NFT core service (blockchain interaction, metadata, ABI)
  proxy/                     Dev only: Nuxt dev server proxy, /webapi and /media proxy
  safedialer/                SSRF-safe dialer (blocks private/loopback IPs)
  scheduler/                 Background task scheduler (cache warming)
  validate/                  Input validation utilities
  version/                   Build version injection via ldflags
```

## API Routes

| Method | Path                        | Description                                                        |
| ------ | --------------------------- | ------------------------------------------------------------------ |
| `GET`  | `/health`                   | Health check (JSON)                                                |
| `GET`  | `/robots.txt`               | Generated from `BASE_URL` (not in dev mode, Nuxt serves it)        |
| `GET`  | `/api/config`               | Runtime app config (feature flags)                                 |
| `GET`  | `/env.js`                   | Public client IDs and site keys for the pages (see below)          |
| `POST` | `/api/oauth/google/token`   | Google OAuth token exchange                                        |
| `POST` | `/api/oauth/monerium/token` | Monerium OAuth token exchange (PKCE)                               |
| `POST` | `/api/csp/violation`        | CSP violation report collector                                     |
| `POST` | `/api/logging/payment`      | Payment error reports from the frontend (logged, no PII)           |
| `GET`  | `/api/releases/latest`      | GitHub releases (cached)                                           |
| `GET`  | `/api/ens/avatar`           | ENS avatar image proxy                                             |
| `GET`  | `/api/icons/{file}`         | Payment token icon from rotki/data `assets/icons/`                 |
| `GET`  | `/api/logo/{name}`          | Seasonal logo from rotki/data (only `website`)                     |
| `GET`  | `/api/messages/dashboard`   | Homepage messages from rotki/data, without the ones that ended     |
| `GET`  | `/api/nft/tier-info`        | NFT tier information (only when `BASE_URL` is set)                 |
| `GET`  | `/api/nft/{id}`             | NFT token metadata (only when `BASE_URL` is set)                   |
| `GET`  | `/api/nft/image`            | NFT image proxy, IPFS (only when `BASE_URL` is set)                |
| `POST` | `/api/webhooks/github`      | Release/NFT cache invalidation (only with `GITHUB_WEBHOOK_SECRET`) |
| `*`    | `/webapi/**`, `/media/**`   | Dev only, with `PROXY_DOMAIN`: proxy to the Python backend         |

Everything else is a static file from `STATIC_DIR` (or, in dev mode, proxied to the Nuxt dev server).

### Redirects

Nuxt route rules only produce a meta-refresh page under the static preset, which crawlers see
as a 200, so permanent redirects live in the Go server (`permanentRedirects` in
`internal/api/routing/routes.go`):

| From                         | To                      | Why                                                    |
| ---------------------------- | ----------------------- | ------------------------------------------------------ |
| `/sponsor`                   | `/sponsor/mint`         | The sponsorship landing page                           |
| `/home/payment-methods`      | `/home/billing`         | Old name of the saved cards page, linked from emails   |
| `/home/saved-cards`          | `/home/billing`         | Saved cards moved to Billing, still linked from emails |
| `/home/customer-information` | `/home/billing`         | Invoice details moved to Billing                       |
| `/home/address`              | `/home/billing`         | Invoice details moved to Billing                       |
| `/home/email-preferences`    | `/home/account-details` | E-mail preferences moved to Account                    |

`/bespoke` answers `410 Gone`. `/pricing` is not a redirect: it is a prerendered alias of
`/checkout/pay`, with the same CSP.

## Development

All commands can be run from the **repo root** via the root Makefile:

```bash
make dev         # Run Go backend + Nuxt dev server in parallel
make dev-go      # Go backend only (port 3000, proxies to Nuxt on 3001)
make dev-web     # Nuxt dev server only (accepts self-signed certs)
make build-go    # Build production binary
make test-go     # Run Go tests
make test-race   # Run Go tests with race detector
make coverage    # Generate coverage report
make lint-go     # Run golangci-lint
make lint        # Run all linters (Go + frontend)
make check       # Run all checks (vet, lint, test)
make help        # Show all available targets
```

The backend Makefile (`backend/Makefile`) can still be used directly for Go-only targets:

```bash
cd backend
make dev         # Run in dev mode
make build       # Build production binary
make check       # Run vet + lint + tests
make clean       # Remove build artifacts
```

## Dev Mode

`make dev-go` (or `cd backend && make dev`) sets `DEV_MODE=true` which changes defaults for local development:

- **Port 3000** instead of 4000 (matches the URL you use in the browser)
- **Nuxt proxy** enabled automatically (`NUXT_DEV_URL=http://localhost:3001`) — all non-API requests are forwarded to the Nuxt dev server, including WebSocket for HMR
- **`PROXY_DOMAIN`** / **`PROXY_INSECURE`**: Can optionally reverse-proxy `/webapi` and `/media` to the Python backend (in production, Traefik handles this)

All dev-only flags (`NUXT_DEV_URL`, `PROXY_DOMAIN`, `PROXY_INSECURE`) are rejected at startup if `DEV_MODE` is not set, preventing accidental use in production.

`NUXT_DEV_URL` and a custom `STATIC_DIR` are mutually exclusive — you either proxy to Nuxt or serve static files, not both. Set `NUXT_DEV_URL=""` to disable the proxy in dev mode if you want to serve static files instead.

## Caching Strategy

- **Memory (L1)**: In-process cache for hot data (releases, NFT config, logo mapping)
- **Redis (L2)**: Shared cache across instances (optional, degrades gracefully)
- **Filesystem**: Image cache stored on disk with SHA-256 hashed filenames, served via zero-copy `http.ServeContent`. Entries live 7 days, except images from rotki/data (today only the logo), which refresh after 10 minutes
- **Seasonal logo**: the rotki/data mapping is cached 10 minutes, with a 7-day stale copy for when GitHub is unreachable; browsers cache the image for 5 minutes, so a new logo shows up within about 15 minutes of its rotki/data commit
- **Dashboard messages**: `messages/dashboard.json` is cached the same way (10 minutes, 7-day stale copy, 5 minutes in the browser); messages that ended are dropped on every request, so a cached copy never brings one back
- **Background warming**: Scheduler pre-warms NFT image and release caches on configurable intervals

## GitHub Webhook

The `POST /api/webhooks/github` endpoint receives GitHub release events and invalidates caches immediately instead of waiting for the 2-hour scheduler cycle.

### Cache invalidation by release type

| Release type    | Example   | Caches invalidated |
| --------------- | --------- | ------------------ |
| **Patch**       | `v1.35.1` | Release only       |
| **Minor/Major** | `v1.35.0` | Release + NFT      |

Classification is convention-based: patch segment > 0 means patch release. Unparseable tags default to minor/major (invalidate more, not less).

### Security

- HMAC-SHA256 signature verification (`X-Hub-Signature-256` header)
- Body size limit (64 KB)
- Rate limiting (1 invalidation per minute)
- Only `release` events with `action: published` trigger invalidation

### Testing locally

```bash
# 1. Start the server with a test secret
cd backend && GITHUB_WEBHOOK_SECRET=mysecret DEV_MODE=true make dev

# 2. Compute the HMAC signature for a test payload
PAYLOAD='{"action":"published","release":{"tag_name":"v1.36.0"}}'
SIG=$(echo -n "$PAYLOAD" | openssl dgst -sha256 -hmac "mysecret" | awk '{print "sha256="$2}')

# 3. Send a test webhook
curl -X POST http://localhost:3000/api/webhooks/github \
  -H "Content-Type: application/json" \
  -H "X-Hub-Signature-256: $SIG" \
  -H "X-GitHub-Event: release" \
  -H "X-GitHub-Delivery: test-$(uuidgen)" \
  -d "$PAYLOAD"

# 4. Test a ping event
PING='{"zen":"Keep it logically awesome."}'
PING_SIG=$(echo -n "$PING" | openssl dgst -sha256 -hmac "mysecret" | awk '{print "sha256="$2}')
curl -X POST http://localhost:3000/api/webhooks/github \
  -H "Content-Type: application/json" \
  -H "X-Hub-Signature-256: $PING_SIG" \
  -H "X-GitHub-Event: ping" \
  -d "$PING"

# 5. Verify signature rejection (should return 403)
curl -X POST http://localhost:3000/api/webhooks/github \
  -H "Content-Type: application/json" \
  -H "X-Hub-Signature-256: sha256=invalid" \
  -H "X-GitHub-Event: release" \
  -d "$PAYLOAD"
```

### Generating a secret

```bash
# Option 1: openssl (recommended)
openssl rand -hex 32

# Option 2: /dev/urandom
head -c 32 /dev/urandom | xxd -p -c 64
```

Use the same value for both the `GITHUB_WEBHOOK_SECRET` env var and the GitHub webhook configuration.

### GitHub setup

1. Repo Settings → Webhooks → Add webhook
2. Payload URL: `https://rotki.com/api/webhooks/github`
3. Content type: `application/json`
4. Secret: value of `GITHUB_WEBHOOK_SECRET`
5. Events: select only **Releases**

## Static File Serving

- Hashed assets (`/_nuxt/*`) get `Cache-Control: public, max-age=31536000, immutable`
- HTML files get `Cache-Control: no-cache, no-store, must-revalidate` (enables CSP nonce injection)
- SPA fallback serves `200.html` (Nuxt SSG SPA shell) for client-side-only routes
- Path traversal protection via `path.Clean` and `..` detection
