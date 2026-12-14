# AGENTS.md

This file provides guidance to coding agents working with code in this repository. `CLAUDE.md` only imports it, so edit this file.

## Project Overview

This is the **rotki.com** website - a Nuxt 4 website for a cryptocurrency portfolio management service. The site handles premium subscriptions, payment processing, user account management, and content delivery.

## Development Commands

### Core Development

```bash
make dev          # Start Go backend + Nuxt dev server in parallel
make dev-go       # Go backend only (port 3000, proxies to Nuxt on 3001)
make dev-web      # Nuxt dev server only (accepts self-signed certs)
pnpm preview      # Preview production build
```

### Code Quality

```bash
pnpm lint         # Lint TypeScript/Vue files
pnpm lint:fix     # Fix linting issues
pnpm typecheck    # Type checking without build
pnpm test         # Run unit tests with Vitest
pnpm test:watch   # Run tests in watch mode
```

### Testing

```bash
pnpm test:e2e     # Run Playwright e2e tests (starts the mock API, Nuxt dev and the Go server)
pnpm test:e2e:ui  # Open the Playwright UI
make test-go      # Run Go tests
```

### Verifying changes

[CONTRIBUTING.md](CONTRIBUTING.md) has the full setup, the backend choices for signed-in pages and the per-change check list. In short:

- Start `make dev` in the background and open `http://localhost:3000`, never `:3001`. Wait for `/health` and the first page compile (up to a minute).
- With a Chromium MCP, check every page the change touches: console free of errors, `[Vue warn]` and hydration warnings, screenshots at 375, 768 and 1280 px, the changed interactions, no unexplained failed `/webapi` calls.
- Run `pnpm lint`, `pnpm typecheck` and `pnpm test` for every change. For routing, data loading or config changes, also `pnpm build`, `pnpm check:routes` and `pnpm test:e2e`.
- For public pages, build with `NUXT_PUBLIC_BASE_URL=https://rotki.com`, then run `seo:audit`, `check:initial-chunks` and `pnpm lighthouse` and compare with `main`, not with absolute targets (see "SEO and Lighthouse on public pages" in CONTRIBUTING.md).
- Only one `nuxi dev` runs per checkout. `pnpm test:e2e` uses its own ports and build folder, so it can run beside `make dev`.
- Never type real passwords, card numbers or seed phrases. Never commit `.env` files.
- When reporting back, say which pages, widths and backend were checked, and what was not.

### Checking the image

Check the Docker image after a change to the `Dockerfile`, the base images or the dependencies (Go modules or JS packages), and before a release. The `Dockerfile` has three stages: the Nuxt build on `node:*-alpine`, the Go build on `golang:*-alpine`, and a `scratch` runtime as user `65532` that holds only the `/server` binary, the static site in `/dist` and the CA certificates. Production builds it in rotkehlchen-infra (`roles/builder_frontend`), which passes the full list of build arguments. The `NUXT_PUBLIC_*` values only end up in the static bundle, and the OAuth, reCAPTCHA and WalletConnect ones are only fallbacks for the server's `/env.js` (backend/README.md, "Public values in `/env.js`"), so dummy values are fine for a check:

```bash
docker buildx build --platform amd64 --pull --load \
  --build-arg NUXT_PUBLIC_BASE_URL=https://rotki.com \
  --build-arg NUXT_PUBLIC_RECAPTCHA_SITE_KEY=dummy \
  --build-arg NUXT_PUBLIC_WALLET_CONNECT_PROJECT_ID=dummy \
  --build-arg NUXT_PUBLIC_GOOGLE_CLIENT_ID=dummy \
  --build-arg NUXT_PUBLIC_MONERIUM_AUTH_BASE_URL=https://example.invalid \
  --build-arg NUXT_PUBLIC_MONERIUM_AUTHORIZATION_CODE_FLOW_CLIENT_ID=dummy \
  -t local/rotki-com:check .
trivy image --scanners vuln,secret,misconfig local/rotki-com:check
CI=true dive --ci --lowestEfficiency=0.95 --highestUserWastedPercent=0.05 local/rotki-com:check
(cd backend && govulncheck ./...)
docker image inspect -f '{{.Config.User}}' local/rotki-com:check
cid=$(docker create local/rotki-com:check)
docker export "$cid" | tar -t | grep -E '\.map$|(^|/)\.env|/node_modules/|(^|/)\.git/'
docker rm "$cid"
```

Expect no trivy findings, dive at 100% efficiency, an image of about 75 MB, the user `65532:65532`, and no output from the `grep`. What each tool covers and misses:

- trivy reads the module list embedded in the Go binary and the Go version it was built with. The runtime is `scratch`, so there are no OS packages: a standard library finding means the `golang` image and the `go` directive in `backend/go.mod` need the next patch release. trivy reports a vulnerable module whether or not the code calls it.
- trivy's database can lack advisories that exist only in the Go vulnerability database, so run govulncheck as well. Run it on the source, in `backend/`, not on the binary: it reports what the code reaches, while binary mode (`-mode=binary`) also flags packages that are linked but never imported. On the source it checks the standard library of your local `go`, so use the same patch release as the image (`go version -m` on `/server` from the export shows which one that is).
- The `tar -t` listing catches build leftovers: source maps, env files, `node_modules` or git metadata. The build emits no source maps (Nuxt's production default, and `sourcemap: false` in `packages/card-payment/vite.config.ts`); keep it that way. Outside `/dist`, expect only `/server`, `/image-cache`, the CA bundle and the entries `docker create` adds (`.dockerenv`, `dev/`, `etc/hosts` and the like). Nuxt names some chunks `virtual_nuxt_node_modules_...`; those are not leftovers, which is why the pattern matches `/node_modules/` only.
- The JS dependencies never reach the runtime image, only the static files they build, so the image scans do not cover them. Renovate opens security alert PRs for them right away (see "Dependency updates" in [README.md](README.md#dependency-updates)), and each security override in `pnpm-workspace.yaml` names the advisory it fixes.

In the pull request, report each tool's result. For a finding left in place, say which one and why it is acceptable (nothing reaches it, the fix has no release yet, or the advisory was withdrawn).

### Release Management

```bash
pnpm release      # Bump version and generate changelog
```

### Commits and Maintenance

- Conventional commits (`type(scope): subject`), one change per commit, with a body saying what changed and why.
- Record the model and harness as trailers, as rotki does. Never add `Co-Authored-By` for an AI tool, session links or "Generated with" lines:

  ```text
  LLM-Model: anthropic/<model-id>
  Harness: Claude Code <version>
  ```

- For dependency updates, GitHub Actions changes (zizmor and actionlint) and releases, follow "Maintenance" in [README.md](README.md#maintenance).

## Architecture Overview

### Tech Stack

- **Framework**: Nuxt 4 (static generation) with Vue 3.5 and TypeScript; versions live in the `pnpm-workspace.yaml` catalog
- **UI Library**: @rotki/ui-library (custom component library)
- **Styling**: TailwindCSS
- **State Management**: Pinia with composition API
- **Content**: @nuxt/content for markdown-based content
- **Payment**: Braintree, PayPal, and crypto payments (viem + wagmi)
- **Testing**: Vitest + Playwright
- **Package Manager**: pnpm workspace (`packages/website`, `packages/card-payment`, `packages/card-payment-common`, `packages/checkout-ui`, `packages/sigil`)
- **Shared checkout code**: `card-payment-common` (pure TS, zod only) and `checkout-ui` (Vue components and composables, peer dependencies only) are bundled into the card payment page. Keep app-specific and third-party runtime code in the apps; `pnpm check:card-bundle` compares the card bundle with `packages/card-payment/bundle-allowlist.json` after `pnpm build:card`.

### Key Architectural Patterns

1. **Component Organization**: Components organized by feature domain (`components/account/`, `components/checkout/`, etc.)

2. **Composables Pattern**: Business logic extracted into composables:
   - `useWeb3Payment()` - Crypto payment handling (`modules/checkout`)
   - `useWallet()` - Wallet connection (`modules/web3`)
   - `useRotkiSponsorshipPayment()` - NFT sponsorship minting (`modules/web3/sponsorship`)

3. **Type Safety**: Comprehensive TypeScript with Zod schemas for runtime validation

4. **Content Management**: Markdown-based content with dynamic loading from local/remote sources

5. **Payment Processing**: Multi-method payment system with proper error handling and state management

### Store Structure

The main Pinia store (`store/index.ts`) handles:

- User authentication and session management
- Account data and preferences
- Payment processing and plan management
- Auto-logout functionality

### Web3 Integration

- **Wallet Connection**: @wagmi/core + viem, with an own WalletConnect connector (`modules/web3/core/connectors/`)
- **Multi-chain Support**: Ethereum, Arbitrum, Base, Optimism, Gnosis (plus testnets, see `modules/web3/core/chains-viem.ts`)
- **Payment Tokens**: listed by the Python backend (`/webapi/payment/crypto/options/` for checkout, `/webapi/nfts/payment-tokens/` for sponsorship)
- **Network Switching**: Automatic network detection and switching
- Wallet state is module-level and client-only, not in Pinia

## Development Guidelines

### File Structure Conventions

All paths are under `packages/website/app/`.

- `components/` - Organized by feature (account, common, content, header, pricings, ...)
- `modules/` - Feature modules with their own components and composables (checkout, sponsor, web3)
- `composables/` - Business logic and state management
- `pages/` - File-based routing with nested layouts
- `layouts/` - Shared layouts (default, account, jobs, minimal, sponsor)
- `types/` - TypeScript type definitions
- `utils/` - Pure utility functions

### Vue/TypeScript Coding Standards

#### Explicit imports

Auto-imports are off (`imports.autoImport: false`, `components: false`), so every file imports what it uses:

- Vue APIs (`ref`, `computed`, `watch`, ...) from `'vue'`
- Nuxt composables (`useRoute`, `navigateTo`, `useAsyncData`, `useState`, ...) from `'#app'`, and `definePageMeta` from `'#app/composables/pages'`
- `useI18n` from `'vue-i18n'`, `defineStore`/`storeToRefs` from `'pinia'`, VueUse from `'@vueuse/core'` or `'@vueuse/shared'`
- Components: app components by path (`~/components/...`), `Rui*` components from `'@rotki/ui-library/components'`, Nuxt built-ins (`NuxtLink`, `NuxtPage`, `ClientOnly`, `ContentRenderer`) from `'#components'`

Module helpers without a package export (`queryCollection` from @nuxt/content, `defineI18nConfig`/`defineI18nLocale`) come from `'#imports'`. `$fetch` is a global and needs no import. A missing import fails `pnpm typecheck`. Tests follow the same rule.

#### Component Setup Script Order

Follow this order in `<script setup>`:

1. Imports
2. Definitions (`defineOptions`, `defineProps`, `defineEmits`)
3. I18n & vue-router
4. Reactive state variables
5. Pinia stores
6. Composables
7. Computed properties
8. Methods
9. Watchers
10. Lifecycle hooks
11. Exposed methods

#### Component Patterns

- Use `<script setup>` syntax for all components

##### Props — destructured with defaults (Vue 3.5+)

- Prefer destructured props with inline defaults over `withDefaults`:

  ```typescript
  // ✅ Preferred (Vue 3.5+)
  const { title, count = 0, disabled = false } = defineProps<{
    title: string;
    count?: number;
    disabled?: boolean;
  }>();

  // ❌ Legacy: avoid in new code
  const props = withDefaults(defineProps<{
    title: string;
    count?: number;
    disabled?: boolean;
  }>(), {
    count: 0,
    disabled: false,
  });
  ```

- For mutable default values (arrays, objects), use a factory function:
  ```typescript
  const { items = () => [], filters = () => ({}) } = defineProps<{
    items?: string[];
    filters?: Record<string, string>;
  }>();
  ```

##### Emits — typed tuple syntax

- Use the typed tuple syntax for emit definitions:
  ```typescript
  const emit = defineEmits<{
    'update:msg': [msg: string];
    'delete': [id: number];
  }>();
  ```

##### v-model — `defineModel` (Vue 3.4+)

- Use `defineModel` for all v-model bindings instead of manual prop + emit:

  ```typescript
  // ✅ Correct: defineModel
  const modelValue = defineModel<string>({ required: true });
  const selected = defineModel<number>('selected');
  const filters = defineModel<Filters>('filters', { default: () => ({}) });

  // ❌ Incorrect: manual prop + emit for v-model
  const props = defineProps<{ modelValue: string }>();
  const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
  ```

##### Template refs — `useTemplateRef` (Vue 3.5+)

- Use `useTemplateRef` for typed template refs:

  ```typescript
  // ✅ Correct (Vue 3.5+)
  import { useTemplateRef } from 'vue';
  const formRef = useTemplateRef<InstanceType<typeof MyForm>>('formRef');

  // ❌ Incorrect: old pattern
  const formRef = ref<InstanceType<typeof MyForm>>();
  ```

  ```html
  <MyForm ref="formRef" />
  ```

##### Other conventions

- Use `$attrs` in templates instead of `useAttrs()`

#### Explicit TypeScript Typing Requirements

- **Always use explicit types for refs**: `ref<boolean>(false)` instead of `ref(false)`
- **Always use explicit types for computed**: `computed<boolean>(() => ...)` instead of `computed(() => ...)`
- **Always return explicit types from functions**: `function getName(): string { ... }`
- **Always type reactive variables**: `const isLoading = ref<boolean>(false)`
- **Always type computed properties**: `const fullName = computed<string>(() => ...)`

#### VueUse get/set Pattern

- **Always use `get()` and `set()` from VueUse** instead of `.value` for reading and updating reactive properties
- Import `get` and `set` from `@vueuse/shared`
- This provides better consistency and readability across the codebase

#### Prefer `undefined` instead of `null`

- If you have to create a ref where there is a possibility for it to be empty, always use `const name = ref<string>()` instead of `const name = ref<string | null>(null)`.

#### Exposing readonly refs — use `shallowReadonly`, not a cast

- When a composable exposes internal state as `Readonly<Ref<T>>`, use `shallowReadonly(ref)`, **not** `readonly(ref) as Readonly<Ref<T>>`.
- `readonly()` returns `DeepReadonly<UnwrapNestedRefs<T>>`, which does not match `Readonly<Ref<T>>` (it also deep-freezes array/object elements, breaking consumers that assign to a mutable `T[]`). That mismatch is what forces the `as` cast.
- `shallowReadonly<T>(target): Readonly<T>` returns the plain TS `Readonly<T>` — so `shallowReadonly(ref)` is exactly `Readonly<Ref<T>>` with no cast and no deep-freezing.
- Do **not** wrap in `computed(() => get(ref))` just to get the readonly shape — `ComputedRef` carries extra internal brand and adds caching overhead for no benefit here.

  ```typescript
  // ✅ Correct
  return { items: shallowReadonly(items) };

  // ❌ Incorrect: the cast hides the DeepReadonly mismatch (and can silently strip `| null`)
  return { items: readonly(items) as Readonly<Ref<Item[]>> };
  ```

#### Correct Examples:

```typescript
// ✅ Correct - Explicit typing with VueUse get/set
import { get, set } from '@vueuse/shared';
import { computed, ref } from 'vue';

const isVisible = ref<boolean>(true);
const count = ref<number>(0);
const items = ref<string[]>([]);
const user = ref<User>();

const isEven = computed<boolean>(() => get(count) % 2 === 0);
const formattedName = computed<string>(() => `${get(firstName)} ${get(lastName)}`);

function getUserById(id: number): User | undefined {
  return get(users).find(user => user.id === id) || undefined;
}

function updateCount(newValue: number): void {
  set(count, newValue);
}

async function fetchData(): Promise<ApiResponse> {
  return await $fetch('/api/data');
}
```

#### Incorrect Examples:

```typescript
// ❌ Incorrect - Missing explicit types
const isVisible = ref(true);
const count = ref(0);
const items = ref([]);
const user = ref();

const isEven = computed(() => count.value % 2 === 0);
const formattedName = computed(() => `${firstName.value} ${lastName.value}`);

function getUserById(id: number) {
  return users.value.find(user => user.id === id) || undefined;
}

async function fetchData() {
  return await $fetch('/api/data');
}
```

#### Styling Best Practices

- **Prefer Tailwind classes in templates** over `<style>` blocks with `@apply` directives
- Use inline Tailwind classes directly on elements whenever possible
- Only use `<style>` blocks when absolutely necessary:
  - CSS features not available in Tailwind (e.g., `v-bind()` for dynamic CSS values)
  - Complex animations with `@keyframes`
  - Pseudo-elements (`::before`, `::after`) with custom content
  - Third-party component style overrides requiring `:deep()` or `:global()`
- Avoid CSS modules (`$style`) for simple styling that can be done with Tailwind classes

✅ Correct - Tailwind classes in template:

```vue
<template>
  <div class="flex items-center gap-4 p-4 rounded-lg bg-white shadow-md">
    <span class="text-rui-text font-bold text-lg">Title</span>
  </div>
</template>
```

❌ Incorrect - Using style block for simple styling:

```vue
<template>
  <div :class="$style.container">
    <span :class="$style.title">Title</span>
  </div>
</template>

<style lang="scss" module>
.container {
  @apply flex items-center gap-4 p-4 rounded-lg bg-white shadow-md;
}
.title {
  @apply text-rui-text font-bold text-lg;
}
</style>
```

#### Pinia Store Structure

Follow this order in Pinia stores using `defineStore` with composition API: state, getters, actions, then watchers.

```typescript
import { get, set } from '@vueuse/shared';
import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';

export const useCounterStore = defineStore('counter', () => {
  const count = ref<number>(0);
  const name = ref<string>('');

  const doubleCount = computed<number>(() => get(count) * 2);
  const isEven = computed<boolean>(() => get(count) % 2 === 0);

  function increment(): void {
    set(count, get(count) + 1);
  }

  async function fetchData(): Promise<void> {
    // async logic
  }

  watch(count, (newCount) => {
    console.log('Count changed:', newCount);
  });

  return {
    count,
    doubleCount,
    fetchData,
    increment,
    isEven,
    name,
  };
});
```

### State Management

- Use Pinia stores for global state
- Composables for component-specific state
- VueUse utilities for common reactive patterns

### Nuxt Data Fetching

#### Do NOT wrap `useLazyAsyncData` in `createSharedComposable`

**Problem**: `createSharedComposable` from VueUse disposes its state when all subscriber components unmount. When a new component mounts and calls the composable, it creates a NEW `useLazyAsyncData` instance, triggering a fresh fetch. This causes infinite loops when:

1. Component mounts → creates `useLazyAsyncData` → fetches data
2. Data update causes reactive re-render → component unmounts
3. `createSharedComposable` disposes state
4. Component remounts → creates NEW `useLazyAsyncData` → fetches again → loop

**Solution**: Nuxt's `useAsyncData`/`useLazyAsyncData` already deduplicates requests by key. Multiple components calling the same composable with the same key share the underlying data automatically.

❌ Incorrect, do not do this:

```typescript
function useDataInternal() {
  const { data } = useLazyAsyncData('my-key', fetchFn, { server: false });
  return { data };
}

export const useData = createSharedComposable(useDataInternal);
```

✅ Correct, let Nuxt handle deduplication:

```typescript
import { useLazyAsyncData } from '#app';

export function useData() {
  const { data } = useLazyAsyncData('my-key', fetchFn, {
    server: false,
    dedupe: 'defer', // Prevents new requests if one is pending
  });
  return { data };
}
```

Use `dedupe: 'defer'` to prevent simultaneous duplicate requests when multiple components mount at the same time.

### API Fetching Conventions

The `useFetchWithCsrf` composable handles all API requests and automatically performs key conversion:

- **Request body**: Converts camelCase keys to snake_case before sending to the backend
- **Response body**: Converts snake_case keys to camelCase when parsing responses

This means:

- Always use camelCase in TypeScript/Vue code
- The backend API uses snake_case (Python convention)
- The conversion is handled automatically - no manual transformation needed

```typescript
// ✅ Correct - Use camelCase in code
const response = await fetchWithCsrf<PlanResponse>('/webapi/2/plans');
console.log(response.tierName); // Automatically converted from tier_name

// The request body is also converted automatically
await fetchWithCsrf('/webapi/2/update', {
  method: 'POST',
  body: { planId: 123, isActive: true }, // Sent as plan_id, is_active
});
```

### Error Handling

- Global error boundaries implemented
- User-friendly error messages with i18n
- Proper logging with configurable levels

### Form Validation

- Zod schemas for client-side form validation through `useZodForm` (`composables/use-zod-form.ts`), with the shared required, e-mail, password and postcode rules and their translated messages in `useFormRules` (`composables/use-form-rules.ts`)
- Zod schemas for API data validation
- Accessible form components with proper ARIA attributes

### Payment Integration

- Braintree SDK for card payments
- PayPal integration for alternative payments
- Crypto payments with proper network validation
- CSRF protection for all payment endpoints

## Important Configuration

### Environment Variables

```env
NUXT_PUBLIC_BASE_URL=http://localhost:3000
NUXT_PUBLIC_RECAPTCHA_SITE_KEY=your_recaptcha_key
PROXY_DOMAIN=rotki.com  # or staging.rotki.com
PROXY_INSECURE=true     # for http proxy in development
```

### Runtime Config

- `nuxt.config.ts` contains environment-specific settings
- API proxy configuration for backend integration
- OAuth client IDs, the Monerium URL, the reCAPTCHA site key and the WalletConnect project ID come from the Go server's `/env.js` at runtime. Read them with `useRuntimeEnv()`, never `useRuntimeConfig()`; the `NUXT_PUBLIC_*` build values are only the fallback. Add a new public value that may change per deployment there, not to `runtimeConfig.public`.

## Content Management

### Content Structure

- `content/` directory for markdown files
- Collections: documents, jobs, testimonials, legal
- Dynamic content loading with remote/local fallback
- Configurable content sources via environment variables

### Content Types

- **Documents**: General site content
- **Jobs**: Job postings with structured data
- **Testimonials**: Customer testimonials
- **Legal**: Privacy policy, terms of service

## Testing Strategy

### Frontend Unit Tests (Vitest)

- Test utilities and composables
- Component testing with Vue Test Utils
- API mocking with MSW

### Go Backend Tests

- Standard `go test` with `httptest` for HTTP handlers
- Table-driven tests for validation and configuration
- Mock servers for external API testing (OAuth, GitHub)
- Run with `make test-go` or `make test-race`

### E2E Tests (Playwright)

- Critical user flows (registration, payment, subscription)
- Run through the Go server in dev mode: pages from the Nuxt dev server, `/webapi` from a mock API (`tests/e2e/mock-api`)

## Payment Processing

### Supported Payment Methods

1. **Credit/Debit Cards**: Braintree integration
2. **PayPal**: Direct PayPal integration
3. **Cryptocurrency**: ETH and USDC on multiple networks

### Payment Flow

1. Plan selection with proper validation
2. Payment method selection
3. Payment processing with proper error handling
4. Subscription activation and confirmation

### Security Considerations

- CSRF protection on all payment endpoints
- PCI compliance through Braintree
- Secure session management with auto-logout
- Content Security Policy implementation

## Internationalization

### Current Setup

- Single locale (en-US) with extensible i18n structure
- Translation files in JSON format (`i18n/locales/`)
- Proper pluralization and interpolation support

### Key i18n Patterns

- Use `useI18n()` composable in components
- Namespace translations by feature
- Include translation keys in component props for reusability

## Go Backend

The `backend/` directory contains a Go server that replaces the Node.js SSR layer. See `backend/README.md` for full documentation.

### Architecture

- Serves Nuxt-generated static files (`nuxt generate`) with SPA fallback
- Handles a few API routes: OAuth token exchange, CSP and payment error reports, releases, ENS avatars, the seasonal logo, payment token icons, homepage messages, NFT sponsorship, GitHub webhooks
- Does not serve `/webapi` or `/media` in production (Traefik routes them to the Python backend); dev mode can proxy them with `PROXY_DOMAIN`
- Permanent redirects (`permanentRedirects` in `internal/api/routing/routes.go`), since the static preset cannot send real 301s
- Background scheduler for cache warming (NFT images, releases)
- No Node.js runtime in production — single Go binary + static files

### Go Development

```bash
make build-go    # Build production binary
make test-go     # Run Go tests
make coverage    # Test coverage report
make check       # vet + lint + test (Go + frontend)
```

### Key Go Patterns

- Go 1.27, minimal dependencies (stdlib `net/http`, go-redis)
- L1 (memory) + L2 (Redis) caching with graceful fallback
- Filesystem-based image cache with zero-copy serving via `http.ServeContent`
- Input validation via `internal/validate` package
- golangci-lint v2 with 23 linters, 0 issues required

## Deployment

### Build Process

- **Static Site Generation** with `pnpm generate` for the frontend
- Go backend binary serves static files and API routes
- Proper asset optimization and code splitting
- Environment-specific configuration via env vars

### Docker Support

- Scratch-based container with Go binary + static files (no OS, no shell)
- No Node.js runtime required in production
- Single process — no PM2 or process manager needed

## Common Development Tasks

### Adding New Payment Methods

1. Update payment types in `types/index.ts`
2. Add UI components in `components/checkout/`
3. Create composable for payment logic
4. Update store methods for state management
5. Add proper error handling and validation

### Adding New Content Types

1. Create content collection in `content/`
2. Add type definitions in `types/`
3. Create display components in `components/content/`
4. Update content queries in pages

### Web3 Integration

- Use `useWallet()` for wallet connections
- Handle network switching and validation
- Implement proper error handling for blockchain interactions
- Use the composables in `modules/web3/sponsorship/` for NFT-related functionality

## Security Best Practices

- Always validate user input with Zod schemas
- Use CSRF tokens for state-changing operations
- Implement proper session management
- Sanitize user content before rendering
- Use environment variables for sensitive configuration
