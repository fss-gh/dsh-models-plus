# dsh-models-plus

English | [中文](README.zh.md)

[![Listed on dsh-plugin.org](https://dsh-plugin.org/badges/listed.svg)](https://dsh-plugin.org/plugins/gongstudent/dsh-models-plus)

DeepSeek Harness loopback local route extension plugin, integrated via the official `settings.models.footer` extension slot:
1. **Loopback Local Route Proxy**: Provides a configurable local proxy service (default `8317`), bridging OpenAI and Anthropic protocols to models configured in Harness, allowing external clients like Cline, Claude Dev, Cursor, and LibreChat to connect seamlessly.
2. **Request Headers & Body Overrides**: Edit per-provider inbound/upstream protocol, headers and body overrides from the Local Route Proxy card; the customization applies to proxy requests and, when the "Apply to DSH native calls" switch is on, to DSH's own model calls for that provider.
3. **Zero-Conflict UI Extension**: Seamlessly attaches to the bottom of Settings -> Models using DSH's official slot extension contract, preserving all official features (built-in model search, bulk select/deselect, DeepSeek Account login, etc.), **completely eliminating version update breakages and blank screen issues**.

---

## Highlights

### 1. Local Route Proxy (Configurable port, default `8317`)
- **Bidirectional protocol bridge**: Translates incoming OpenAI (`/v1/chat/completions`, `/v1/responses`) and Anthropic (`/v1/messages`) requests to any upstream protocol configured per route. Same-protocol requests are passed through (including streaming); cross-protocol streams buffer the upstream answer and synthesize SSE events for the caller's protocol.
- **Upstream URL compatibility**: OpenAI-compatible `baseURL` values do not need to end in `/v1`; the route appends `/chat/completions` or `/responses` (e.g. `.../api/coding/paas/v4` → `.../api/coding/paas/v4/chat/completions`). Anthropic routes append `/v1/messages` (a base ending in `/v1` is also accepted).
- **Credentials and timeouts**: Caller `Authorization` / `x-api-key` values are never forwarded; the configured route credential is injected instead. A configured but unresolvable credential fails loudly. Upstream header timeout and body idle timeout (`streamIdleTimeoutMs`, default 300 s) abort the upstream call and return 504.
- **Health check & route discovery**: `GET /health` inspects available routes and server status.
- **Dynamic port configuration**: Easily toggle on/off and customize port (`1024`–`65535`) directly from the Models settings page with instant hot reload.

### 2. Request Headers & Body Overrides
- **Per-route customization**: In Settings -> Models, pick the route from the provider dropdown inside the Local Route Proxy card at the bottom of the page. Protocol Conversion sits on the left (upstream model protocol / local route client protocol), and Request Customization sits on the right (header and body overrides, DSH native-call switch, and scope note).
- **Header overrides**: JSON object (e.g. `{"X-Custom-Header": "value"}`) with valid HTTP header names and string values; invalid entries are rejected on save and load.
- **Body overrides**: JSON object (e.g. `{"temperature": 0.7}`) shallow-merged over the top-level upstream request body.
- **DSH native-call switch**: Each provider's Request Customization column has an "Apply to DSH native calls" switch (default on, config field `nativeCustomization`). On: the same `headers` and `bodyOverrides` apply to both local route proxy requests and DSH's own model calls for that provider. Off: they apply only to local route proxy requests; DSH-native calls have the profile header overrides removed and `bodyOverrides` skipped.
- **Scope and limits**: Request customization always applies to local route proxy requests for that provider. On DSH-native calls, `headers` are written by DSH's native `llm-pi-ai` adapter into the request header copy, while `bodyOverrides` are merged into the final JSON request body by a fetch interceptor scoped to DSH-native calls; this covers fetch-based protocols (OpenAI Chat/Responses, Anthropic, etc.). WebSocket transports and non-fetch SDK paths such as Bedrock do not receive `bodyOverrides`, and DSH's reserved attribution headers still take precedence and cannot be overridden.

### 3. Long-term Slot-based Architecture
- **Zero intrusive replacement**: Does not disable or replace core DSH packages (`ui-settings-models` or `llm-pi-ai`), ensuring upstream updates and improvements work out of the box.
- **Cross-platform & version resilient**: Works reliably on both DSH Web and Desktop (v0.1.x, v0.2.x, and future releases).

---

## Installation Guide (Windows / macOS / Linux)

### Requirements
- Node.js >= 22
- Git
- pnpm

### One-line Installation
Run in terminal:

```sh
# For Web profile:
dsh plugin --profile web add -w github:gongstudent/dsh-models-plus

# For Desktop profile:
dsh plugin --profile desktop add -w github:gongstudent/dsh-models-plus
```

Start Harness:
```sh
dsh web
```

Navigate to Settings -> Models; the Local Route Proxy card is ready at the bottom of the page. Pick a provider to configure Protocol Conversion and Request Customization in the two-column panel, including Header/Body Overrides and the Apply to DSH native calls switch.

---

## Verification

```sh
curl http://127.0.0.1:8317/health
```

Response example:
```json
{"status":"ok","host":"127.0.0.1","routes":["deepseek","openai","anthropic"],"endpoints":["/v1/chat/completions","/v1/responses","/v1/messages"]}
```

---

## Permissions & risk

- **Loopback only**: the proxy binds `127.0.0.1` and is not reachable from other machines.
- **Your upstreams, your keys**: requests go only to the providers you configured, using the credential the harness resolves for that route (`Authorization: Bearer …` or `x-api-key` at the upstream). This plugin stores no key and calls no other service.
- **No telemetry**: beyond proxying your own requests and answering `GET /health` on the loopback, it makes no network calls.
- **One local port**: enabling the route opens a single TCP port (default `8317`, `1024`–`65535`); no other system setting is changed.
- **Compatibility**: Web and Desktop profiles of DeepSeek Harness (v0.1.x / v0.2.x and later), registered through the official `settings.models.footer` slot — no official package is replaced.

---

## Development

```sh
pnpm install            # toolchain only; the @deepseek-ai/* host packages are external
pnpm typecheck          # tsc --noEmit over src/ and build/
pnpm smoke              # behavioural checks for the proxy against a stubbed upstream
pnpm build              # rebuilds lib/ (host half + client bundle)
```

- **`lib/` is committed on purpose**: an out-of-tree client plugin is served
  straight from it, so a source change must be followed by `pnpm build` and the
  rebuilt `lib/` committed alongside it.
- **The build is deterministic**: CSS Module class names and the module paths
  the bundle records are repository-relative, so the same sources build to
  byte-identical artifacts in any checkout directory.
- `pnpm prepare-src [checkout] [--dry-run]` re-syncs the vendored adapter
  modules from a harness checkout. It never touches `src/index.ts` or
  `src/client/**`, which are this plugin's own.
