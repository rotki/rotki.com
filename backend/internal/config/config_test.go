package config

import (
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLoad_Defaults(t *testing.T) {
	// Unset all relevant env vars to ensure defaults
	for _, key := range []string{
		"PORT", "STATIC_DIR", "BASE_URL",
		"GOOGLE_CLIENT_SECRET", "MONERIUM_CLIENT_SECRET", "MONERIUM_AUTH_BASE_URL",
		"REDIS_HOST", "REDIS_USERNAME", "REDIS_PASSWORD", "IMAGE_CACHE_DIR",
		"DEV_MODE", "NUXT_DEV_URL", "PROXY_DOMAIN", "PROXY_INSECURE",
		"TLS_SKIP_VERIFY", "LOG_LEVEL", "SPONSORSHIP_ENABLED", "IPFS_GATEWAYS",
	} {
		t.Setenv(key, "")
	}

	// envStr treats "" as unset, so we need to actually unset them
	// t.Setenv("") still sets the var to empty string, which envStr sees as empty
	cfg, err := Load()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if cfg.IPFSGateways != nil {
		t.Errorf("expected nil IPFSGateways by default (use built-in list), got %v", cfg.IPFSGateways)
	}

	if cfg.Port != 4000 {
		t.Errorf("expected default Port 4000, got %d", cfg.Port)
	}
	if cfg.StaticDir != "./dist" {
		t.Errorf("expected default StaticDir ./dist, got %s", cfg.StaticDir)
	}
	if cfg.BaseURL != "http://localhost:4000" {
		t.Errorf("expected default BaseURL, got %s", cfg.BaseURL)
	}
	if cfg.MoneriumAuthBaseURL != "https://api.monerium.dev" {
		t.Errorf("expected default MoneriumAuthBaseURL, got %s", cfg.MoneriumAuthBaseURL)
	}
	if cfg.ImageCacheDir != "./image-cache" {
		t.Errorf("expected default ImageCacheDir, got %s", cfg.ImageCacheDir)
	}
	if cfg.ProxyInsecure {
		t.Error("expected ProxyInsecure false by default")
	}
	if cfg.DevMode {
		t.Error("expected DevMode false by default")
	}
	if cfg.NuxtDevURL != "" {
		t.Error("expected empty NuxtDevURL by default")
	}
	if cfg.LogLevel != slog.LevelInfo {
		t.Errorf("expected default LogLevel info, got %s", cfg.LogLevel)
	}
	if cfg.SponsorshipEnabled {
		t.Error("expected SponsorshipEnabled false by default")
	}
}

func TestLoad_IPFSGateways(t *testing.T) {
	t.Setenv("IPFS_GATEWAYS", "https://a.example, https://b.example/ipfs/")
	cfg, err := Load()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := []string{"https://a.example/ipfs/", "https://b.example/ipfs/"}
	if len(cfg.IPFSGateways) != 2 || cfg.IPFSGateways[0] != want[0] || cfg.IPFSGateways[1] != want[1] {
		t.Errorf("got %v, want %v", cfg.IPFSGateways, want)
	}

	t.Setenv("IPFS_GATEWAYS", "http://insecure.example")
	if _, err := Load(); err == nil {
		t.Error("expected error for non-https gateway")
	}
}

func TestLoad_EnvOverrides(t *testing.T) {
	t.Setenv("PORT", "8080")
	t.Setenv("STATIC_DIR", "/var/www")
	t.Setenv("BASE_URL", "https://rotki.com")
	t.Setenv("REDIS_HOST", "redis:6379")
	t.Setenv("REDIS_USERNAME", "frontend")
	t.Setenv("IMAGE_CACHE_DIR", "/tmp/images")
	t.Setenv("DEV_MODE", "true")
	t.Setenv("NUXT_DEV_URL", "") // override dev default to avoid mutual exclusivity with STATIC_DIR
	t.Setenv("PROXY_DOMAIN", "rotki.com")
	t.Setenv("PROXY_INSECURE", "true")
	t.Setenv("SPONSORSHIP_ENABLED", "true")
	t.Setenv("GOOGLE_CLIENT_ID", "google-id")
	t.Setenv("MONERIUM_CLIENT_ID", "monerium-id")
	t.Setenv("RECAPTCHA_SITE_KEY", "site-key")
	t.Setenv("WALLET_CONNECT_PROJECT_ID", "wc-project")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if cfg.Port != 8080 {
		t.Errorf("expected Port 8080, got %d", cfg.Port)
	}
	if cfg.StaticDir != "/var/www" {
		t.Errorf("expected StaticDir /var/www, got %s", cfg.StaticDir)
	}
	if cfg.BaseURL != "https://rotki.com" {
		t.Errorf("expected BaseURL https://rotki.com, got %s", cfg.BaseURL)
	}
	if cfg.RedisHost != "redis:6379" {
		t.Errorf("expected RedisHost redis:6379, got %s", cfg.RedisHost)
	}
	if cfg.RedisUsername != "frontend" {
		t.Errorf("expected RedisUsername frontend, got %s", cfg.RedisUsername)
	}
	if cfg.ImageCacheDir != "/tmp/images" {
		t.Errorf("expected ImageCacheDir /tmp/images, got %s", cfg.ImageCacheDir)
	}
	if cfg.ProxyDomain != "rotki.com" {
		t.Errorf("expected ProxyDomain rotki.com, got %s", cfg.ProxyDomain)
	}
	if !cfg.DevMode {
		t.Error("expected DevMode true")
	}
	if !cfg.ProxyInsecure {
		t.Error("expected ProxyInsecure true")
	}
	if !cfg.SponsorshipEnabled {
		t.Error("expected SponsorshipEnabled true")
	}
	if cfg.GoogleClientID != "google-id" || cfg.MoneriumClientID != "monerium-id" ||
		cfg.RecaptchaSiteKey != "site-key" || cfg.WalletConnectProjectID != "wc-project" {
		t.Errorf("public values not read: google=%q monerium=%q recaptcha=%q walletconnect=%q",
			cfg.GoogleClientID, cfg.MoneriumClientID, cfg.RecaptchaSiteKey, cfg.WalletConnectProjectID)
	}
}

func TestLoad_InvalidPort(t *testing.T) {
	t.Setenv("PORT", "not-a-number")

	_, err := Load()
	if err == nil {
		t.Fatal("expected error for invalid PORT")
	}
}

func TestEnvBool_InvalidValue(t *testing.T) {
	t.Setenv("TEST_BOOL", "maybe")

	got := envBool("TEST_BOOL", true)
	if !got {
		t.Error("expected fallback true for invalid bool")
	}

	got = envBool("TEST_BOOL", false)
	if got {
		t.Error("expected fallback false for invalid bool")
	}
}

func TestEnvBool_ValidValues(t *testing.T) {
	tests := []struct {
		value string
		want  bool
	}{
		{"true", true},
		{"false", false},
		{"1", true},
		{"0", false},
		{"TRUE", true},
		{"FALSE", false},
	}

	for _, tt := range tests {
		t.Run(tt.value, func(t *testing.T) {
			t.Setenv("TEST_BOOL", tt.value)
			got := envBool("TEST_BOOL", !tt.want)
			if got != tt.want {
				t.Errorf("envBool(%q) = %v, want %v", tt.value, got, tt.want)
			}
		})
	}
}

func TestLoad_DevFlagsRequireDevMode(t *testing.T) {
	tests := []struct {
		name string
		envs map[string]string
	}{
		{
			name: "NUXT_DEV_URL without DEV_MODE",
			envs: map[string]string{"NUXT_DEV_URL": "http://localhost:3000"},
		},
		{
			name: "PROXY_DOMAIN without DEV_MODE",
			envs: map[string]string{"PROXY_DOMAIN": "rotki.com"},
		},
		{
			name: "PROXY_INSECURE without DEV_MODE",
			envs: map[string]string{"PROXY_INSECURE": "true"},
		},
		{
			name: "all dev flags without DEV_MODE",
			envs: map[string]string{
				"NUXT_DEV_URL":   "http://localhost:3000",
				"PROXY_DOMAIN":   "rotki.com",
				"PROXY_INSECURE": "true",
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			for k, v := range tt.envs {
				t.Setenv(k, v)
			}
			_, err := Load()
			if err == nil {
				t.Error("expected error when dev flags set without DEV_MODE")
			}
		})
	}
}

func TestLoad_DevFlagsWithDevMode(t *testing.T) {
	t.Setenv("DEV_MODE", "true")
	t.Setenv("NUXT_DEV_URL", "http://localhost:3000")
	t.Setenv("PROXY_DOMAIN", "rotki.com")
	t.Setenv("PROXY_INSECURE", "true")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if !cfg.DevMode {
		t.Error("expected DevMode true")
	}
	if cfg.NuxtDevURL != "http://localhost:3000" {
		t.Errorf("expected NuxtDevURL http://localhost:3000, got %s", cfg.NuxtDevURL)
	}
	if cfg.ProxyDomain != "rotki.com" {
		t.Errorf("expected ProxyDomain rotki.com, got %s", cfg.ProxyDomain)
	}
}

func TestLoad_NuxtDevURLAndStaticDirMutuallyExclusive(t *testing.T) {
	t.Setenv("DEV_MODE", "true")
	t.Setenv("NUXT_DEV_URL", "http://localhost:3000")
	t.Setenv("STATIC_DIR", "/custom/path")

	_, err := Load()
	if err == nil {
		t.Error("expected error when both NUXT_DEV_URL and STATIC_DIR are set")
	}
}

func TestLoad_DevModeDefaults(t *testing.T) {
	t.Setenv("DEV_MODE", "true")
	t.Setenv("BASE_URL", "")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if cfg.Port != 3000 {
		t.Errorf("expected dev default Port 3000, got %d", cfg.Port)
	}
	if cfg.NuxtDevURL != "http://localhost:3001" {
		t.Errorf("expected dev default NuxtDevURL http://localhost:3001, got %s", cfg.NuxtDevURL)
	}
	if cfg.BaseURL != "http://localhost:3000" {
		t.Errorf("expected dev default BaseURL http://localhost:3000, got %s", cfg.BaseURL)
	}
}

func TestEnvLogLevel(t *testing.T) {
	tests := []struct {
		value string
		want  slog.Level
	}{
		{"debug", slog.LevelDebug},
		{"DEBUG", slog.LevelDebug},
		{"info", slog.LevelInfo},
		{"warn", slog.LevelWarn},
		{"warning", slog.LevelWarn},
		{"error", slog.LevelError},
		{"invalid", slog.LevelInfo},
		{"", slog.LevelInfo},
	}

	for _, tt := range tests {
		t.Run(tt.value, func(t *testing.T) {
			t.Setenv("TEST_LOG_LEVEL", tt.value)
			got := envLogLevel("TEST_LOG_LEVEL", slog.LevelInfo)
			if got != tt.want {
				t.Errorf("envLogLevel(%q) = %v, want %v", tt.value, got, tt.want)
			}
		})
	}
}

func TestLoad_Campaign(t *testing.T) {
	t.Setenv("CAMPAIGN_CODE", "SUMMER")
	t.Setenv("CAMPAIGN_PERCENT", "20")
	t.Setenv("CAMPAIGN_START", "2026-07-01T00:00:00Z")
	t.Setenv("CAMPAIGN_END", "2026-08-01T00:00:00Z")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if cfg.CampaignCode != "SUMMER" {
		t.Errorf("expected CampaignCode SUMMER, got %s", cfg.CampaignCode)
	}
	if cfg.CampaignPercent != 20 {
		t.Errorf("expected CampaignPercent 20, got %d", cfg.CampaignPercent)
	}
	if cfg.CampaignStart.IsZero() || cfg.CampaignEnd.IsZero() {
		t.Error("expected campaign period bounds to be parsed")
	}
}

func TestLoad_CampaignValidation(t *testing.T) {
	tests := []struct {
		name string
		envs map[string]string
	}{
		{
			name: "missing percent",
			envs: map[string]string{"CAMPAIGN_CODE": "SUMMER"},
		},
		{
			name: "percent out of range",
			envs: map[string]string{"CAMPAIGN_CODE": "SUMMER", "CAMPAIGN_PERCENT": "150"},
		},
		{
			name: "invalid percent",
			envs: map[string]string{"CAMPAIGN_CODE": "SUMMER", "CAMPAIGN_PERCENT": "twenty"},
		},
		{
			name: "invalid start",
			envs: map[string]string{"CAMPAIGN_CODE": "SUMMER", "CAMPAIGN_PERCENT": "20", "CAMPAIGN_START": "not-a-date"},
		},
		{
			name: "end before start",
			envs: map[string]string{
				"CAMPAIGN_CODE":    "SUMMER",
				"CAMPAIGN_PERCENT": "20",
				"CAMPAIGN_START":   "2026-08-01T00:00:00Z",
				"CAMPAIGN_END":     "2026-07-01T00:00:00Z",
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			for k, v := range tt.envs {
				t.Setenv(k, v)
			}
			_, err := Load()
			if err == nil {
				t.Error("expected error for invalid campaign configuration")
			}
		})
	}
}

func TestLoad_SecretsFromFile(t *testing.T) {
	dir := t.TempDir()
	write := func(name, content string) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}

	t.Setenv("GOOGLE_CLIENT_SECRET_FILE", write("google", "google-secret\n"))
	t.Setenv("MONERIUM_CLIENT_SECRET_FILE", write("monerium", "monerium-secret\r\n"))
	t.Setenv("REDIS_PASSWORD_FILE", write("redis", "  redis pass  "))
	t.Setenv("GITHUB_WEBHOOK_SECRET", "from-env")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.GoogleClientSecret != "google-secret" {
		t.Errorf("GoogleClientSecret = %q", cfg.GoogleClientSecret)
	}
	if cfg.MoneriumClientSecret != "monerium-secret" {
		t.Errorf("MoneriumClientSecret = %q", cfg.MoneriumClientSecret)
	}
	// Only line endings are trimmed: spaces may be part of the secret.
	if cfg.RedisPassword != "  redis pass  " {
		t.Errorf("RedisPassword = %q", cfg.RedisPassword)
	}
	if cfg.GitHubWebhookSecret != "from-env" {
		t.Errorf("GitHubWebhookSecret = %q", cfg.GitHubWebhookSecret)
	}
}

func TestLoad_SecretFileErrors(t *testing.T) {
	tests := []struct {
		name    string
		content *string // nil leaves the file missing
		envVal  string
		wantErr string
	}{
		{name: "both set", content: new("file"), envVal: "env", wantErr: "not both"},
		{name: "missing file", wantErr: "reading REDIS_PASSWORD_FILE"},
		{name: "empty file", content: new("\n"), wantErr: "is empty"},
		{name: "oversize file", content: new(strings.Repeat("x", maxSecretSize+1)), wantErr: "is larger than"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "redis")
			if tt.content != nil {
				if err := os.WriteFile(path, []byte(*tt.content), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			t.Setenv("REDIS_PASSWORD", tt.envVal)
			t.Setenv("REDIS_PASSWORD_FILE", path)

			_, err := Load()
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Errorf("Load() error = %v, want it to contain %q", err, tt.wantErr)
			}
		})
	}
}

// TestMain clears every secret variable and its _FILE variant, so a secret
// exported on the developer's or CI's machine cannot change test results.
func TestMain(m *testing.M) {
	for _, s := range (&Config{}).secrets() {
		_ = os.Unsetenv(s.key)
		_ = os.Unsetenv(s.key + "_FILE")
	}
	os.Exit(m.Run())
}
