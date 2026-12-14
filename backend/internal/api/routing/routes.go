// Package routing registers all HTTP API routes for the rotki.com backend.
package routing

import (
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"

	"github.com/rotki/rotki.com/backend/internal/api/appconfig"
	"github.com/rotki/rotki.com/backend/internal/api/csp"
	"github.com/rotki/rotki.com/backend/internal/api/ens"
	"github.com/rotki/rotki.com/backend/internal/api/envjs"
	"github.com/rotki/rotki.com/backend/internal/api/icons"
	"github.com/rotki/rotki.com/backend/internal/api/logo"
	"github.com/rotki/rotki.com/backend/internal/api/messages"
	nftapi "github.com/rotki/rotki.com/backend/internal/api/nft"
	"github.com/rotki/rotki.com/backend/internal/api/oauth"
	"github.com/rotki/rotki.com/backend/internal/api/paymentlog"
	"github.com/rotki/rotki.com/backend/internal/api/releases"
	"github.com/rotki/rotki.com/backend/internal/api/webhooks"
	"github.com/rotki/rotki.com/backend/internal/cache"
	"github.com/rotki/rotki.com/backend/internal/config"
	"github.com/rotki/rotki.com/backend/internal/images"
	"github.com/rotki/rotki.com/backend/internal/ipfs"
	"github.com/rotki/rotki.com/backend/internal/nft"
	"github.com/rotki/rotki.com/backend/internal/rotkidata"
	"github.com/rotki/rotki.com/backend/internal/validate"
)

// redirectParams are the query parameters a permanent redirect carries over, so
// campaign tags and referral codes survive it. Anything else is dropped.
var redirectParams = []string{"utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "ref"}

// redirectParamMaxLen caps each carried value, so junk can't grow the target URL.
const redirectParamMaxLen = 200

// redirectQuery is the encoded query a permanent redirect appends to its fixed
// target: the first value of each allowed parameter, sanitized and re-escaped.
func redirectQuery(r *http.Request) string {
	incoming := r.URL.Query()
	kept := url.Values{}
	for _, name := range redirectParams {
		if value := validate.SanitizeString(incoming.Get(name), redirectParamMaxLen); value != "" {
			kept.Set(name, value)
		}
	}
	return kept.Encode()
}

// Services holds references to services created during route registration
// that may be needed by other components (e.g. the scheduler).
type Services struct {
	Releases *releases.Handler
	NFTCore  *nft.CoreService // nil when BaseURL is not configured
	ImageSvc *images.Service
	Webhook  *webhooks.Handler // nil when GITHUB_WEBHOOK_SECRET is not configured
}

// Register adds all API routes to the given mux and returns the created services.
func Register(mux *http.ServeMux, cfg *config.Config, logger *slog.Logger, mem *cache.Memory, red *cache.Redis, lck *cache.Lock) *Services {
	// OAuth token exchange
	mux.Handle("POST /api/oauth/google/token", oauth.NewGoogleHandler(
		cfg.GoogleClientSecret, logger,
	))
	mux.Handle("POST /api/oauth/monerium/token", oauth.NewMoneriumHandler(
		cfg.MoneriumClientSecret, cfg.MoneriumAuthBaseURL, logger,
	))

	// Runtime app config (feature flags)
	mux.Handle("GET /api/config", appconfig.NewHandler(cfg, logger))

	// Public values the pages read before they start (client IDs, site keys).
	// Registered in dev mode too, ahead of the Nuxt proxy.
	mux.Handle("GET /env.js", envjs.NewHandler(cfg))

	// CSP violation reporting
	mux.Handle("POST /api/csp/violation", csp.NewHandler(logger))

	// Payment error logging (frontend observability, no PII)
	mux.Handle("POST /api/logging/payment", paymentlog.NewHandler(logger))

	// GitHub releases
	releasesHandler := releases.NewHandler(mem, red, lck, logger)
	mux.Handle("GET /api/releases/latest", releasesHandler)

	// IPFS gateway pool shared by image and NFT metadata fetches, so a gateway
	// that rate-limits one kind of request is skipped for the other too
	gateways := ipfs.NewPool(cfg.IPFSGateways, logger)

	// Shared image caching service
	imgCache := images.NewCacheManager(cfg.ImageCacheDir, red, logger)
	imgFetcher := images.NewFetcher(logger, gateways)
	imgSvc := images.NewService(imgCache, imgFetcher, logger)

	// ENS avatar proxy (with image caching)
	mux.Handle("GET /api/ens/avatar", ens.NewHandler(imgSvc, logger))

	// rotki/data can replace an image under the same filename, so it is cached for less time
	rotkidata.RegisterImageTTL(imgSvc)

	// Seasonal logos from rotki/data, served same-origin (mapping cached, image on the disk cache)
	mux.Handle("GET /api/logo/{name}", logo.NewHandler(mem, red, lck, imgSvc, cfg.Testing, logger))

	// Payment token icons from rotki/data, served same-origin through the image cache
	mux.Handle("GET /api/icons/{file}", icons.NewHandler(imgSvc, cfg.Testing))

	// Homepage dashboard messages from rotki/data, served same-origin (cached, ended messages dropped)
	mux.Handle("GET /api/messages/dashboard", messages.NewHandler(mem, red, lck, cfg.Testing, logger))

	svcs := &Services{
		Releases: releasesHandler,
		ImageSvc: imgSvc,
	}

	// GitHub webhook (registered early; NFTCore is set below if sponsorship is enabled)
	if cfg.GitHubWebhookSecret != "" {
		whHandler := webhooks.NewHandler(cfg.GitHubWebhookSecret, releasesHandler, nil, logger)
		svcs.Webhook = whHandler
		mux.Handle("POST /api/webhooks/github", whHandler)
		logger.Info("GitHub webhook endpoint registered")
	}

	// NFT sponsorship endpoints
	if cfg.BaseURL != "" {
		// Build NFT service stack
		chainCfg := nft.ChainConfigByID(1) // default to ethereum mainnet
		var rpcURLs []string
		if chainCfg != nil {
			rpcURLs = chainCfg.RPCURLs
		}
		rpcClient := nft.NewRPCClient(rpcURLs, logger)
		blockchainSvc := nft.NewBlockchainService(rpcClient, logger)
		cacheMgr := nft.NewCacheManager(red, logger)
		configSvc := nft.NewConfigService(cfg.BaseURL, cfg.TLSSkipVerify, logger)
		coreSvc := nft.NewCoreService(blockchainSvc, cacheMgr, configSvc, gateways, logger)

		nftHandler := nftapi.NewHandler(coreSvc, imgSvc, logger)
		nftHandler.RegisterRoutes(mux)

		svcs.NFTCore = coreSvc

		// Inject NFT core into webhook handler for minor/major release invalidation
		if svcs.Webhook != nil {
			svcs.Webhook.SetNFTCore(coreSvc)
		}
	}

	// In dev mode, Nuxt handles robots.txt
	if cfg.NuxtDevURL == "" {
		mux.HandleFunc("/robots.txt", robotsTxtHandler(cfg))
	}

	// Redirects. Nuxt route rules and navigateTo() only produce a meta-refresh page
	// under the static preset, which crawlers see as a 200, so real 301s live here.
	// /pricing is not one: it is a prerendered alias of /checkout/pay with a canonical.
	permanentRedirects := map[string]string{
		"/sponsor": "/sponsor/mint",
		// Payment failure emails from the Python backend link to these two; the card list now lives on Billing.
		"/home/payment-methods": "/home/billing",
		"/home/saved-cards":     "/home/billing",
		// Account tabs merged into Billing and Account in October 2026.
		"/home/customer-information": "/home/billing",
		"/home/address":              "/home/billing",
		"/home/email-preferences":    "/home/account-details",
	}
	for from, to := range permanentRedirects {
		mux.HandleFunc(from, func(w http.ResponseWriter, r *http.Request) {
			target := to
			if query := redirectQuery(r); query != "" {
				target += "?" + query
			}
			http.Redirect(w, r, target, http.StatusMovedPermanently)
		})
	}

	// Deprecated route
	mux.HandleFunc("/bespoke", func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "Gone", http.StatusGone)
	})

	return svcs
}

// robotsTxtHandler returns a handler that serves a pre-built robots.txt.
func robotsTxtHandler(cfg *config.Config) http.HandlerFunc {
	disallowPaths := []string{
		"/home/",
		"/checkout/pay/method",
		"/checkout/pay/card",
		"/checkout/pay/crypto",
		"/checkout/pay/paypal",
		"/checkout/pay/3d-secure",
		"/checkout/pay/request-crypto",
		"/checkout/success",
		"/login",
		"/logout",
		"/signup",
		"/activate/",
		"/activation",
		"/auth/",
		"/oauth/",
		"/password/",
		"/health",
		"/maintenance",
		"/account-deleted",
		"/sponsor/submit-name",
	}

	var b strings.Builder
	b.WriteString("User-agent: *\n")
	for _, p := range disallowPaths {
		fmt.Fprintf(&b, "Disallow: %s\n", p)
	}
	b.WriteString("\nUser-agent: *\nAllow: /\n\n")
	fmt.Fprintf(&b, "Sitemap: %s/sitemap.xml\n", strings.TrimRight(cfg.BaseURL, "/"))

	body := []byte(b.String())

	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write(body)
	}
}
