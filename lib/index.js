import z from "@deepseek-ai/schemastery";
import { createServer, validateHeaderName, validateHeaderValue } from "node:http";
import { credentialRef } from "@deepseek-ai/dsh-credentials";
import { MAX_TIMER_DELAY_MS } from "@deepseek-ai/dsh-timeout";
import { RetryPolicySchema, resolveRetryPolicy } from "@deepseek-ai/dsh-llm";
import { builtinProviders, getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import { createProvider } from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
//#region src/catalog.ts
/**
* Materialization of one provider route's model catalog. The installed pi-ai
* catalog supplies defaults keyed by model id, and a profile's own model
* entries override them field by field, so a route naming a catalog provider
* stays configuration-free while a route pi-ai has never heard of is fully
* describable from `settings.yaml`.
*
* Every pi-ai `Model` field the harness cannot default is required here rather
* than at request time: an unserviceable route fails while its configuration is
* being resolved, which is the earliest point that can name the offending key.
*
* @module dsh-llm-pi-ai/catalog
*/
/**
* Pricing for a model the installed catalog does not describe. The harness
* never reads pi-ai's cost metadata — `replay.ts` zeroes it and no consumer
* reports spend — so this is the absence of a fact, not a configurable rate.
*/
const NO_COST = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0
};
/** Every request modality a profile may declare. */
const MODALITIES = Object.keys({
	text: true,
	image: true
});
/**
* One entry's modality list, or `undefined` when it states no answer. Absent
* and empty mean the same thing — `[]` describes a model that accepts nothing
* and could serve no request — which is what makes an entry naming a catalog
* model without declaring modalities keep the catalog's, since the config
* schema materializes `[]` for an absent array.
* @param configured - the list a `models` or `modelOverrides` entry supplied.
* @returns the declared modalities, or `undefined` to ask the next level.
*/
function declaredInput(configured) {
	return configured === void 0 || configured.length === 0 ? void 0 : [...configured];
}
/** Every pi-ai thinking level a profile may declare, in escalation order. */
const THINKING_LEVELS = Object.keys({
	off: true,
	minimal: true,
	low: true,
	medium: true,
	high: true,
	xhigh: true,
	max: true
});
/** Reasoning-dispatch wire formats a profile may name, most-reached first. */
const SUPPORTED_THINKING_FORMATS = Object.keys({
	"openai": true,
	"deepseek": true,
	"openrouter": true,
	"together": true,
	"zai": true,
	"qwen": true,
	"string-thinking": true,
	"ant-ling": true
});
let providerIndex;
/**
* Installed catalog providers by id, constructed once. Each entry owns the API
* implementations for its own models, which is why a catalog route reuses this
* provider instead of being rebuilt from parts.
* @returns the catalog provider index.
*/
function catalogProviders() {
	providerIndex ??= new Map(builtinProviders().map((provider) => [provider.id, provider]));
	return providerIndex;
}
/**
* The installed catalog provider for one route, when pi-ai ships one.
* @param provider - provider route key.
* @returns the catalog provider, or `undefined` for a route pi-ai does not ship.
*/
function catalogProvider(provider) {
	return catalogProviders().get(provider);
}
/**
* The installed catalog models for one route, indexed by model id.
* @param provider - provider route key.
* @returns catalog models by id; empty for a route pi-ai does not ship.
*/
function catalogModels(provider) {
	if (!catalogProviders().has(provider)) return /* @__PURE__ */ new Map();
	const models = getBuiltinModels(provider);
	return new Map(models.map((model) => [model.id, model]));
}
/** Report a route the deployment cannot serve, naming the settings key at fault. */
function invalid(provider, detail) {
	throw new Error(`llm-pi-ai: provider "${provider}" ${detail}`);
}
/**
* The one wire protocol a catalog route's shipped models agree on. This is what
* lets a deployment add a model the installed catalog has not caught up with —
* a provider's newest release — without restating the protocol its siblings
* already use. A route whose shipped models disagree (an OpenAI-style catalog
* spanning Responses and Chat Completions) has no such answer, so a model it
* does not describe must name its protocol at the route.
*/
function sharedCatalogApi(defaults) {
	const apis = /* @__PURE__ */ new Set();
	for (const model of defaults.values()) apis.add(model.api);
	return apis.size === 1 ? [...apis][0] : void 0;
}
/**
* Resolve one model's reasoning capability from its declared efforts.
*
* A declared dict translates to pi-ai's `thinkingLevelMap` with every level
* decided explicitly: declared levels carry their wire spelling, undeclared
* levels are pinned to `null` (unsupported). Pinning matters because pi-ai's
* own defaulting is asymmetric — an absent key means "supported" for the five
* base levels but "unsupported" for `xhigh`/`max` — and a profile author
* should not need to know that. A declared `off` with no value is the one
* exception: it stays absent from the map, which pi-ai reads as "supported,
* send nothing" — the correct dispatch where not thinking is the parameter's
* absence — while `off` with a value sends that value.
* @param provider - provider route key, for diagnostics.
* @param entry - the configured model entry.
* @param base - the installed catalog entry of the same id, when one exists.
* @returns the reasoning fields the materialized model carries.
*/
function resolveModelReasoning(provider, entry, base) {
	const efforts = entry.reasoningEfforts;
	if (efforts === void 0) return { reasoning: base?.reasoning ?? false };
	if (efforts === false) return { reasoning: false };
	if (efforts === null || Object.keys(efforts).length === 0) invalid(provider, `model "${entry.id}" has an empty reasoningEfforts; declare the offered levels, set false for a non-reasoning model, or omit the field to keep the installed catalog's capability`);
	const declared = THINKING_LEVELS.flatMap((level) => {
		const wire = efforts[level];
		return wire === void 0 ? [] : [[level, wire]];
	});
	for (const [level, wire] of declared) if (wire === null) {
		if (level !== "off") invalid(provider, `model "${entry.id}" reasoningEfforts.${level} needs the wire value dispatch should send; only "off" may leave it empty`);
	} else if (wire.length === 0) invalid(provider, `model "${entry.id}" reasoningEfforts.${level} must not be an empty string`);
	if (!declared.some(([level]) => level !== "off")) invalid(provider, `model "${entry.id}" reasoningEfforts offers no level beyond "off"; declare a thinking level, or set reasoningEfforts to false for a non-reasoning model`);
	const map = {};
	for (const level of THINKING_LEVELS) {
		const wire = efforts[level];
		if (wire === void 0) map[level] = null;
		else if (wire !== null) map[level] = wire;
	}
	return {
		reasoning: true,
		thinkingLevelMap: map
	};
}
/**
* Resolve one model's compat block from the profile's reasoning switches.
*
* A model switch wins over the route switch; whatever neither sets keeps the
* installed entry's value, and a field no layer decides falls through to
* pi-ai's baseURL-derived detection. Only an `openai-completions` model takes
* the switches at all: a model-level switch on any other protocol fails
* resolution, while a route-level default skips past such models — the same
* posture as the route-level `reasoning` default, which also must not fail
* models it does not fit.
* @param provider - provider route key, for diagnostics.
* @param entry - the configured model entry.
* @param route - the route-level switches, when any.
* @param base - the installed catalog entry of the same id, when one exists.
* @param api - the model's resolved wire protocol.
* @returns a `compat` field to spread into the model, or nothing.
*/
function resolveModelCompat(provider, entry, route, base, api) {
	const thinkingFormat = entry.compat?.thinkingFormat ?? route?.thinkingFormat;
	const supportsReasoningEffort = entry.compat?.supportsReasoningEffort ?? route?.supportsReasoningEffort;
	if (thinkingFormat === void 0 && supportsReasoningEffort === void 0) return {};
	if (api !== "openai-completions") {
		if (entry.compat?.thinkingFormat !== void 0 || entry.compat?.supportsReasoningEffort !== void 0) invalid(provider, `model "${entry.id}" sets compat reasoning switches, but its api is "${api}"; thinkingFormat and supportsReasoningEffort exist only on openai-completions`);
		return {};
	}
	return { compat: {
		...base?.api === api ? base.compat : void 0,
		...thinkingFormat === void 0 ? {} : { thinkingFormat },
		...supportsReasoningEffort === void 0 ? {} : { supportsReasoningEffort }
	} };
}
/**
* Materialize one route's catalog by merging the installed catalog defaults
* under the configured entries. A route with no configured `models` serves the
* installed catalog unchanged, which is what keeps an existing
* `providers: { deepseek: { apiKeyEnv: … } }` profile working untouched.
* @param request - the route-level catalog facts.
* @returns the materialized models and the explicitly configured request caps.
*/
function resolveRouteModels(request) {
	const { provider } = request;
	const defaults = catalogModels(provider);
	const providerBaseUrl = catalogProvider(provider)?.baseUrl;
	const configured = request.models ?? [];
	const overrides = request.modelOverrides ?? {};
	for (const [id, override] of Object.entries(overrides)) {
		if (id.length === 0) invalid(provider, "has a modelOverrides entry with an empty model id");
		if (defaults.size === 0) invalid(provider, `sets modelOverrides for "${id}", but the installed catalog does not describe this route; a declared route spells every model out in its models list`);
		if (configured.length > 0) invalid(provider, `sets modelOverrides for "${id}" beside a models list; models already replaces the served catalog, so declare the fields on its entries`);
		if (!defaults.has(id)) invalid(provider, `modelOverrides names "${id}", which the installed catalog does not describe`);
		if ("id" in override) invalid(provider, `modelOverrides entry "${id}" sets "id", which is the dict key`);
	}
	const entries = configured.length > 0 ? configured : [...defaults.values()].map((model) => ({
		id: model.id,
		...overrides[model.id]
	}));
	if (entries.length === 0) invalid(provider, "resolves no models; the installed catalog does not describe this route, so its models must be listed in configuration");
	const routeApi = sharedCatalogApi(defaults);
	const routeCompatDefined = request.compat?.thinkingFormat !== void 0 || request.compat?.supportsReasoningEffort !== void 0;
	const seen = /* @__PURE__ */ new Set();
	const configuredMaxTokens = /* @__PURE__ */ new Map();
	const models = entries.map((entry) => {
		if (entry.id.length === 0) invalid(provider, "has a model with an empty id");
		if (seen.has(entry.id)) invalid(provider, `lists model "${entry.id}" more than once`);
		seen.add(entry.id);
		const base = defaults.get(entry.id);
		const api = request.api ?? base?.api ?? routeApi;
		if (api === void 0) invalid(provider, `model "${entry.id}" needs an api; the installed catalog does not describe it, so set the route's api to the wire protocol its endpoint speaks`);
		const baseUrl = request.baseURL ?? base?.baseUrl ?? providerBaseUrl;
		if (baseUrl === void 0) invalid(provider, `model "${entry.id}" needs a baseURL; the installed catalog does not describe this route`);
		const contextWindow = entry.contextWindow ?? base?.contextWindow ?? request.defaultContextWindow;
		if (!Number.isInteger(contextWindow) || contextWindow <= 0) invalid(provider, `model "${entry.id}" contextWindow must be a positive integer`);
		const maxTokens = entry.maxTokens ?? base?.maxTokens ?? request.defaultMaxTokens;
		if (!Number.isInteger(maxTokens) || maxTokens <= 0) invalid(provider, `model "${entry.id}" maxTokens must be a positive integer`);
		if (entry.maxTokens !== void 0) configuredMaxTokens.set(entry.id, entry.maxTokens);
		return {
			...base,
			id: entry.id,
			name: entry.name ?? base?.name ?? entry.id,
			api,
			provider,
			baseUrl,
			input: declaredInput(entry.input) ?? base?.input ?? [...request.defaultInput],
			cost: base?.cost ?? NO_COST,
			contextWindow,
			maxTokens,
			...resolveModelReasoning(provider, entry, base),
			...resolveModelCompat(provider, entry, request.compat, base, api)
		};
	});
	if (routeCompatDefined && !models.some((model) => model.api === "openai-completions")) invalid(provider, "sets compat reasoning switches, but no model on the route speaks openai-completions; thinkingFormat and supportsReasoningEffort exist only on that protocol");
	return {
		models,
		configuredMaxTokens
	};
}
//#endregion
//#region src/provider.ts
/**
* Construction of the pi-ai `Provider` that one configured route registers into
* the adapter's `Models` collection.
*
* Two constructions, one decision: a route the installed catalog ships, whose
* profile does not override the wire protocol, **reuses that catalog provider**
* with its models replaced — the catalog provider owns API implementations this
* package cannot reconstruct (Bedrock loads its Smithy module through a
* separate entry point), so rebuilding it from parts would silently narrow
* which providers work. Every other route — one pi-ai has never heard of, or a
* catalog route pointed at a different protocol — is built by `createProvider`
* over the protocol table below.
*
* Credentials never reach this module's storage: the harness resolves a route's
* key through `ctx.credentials` before the request enters pi-ai and hands it
* over as a stream option, which `Models` presents to `resolve()` as the
* credential key.
*
* @module dsh-llm-pi-ai/provider
*/
/**
* Wire protocols a configured route may name, mapped to pi-ai's lazily loaded
* implementations. Each entry is the factory that pi-ai's matching provider
* factory uses, so a hand-declared route reaches exactly the implementation a
* catalog route would.
*
* The table is deliberately narrow: the protocols a hand-declared route
* actually reaches for today, each completely describable with a key, an
* endpoint, and headers. Bedrock signs with SigV4 over AWS credentials and a
* region, Vertex needs a project, a location, and application-default
* credentials, Azure needs provider environment plus an api-version, and Codex
* authenticates through OAuth — none of which this configuration shape can
* express, so offering them would hand back a provider that cannot
* authenticate. The remainder are absent for want of a consumer rather than a
* blocker: each is one line here once a deployment needs it. Catalog routes
* still reach every protocol through their own provider; only an explicit
* override is refused.
*/
const PROTOCOLS = {
	"openai-completions": openAICompletionsApi,
	"openai-responses": openAIResponsesApi,
	"anthropic-messages": anthropicMessagesApi
};
/**
* Every wire protocol a configured route may name, most-reached first. The
* order is the table's and therefore stable; a configuration surface offering
* a choice presents the first as its default, which is why the protocol a
* hand-declared gateway most often speaks — and the one endpoint interrogation
* can read — leads.
* @returns the supported protocol identifiers.
*/
function supportedProtocols() {
	return Object.keys(PROTOCOLS);
}
/**
* Api-key auth for a route the harness authenticates itself. `Models` calls
* this after the adapter has already resolved the route's credential, so a
* missing key here is not this layer's failure: a named-but-unresolvable
* reference has already failed the request with `MISSING_CREDENTIAL`, and a
* route naming no credential at all is deliberately unauthenticated. Reporting
* it as configured hands the decision to the protocol, which is where the
* requirement actually lives — pi-ai's OpenAI-compatible implementation, for
* one, still insists on a key or an `Authorization` header of its own.
* @param name - display name used as the resolution's status label.
* @returns the api-key auth for a harness-authenticated route.
*/
function harnessApiKeyAuth(name) {
	return {
		name,
		resolve: ({ credential }) => Promise.resolve({
			auth: credential?.key === void 0 ? {} : { apiKey: credential.key },
			source: name
		})
	};
}
/**
* The auth one route resolves its credential through.
*
* A catalog route keeps the installed provider's own auth, which is what
* preserves provider-native ambient discovery for a profile naming no
* credential. That holds even when the profile repoints the protocol: which
* environment a provider reads is a property of the provider, not of the wire
* format its models speak.
*
* The single addition covers a catalog provider that offers no api-key method
* at all. pi-ai resolves a request's `apiKey` override only when the provider
* declares one (`resolveProviderAuth` checks `provider.auth.apiKey` before
* honouring the override), so an OAuth-only provider — `openai-codex` is the
* one the installed catalog ships — would refuse a profile's explicit key with
* `Provider is not configured` before any request went out. Adding the harness
* method beside the provider's own restores that route. A keyless profile adds
* nothing and still reports the honest refusal, because this adapter resolves
* credentials through its own seam and holds no OAuth store to fall back on.
* @param spec - the resolved route facts.
* @param catalog - the installed catalog provider, when pi-ai ships one.
* @returns the auth to construct this route's provider with.
*/
function routeAuth(spec, catalog) {
	if (catalog === void 0) return { apiKey: harnessApiKeyAuth(spec.displayName) };
	if (catalog.auth.apiKey !== void 0 || !spec.namesCredential) return catalog.auth;
	return {
		...catalog.auth,
		apiKey: harnessApiKeyAuth(spec.displayName)
	};
}
/**
* Reuse an installed catalog provider with this route's models and identity.
* Model dispatch stays with the catalog provider, so its API implementations,
* compatibility quirks, and ambient credential discovery are preserved exactly.
* Catalog-owned dynamic refresh is dropped: this route's catalog is the
* settings document, and a background refresh would contradict it.
*/
function reuseCatalogProvider(base, spec) {
	const baseUrl = spec.baseURL ?? base.baseUrl;
	return {
		id: spec.provider,
		name: spec.displayName,
		...baseUrl === void 0 ? {} : { baseUrl },
		auth: routeAuth(spec, base),
		getModels: () => spec.models,
		stream: (model, context, options) => base.stream(model, context, options),
		streamSimple: (model, context, options) => base.streamSimple(model, context, options)
	};
}
/**
* Build the pi-ai provider for one resolved route.
* @param spec - the resolved route facts.
* @returns the provider to register in the adapter's `Models` collection.
* @throws Error when the route names a wire protocol this build cannot serve.
*/
function buildProvider(spec) {
	const catalog = catalogProvider(spec.provider);
	if (catalog !== void 0 && spec.api === void 0) return reuseCatalogProvider(catalog, spec);
	const factory = spec.api === void 0 ? void 0 : PROTOCOLS[spec.api];
	if (factory === void 0) throw new Error(`llm-pi-ai: provider "${spec.provider}" names api "${spec.api}", which this build cannot serve; supported protocols are ${supportedProtocols().join(", ")}`);
	return createProvider({
		id: spec.provider,
		name: spec.displayName,
		...spec.baseURL === void 0 ? {} : { baseUrl: spec.baseURL },
		auth: routeAuth(spec, catalog),
		models: spec.models,
		api: factory()
	});
}
//#endregion
//#region src/config.ts
/** Default maximum idle interval while an adapter stream read is outstanding. */
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 3e5;
/** Context capacity assumed for a model neither configuration nor the catalog sizes. */
const DEFAULT_CONTEXT_WINDOW = 262144;
/** Output capability assumed for a model neither configuration nor the catalog sizes. */
const DEFAULT_MAX_TOKENS = 32768;
/**
* Modalities assumed for a model neither configuration nor the catalog
* declares. Text is the floor every supported protocol certainly carries, so
* this is the absence of a declaration rather than a guess at the endpoint:
* nothing can interrogate a gateway for its modalities, and the two wrong
* answers do not cost the same. Under-claiming refuses the image before it is
* attached, naming the model. Over-claiming admits one the provider then
* rejects mid-turn, after the message is durable, leaving the session
* repeating a request that cannot succeed.
*/
const DEFAULT_INPUT = ["text"];
/** Default local proxy port when none has been selected yet. */
const DEFAULT_LOCAL_ROUTE_PORT = 8317;
const thinkingBudgets = z.object({
	minimal: z.number(),
	low: z.number(),
	medium: z.number(),
	high: z.number()
});
const compatProfile = z.object({
	thinkingFormat: z.union(SUPPORTED_THINKING_FORMATS),
	supportsReasoningEffort: z.boolean()
});
/**
* Keys are the offered levels, values their wire spellings. A valueless key
* (`off:`) survives validation because schemastery passes nullable data
* through before any member schema runs — `z.const(null)` only controls the
* error for non-null wrong values and what a configuration UI renders.
* Only resolution decides which levels may leave the value empty, so the
* diagnostic can name the route and model. The assertion narrows
* schemastery's `Dict`, which types every literal key as required; dict
* validation checks only present keys, so the runtime value is a partial record.
*/
const reasoningEfforts = z.dict(z.union([z.string(), z.const(null)]), z.union(THINKING_LEVELS));
/** The fields a `models` entry and a `modelOverrides` value share; only the id's home differs. */
const modelFields = {
	name: z.string(),
	contextWindow: z.number().step(1).min(1),
	maxTokens: z.number().step(1).min(1),
	input: z.array(z.union(MODALITIES)),
	reasoningEfforts: z.union([z.const(false), reasoningEfforts]),
	compat: compatProfile
};
const modelProfile = z.object({
	id: z.string().required(),
	...modelFields
});
/** A {@link modelProfile} whose id lives in the `modelOverrides` dict key. */
const modelOverride = z.object(modelFields);
const profile = z.object({
	apiKeyEnv: z.string().role("credential-ref"),
	displayName: z.string(),
	api: z.union(supportedProtocols()),
	inboundApi: z.union(supportedProtocols()),
	baseURL: z.string(),
	models: z.array(modelProfile),
	modelOverrides: z.dict(modelOverride),
	compat: compatProfile,
	defaultContextWindow: z.number().step(1).min(1).default(DEFAULT_CONTEXT_WINDOW),
	defaultMaxTokens: z.number().step(1).min(1).default(DEFAULT_MAX_TOKENS),
	defaultInput: z.array(z.union(MODALITIES)).default([...DEFAULT_INPUT]),
	headers: z.dict(z.string()),
	bodyOverrides: z.dict(z.any()),
	nativeCustomization: z.boolean(),
	reasoning: z.union(THINKING_LEVELS),
	thinkingBudgets,
	cacheRetention: z.union([
		"none",
		"short",
		"long"
	]),
	transport: z.union([
		"sse",
		"websocket",
		"websocket-cached",
		"auto"
	]),
	timeoutMs: z.natural(),
	websocketConnectTimeoutMs: z.natural(),
	streamIdleTimeoutMs: z.number().min(Number.MIN_VALUE).max(MAX_TIMER_DELAY_MS).default(DEFAULT_STREAM_IDLE_TIMEOUT_MS),
	retryPolicy: RetryPolicySchema
});
z.object({
	providers: z.dict(profile).default({}),
	localRoute: z.object({
		enabled: z.boolean().default(false),
		port: z.number().step(1).min(1024).max(65535).default(DEFAULT_LOCAL_ROUTE_PORT)
	}).default({
		enabled: false,
		port: DEFAULT_LOCAL_ROUTE_PORT
	})
});
/** Reject removed pre-release profile fields and name their replacements. */
function rejectRemovedFields(provider, source) {
	const legacy = source;
	if ("provider" in legacy) throw new Error(`llm-pi-ai: provider "${provider}" sets "provider", which moved to the providers dict key`);
	if ("maxRetries" in legacy || "maxRetryDelayMs" in legacy) throw new Error(`llm-pi-ai: provider "${provider}" sets maxRetries or maxRetryDelayMs, which were removed; compose agent recovery with dsh-llm-retry`);
}
function assertHeaderMap(provider, headers) {
	if (headers === void 0) return;
	if (typeof headers !== "object" || headers === null || Array.isArray(headers)) throw new Error(`llm-pi-ai: provider "${provider}" headers must be an object mapping header names to string values`);
	for (const [name, value] of Object.entries(headers)) try {
		validateHeaderName(name);
		if (typeof value !== "string") throw new TypeError("value must be a string");
		validateHeaderValue(name, value);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(`llm-pi-ai: provider "${provider}" headers entry "${name}" is invalid: ${reason}`);
	}
}
/**
* Validate profiles and return a detached route-keyed map suitable for
* per-request reads. This is the one explicit resolve step, so an omitted dict
* resolves to the empty (dormant) route set here rather than through a hidden
* fallback, and each route's models and pi-ai provider are materialized once.
* @param providers - configured provider profiles keyed by route.
* @returns validated profiles in configuration order.
*/
function resolveProfiles(providers) {
	if (Array.isArray(providers)) throw new Error("llm-pi-ai: providers is now a dict keyed by provider route, not an array of profiles");
	const entries = Object.entries(providers ?? {});
	const resolved = /* @__PURE__ */ new Map();
	for (const [provider, source] of entries) {
		rejectRemovedFields(provider, source);
		if (provider.length === 0) throw new Error("llm-pi-ai: provider names must be non-empty");
		assertHeaderMap(provider, source.headers);
		if (source.bodyOverrides !== void 0 && (typeof source.bodyOverrides !== "object" || source.bodyOverrides === null || Array.isArray(source.bodyOverrides))) throw new Error(`llm-pi-ai: provider "${provider}" bodyOverrides must be an object`);
		if (source.nativeCustomization !== void 0 && typeof source.nativeCustomization !== "boolean") throw new Error(`llm-pi-ai: provider "${provider}" nativeCustomization must be a boolean`);
		if (source.baseURL !== void 0 && source.baseURL.length === 0) throw new Error(`llm-pi-ai: provider "${provider}" has an empty baseURL`);
		if (source.displayName !== void 0 && source.displayName.length === 0) throw new Error(`llm-pi-ai: provider "${provider}" has an empty displayName`);
		const streamIdleTimeoutMs = source.streamIdleTimeoutMs ?? 3e5;
		if (!Number.isFinite(streamIdleTimeoutMs) || streamIdleTimeoutMs <= 0 || streamIdleTimeoutMs > MAX_TIMER_DELAY_MS) throw new Error(`llm-pi-ai: provider "${provider}" streamIdleTimeoutMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`);
		const defaultInput = [...source.defaultInput ?? DEFAULT_INPUT];
		if (defaultInput.length === 0) throw new Error(`llm-pi-ai: provider "${provider}" defaultInput must name at least one modality`);
		const displayName = source.displayName ?? provider;
		const catalog = resolveRouteModels({
			provider,
			...source.api === void 0 ? {} : { api: source.api },
			...source.baseURL === void 0 ? {} : { baseURL: source.baseURL },
			...source.models === void 0 ? {} : { models: source.models },
			...source.modelOverrides === void 0 ? {} : { modelOverrides: source.modelOverrides },
			...source.compat === void 0 ? {} : { compat: source.compat },
			defaultInput,
			defaultContextWindow: source.defaultContextWindow ?? 262144,
			defaultMaxTokens: source.defaultMaxTokens ?? 32768
		});
		const { apiKeyEnv, retryPolicy, models: _models, displayName: _displayName, ...rest } = source;
		resolved.set(provider, {
			...rest,
			provider,
			displayName,
			...apiKeyEnv === void 0 ? {} : { apiKeyEnv: credentialRef(apiKeyEnv) },
			streamIdleTimeoutMs,
			retryPolicy: resolveRetryPolicy(retryPolicy, `llm-pi-ai: provider "${provider}" retryPolicy`),
			...rest.headers === void 0 ? {} : { headers: { ...rest.headers } },
			...rest.thinkingBudgets === void 0 ? {} : { thinkingBudgets: { ...rest.thinkingBudgets } },
			configuredMaxTokens: catalog.configuredMaxTokens,
			piProvider: buildProvider({
				provider,
				displayName,
				...source.api === void 0 ? {} : { api: source.api },
				...source.baseURL === void 0 ? {} : { baseURL: source.baseURL },
				models: catalog.models,
				namesCredential: apiKeyEnv !== void 0
			})
		});
	}
	return resolved;
}
//#endregion
//#region src/local-route.ts
/** Loopback HTTP proxy and protocol conversion for configured pi-ai routes. */
const HOST = "127.0.0.1";
const MAX_BODY_BYTES = 10485760;
/** {@link MAX_BODY_BYTES} spelled for the refusal a caller reads. */
const MAX_BODY_LABEL = "10 MiB";
/**
* How long the upstream endpoint may take to *answer* before the request is
* abandoned. It bounds the wait for response headers alone: a stream that has
* already started is never cut off mid-answer, which is what a whole-request
* deadline would do to a long completion.
*/
const UPSTREAM_HEADER_TIMEOUT_MS = 12e4;
const SELECTOR_HEADER = "x-dsh-provider";
const PROTOCOL_PATHS = {
	"openai-completions": "/v1/chat/completions",
	"openai-responses": "/v1/responses",
	"anthropic-messages": "/v1/messages"
};
/**
* Path appended to a provider's `baseUrl` to reach its upstream endpoint.
* OpenAI clients resolve `chat/completions` and `responses` relative to their
* baseURL (which may end in `/v4`, `/compatible-mode/v1`, `/api/v1`, ...), so
* prefixing `/v1` would break every gateway whose version segment is not
* `/v1`. Anthropic's SDK always calls `/v1/messages`, but also accept a base
* already ending at `/v1` or at the full endpoint.
*/
const PROTOCOL_SUFFIXES = {
	"openai-completions": "/chat/completions",
	"openai-responses": "/responses",
	"anthropic-messages": "/v1/messages"
};
/** Index one route set by the model ids its routes can serve. */
function buildRouteIndex(source) {
	const byModel = /* @__PURE__ */ new Map();
	for (const [provider, profile] of source) for (const model of profile.piProvider.getModels()) {
		const outbound = model.api ?? profile.api;
		if (!isLocalRouteProtocol(outbound)) continue;
		const candidate = {
			provider,
			profile,
			model,
			outbound
		};
		const bucket = byModel.get(model.id);
		if (bucket === void 0) byModel.set(model.id, [candidate]);
		else bucket.push(candidate);
	}
	return {
		source,
		byModel
	};
}
/**
* A request this route refuses before any upstream call.
*
* Carries the status the caller sees, so a request naming a model no route
* serves is not reported as an upstream failure: the two demand opposite
* responses — fix the request, or retry against a recovered upstream. Every
* other throw on the request path reaches the caller as `502`.
*/
var LocalRouteRequestError = class extends Error {
	status;
	constructor(message, status) {
		super(message);
		this.status = status;
		this.name = "LocalRouteRequestError";
	}
};
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function protocolOfPath(pathname) {
	return Object.entries(PROTOCOL_PATHS).find(([, path]) => path === pathname)?.[0];
}
function isLocalRouteProtocol(value) {
	return value === "openai-completions" || value === "openai-responses" || value === "anthropic-messages";
}
function metadataUserId(metadata) {
	return isRecord(metadata) && typeof metadata["user_id"] === "string" ? metadata["user_id"] : void 0;
}
/** Map an inbound protocol's `tool_choice` to the Chat Completions shape. */
function toolChoiceToChat(protocol, choice) {
	if (choice === void 0) return void 0;
	if (protocol === "openai-completions") return choice;
	if (protocol === "anthropic-messages") {
		if (!isRecord(choice)) return void 0;
		switch (choice["type"]) {
			case "auto": return "auto";
			case "none": return "none";
			case "any": return "required";
			case "tool": {
				const name = choice["name"];
				return typeof name === "string" ? {
					type: "function",
					function: { name }
				} : void 0;
			}
			default: return;
		}
	}
	if (typeof choice === "string") return choice;
	if (isRecord(choice) && choice["type"] === "function") {
		const fn = isRecord(choice["function"]) ? choice["function"] : {};
		const name = typeof choice["name"] === "string" ? choice["name"] : fn["name"];
		return typeof name === "string" ? {
			type: "function",
			function: { name }
		} : void 0;
	}
}
/** Map the intermediate Chat `tool_choice` to the target protocol's shape. */
function toolChoiceFromChat(protocol, choice) {
	if (choice === void 0) return void 0;
	if (protocol === "openai-completions") return choice;
	if (typeof choice === "string") {
		if (choice !== "auto" && choice !== "none" && choice !== "required") return void 0;
		if (protocol === "anthropic-messages") return choice === "required" ? { type: "any" } : { type: choice };
		return choice;
	}
	if (!isRecord(choice) || choice["type"] !== "function") return void 0;
	const fn = isRecord(choice["function"]) ? choice["function"] : {};
	const name = typeof fn["name"] === "string" ? fn["name"] : typeof choice["name"] === "string" ? choice["name"] : void 0;
	if (name === void 0) return void 0;
	return protocol === "anthropic-messages" ? {
		type: "tool",
		name
	} : {
		type: "function",
		name
	};
}
function scalarText(value, fallback = "") {
	if (typeof value === "string") return value;
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	return fallback;
}
function jsonText(value, fallback = "{}") {
	if (typeof value === "string") return value;
	if (value === void 0) return fallback;
	const encoded = JSON.stringify(value);
	return typeof encoded === "string" ? encoded : fallback;
}
function textOf(value) {
	if (typeof value === "string") return value;
	if (value === void 0 || value === null) return "";
	return (Array.isArray(value) ? value : [value]).flatMap((part) => {
		if (!isRecord(part)) return [];
		const text = part["text"] ?? part["input_text"] ?? part["output_text"];
		return typeof text === "string" ? [text] : [];
	}).join("");
}
function openAIContent(value) {
	if (typeof value === "string") return value;
	if (!Array.isArray(value)) return value;
	const converted = value.flatMap((part) => {
		if (!isRecord(part)) return [part];
		if (part["type"] === "text" && typeof part["text"] === "string") return [{
			type: "text",
			text: part["text"]
		}];
		if (part["type"] === "image" && isRecord(part["source"])) {
			const source = part["source"];
			const url = source["type"] === "base64" && typeof source["data"] === "string" ? `data:${scalarText(source["media_type"], "application/octet-stream")};base64,${source["data"]}` : typeof source["url"] === "string" ? source["url"] : void 0;
			return url === void 0 ? [] : [{
				type: "image_url",
				image_url: { url }
			}];
		}
		if (part["type"] === "input_text" || part["type"] === "output_text") return [{
			type: "text",
			text: scalarText(part["text"])
		}];
		if (part["type"] === "input_image") {
			const url = isRecord(part["image_url"]) ? part["image_url"]["url"] : part["image_url"];
			return typeof url === "string" ? [{
				type: "image_url",
				image_url: { url }
			}] : [];
		}
		if (part["type"] === "refusal" && typeof part["refusal"] === "string") return [{
			type: "text",
			text: part["refusal"]
		}];
		if (part["type"] === "thinking" || part["type"] === "redacted_thinking") return [];
		return [part];
	});
	return converted.every((part) => isRecord(part) && part["type"] === "text" && typeof part["text"] === "string") ? converted.map((part) => part["text"]).join("") : converted;
}
function anthropicContent(value) {
	if (value === void 0 || value === null) return [];
	if (typeof value === "string") return value.length === 0 ? [] : [{
		type: "text",
		text: value
	}];
	if (!Array.isArray(value)) {
		const text = scalarText(value);
		return text.length === 0 ? [] : [{
			type: "text",
			text
		}];
	}
	return value.flatMap((part) => {
		if (typeof part === "string") return part.length === 0 ? [] : [{
			type: "text",
			text: part
		}];
		if (!isRecord(part)) {
			const text = scalarText(part);
			return text.length === 0 ? [] : [{
				type: "text",
				text
			}];
		}
		if (part["type"] === "text" || part["type"] === "tool_use" || part["type"] === "tool_result") return [part];
		if (part["type"] === "image_url" && isRecord(part["image_url"])) {
			const url = part["image_url"]["url"];
			if (typeof url !== "string") return [];
			if (url.startsWith("data:")) {
				const match = /^data:([^;,]+);base64,(.*)$/.exec(url);
				if (match !== null) return [{
					type: "image",
					source: {
						type: "base64",
						media_type: match[1],
						data: match[2]
					}
				}];
			}
			return [{
				type: "image",
				source: {
					type: "url",
					url
				}
			}];
		}
		if (part["type"] === "input_image") return anthropicContent([{
			type: "image_url",
			image_url: { url: isRecord(part["image_url"]) ? part["image_url"]["url"] : part["image_url"] }
		}]);
		if (part["type"] === "thinking" || part["type"] === "redacted_thinking") return [];
		const text = textOf([part]);
		return text.length === 0 ? [] : [{
			type: "text",
			text
		}];
	});
}
function responsesContent(value, role = "user") {
	const textType = role === "assistant" ? "output_text" : "input_text";
	if (value === void 0 || value === null) return [];
	if (typeof value === "string") return value.length === 0 ? [] : [{
		type: textType,
		text: value
	}];
	if (!Array.isArray(value)) {
		const text = scalarText(value);
		return text.length === 0 ? [] : [{
			type: textType,
			text
		}];
	}
	return value.flatMap((part) => {
		if (typeof part === "string") return part.length === 0 ? [] : [{
			type: textType,
			text: part
		}];
		if (!isRecord(part)) return [];
		if (part["type"] === "text") return typeof part["text"] === "string" && part["text"].length > 0 ? [{
			type: textType,
			text: part["text"]
		}] : [];
		if (part["type"] === "input_text" || part["type"] === "output_text") return typeof part["text"] === "string" && part["text"].length > 0 ? [{
			type: textType,
			text: part["text"]
		}] : [];
		if (part["type"] === "refusal") return typeof part["refusal"] === "string" && part["refusal"].length > 0 ? [{
			type: textType,
			text: part["refusal"]
		}] : [];
		if (part["type"] === "image_url" && isRecord(part["image_url"])) {
			const url = part["image_url"]["url"];
			return typeof url === "string" ? [{
				type: "input_image",
				image_url: url
			}] : [];
		}
		if (part["type"] === "input_image") return [part];
		return [];
	});
}
/** Convert one supported request into OpenAI Chat Completions as an intermediate form. */
function requestToChat(protocol, body) {
	if (protocol === "openai-completions") return { ...body };
	if (protocol === "anthropic-messages") {
		const messages = [];
		const system = textOf(body["system"]);
		if (system.length > 0) messages.push({
			role: "system",
			content: system
		});
		for (const item of Array.isArray(body["messages"]) ? body["messages"] : []) {
			if (!isRecord(item)) continue;
			const blocks = Array.isArray(item["content"]) ? item["content"] : [item["content"]];
			for (const block of blocks) {
				if (!isRecord(block) || block["type"] !== "tool_result") continue;
				const result = block["content"];
				messages.push({
					role: "tool",
					tool_call_id: block["tool_use_id"],
					content: typeof result === "string" ? result : textOf(result)
				});
			}
			const normal = blocks.filter((block) => !(isRecord(block) && (block["type"] === "tool_result" || block["type"] === "thinking" || block["type"] === "redacted_thinking")));
			if (normal.length === 0) continue;
			const toolCalls = normal.flatMap((block) => {
				if (!isRecord(block) || block["type"] !== "tool_use") return [];
				return [{
					id: block["id"],
					type: "function",
					function: {
						name: block["name"],
						arguments: JSON.stringify(block["input"] ?? {})
					}
				}];
			});
			const content = openAIContent(normal.filter((block) => !(isRecord(block) && block["type"] === "tool_use")));
			const hasContent = typeof content === "string" ? content.length > 0 : Array.isArray(content) ? content.length > 0 : content !== void 0;
			if (!hasContent && toolCalls.length === 0) continue;
			messages.push({
				role: item["role"],
				...hasContent ? { content } : { content: null },
				...toolCalls.length === 0 ? {} : { tool_calls: toolCalls }
			});
		}
		const tools = Array.isArray(body["tools"]) ? body["tools"].filter(isRecord).map((tool) => ({
			type: "function",
			function: {
				name: tool["name"],
				description: tool["description"],
				parameters: tool["input_schema"] ?? {
					type: "object",
					properties: {}
				}
			}
		})).filter((tool) => typeof tool.function.name === "string" && tool.function.name.length > 0) : [];
		const toolChoice = toolChoiceToChat("anthropic-messages", body["tool_choice"]);
		const user = typeof body["user"] === "string" && body["user"].length > 0 ? body["user"] : metadataUserId(body["metadata"]);
		const stop = body["stop_sequences"];
		return {
			model: body["model"],
			messages,
			...body["max_tokens"] === void 0 ? {} : { max_tokens: body["max_tokens"] },
			...body["temperature"] === void 0 ? {} : { temperature: body["temperature"] },
			...body["top_p"] === void 0 ? {} : { top_p: body["top_p"] },
			...stop === void 0 ? {} : { stop: Array.isArray(stop) ? stop : [stop] },
			...body["stream"] === void 0 ? {} : { stream: body["stream"] },
			...tools.length === 0 ? {} : { tools },
			...toolChoice === void 0 || tools.length === 0 ? {} : { tool_choice: toolChoice },
			...user === void 0 ? {} : { user }
		};
	}
	const messages = [];
	const instructions = textOf(body["instructions"]);
	if (instructions.length > 0) messages.push({
		role: "system",
		content: instructions
	});
	const input = body["input"];
	if (typeof input === "string" && input.length > 0) messages.push({
		role: "user",
		content: input
	});
	for (const item of Array.isArray(input) ? input : []) {
		if (!isRecord(item)) continue;
		if (item["type"] === "function_call_output") {
			const output = item["output"];
			messages.push({
				role: "tool",
				tool_call_id: item["call_id"],
				content: typeof output === "string" ? output : openAIContent(output)
			});
		} else if (item["type"] === "function_call") {
			const call = {
				id: item["call_id"],
				type: "function",
				function: {
					name: item["name"],
					arguments: jsonText(item["arguments"], "{}")
				}
			};
			const last = messages[messages.length - 1];
			if (last !== void 0 && last["role"] === "assistant" && Array.isArray(last["tool_calls"])) last["tool_calls"].push(call);
			else messages.push({
				role: "assistant",
				content: null,
				tool_calls: [call]
			});
		} else if (item["type"] === "reasoning" || item["type"] === "item_reference") continue;
		else if (item["content"] !== void 0 || item["role"] !== void 0) {
			const role = typeof item["role"] === "string" ? item["role"] : "user";
			const content = openAIContent(item["content"]);
			if (content === void 0) continue;
			const last = messages[messages.length - 1];
			if (role === "assistant" && last !== void 0 && last["role"] === "assistant" && typeof last["content"] === "string" && typeof content === "string") last["content"] = last["content"].length === 0 ? content : `${last["content"]}\n${content}`;
			else messages.push({
				role,
				content
			});
		}
	}
	const tools = Array.isArray(body["tools"]) ? body["tools"].filter(isRecord).map((tool) => tool["type"] === "function" ? {
		type: "function",
		function: {
			name: tool["name"],
			description: tool["description"],
			parameters: tool["parameters"]
		}
	} : tool) : [];
	const toolChoice = toolChoiceToChat("openai-responses", body["tool_choice"]);
	const user = typeof body["user"] === "string" && body["user"].length > 0 ? body["user"] : metadataUserId(body["metadata"]);
	return {
		model: body["model"],
		messages,
		...body["max_output_tokens"] === void 0 ? {} : { max_tokens: body["max_output_tokens"] },
		...body["temperature"] === void 0 ? {} : { temperature: body["temperature"] },
		...body["top_p"] === void 0 ? {} : { top_p: body["top_p"] },
		...body["stream"] === void 0 ? {} : { stream: body["stream"] },
		...tools.length === 0 ? {} : { tools },
		...toolChoice === void 0 ? {} : { tool_choice: toolChoice },
		...user === void 0 ? {} : { user }
	};
}
/** Convert the intermediate Chat request to the selected upstream protocol. */
function requestFromChat(protocol, chat, defaultMaxTokens) {
	if (protocol === "openai-completions") return { ...chat };
	const sourceMessages = Array.isArray(chat["messages"]) ? chat["messages"].filter(isRecord) : [];
	const isSystemRole = (role) => role === "system" || role === "developer";
	const system = sourceMessages.filter((message) => isSystemRole(message["role"])).map((message) => textOf(message["content"])).filter((text) => text.length > 0).join("\n\n");
	const messages = sourceMessages.filter((message) => !isSystemRole(message["role"]));
	if (protocol === "anthropic-messages") {
		const converted = [];
		let pendingToolResults = [];
		const flushToolResults = () => {
			if (pendingToolResults.length === 0) return;
			converted.push({
				role: "user",
				content: pendingToolResults
			});
			pendingToolResults = [];
		};
		for (const message of messages) {
			if (message["role"] === "tool") {
				const raw = message["content"];
				pendingToolResults.push({
					type: "tool_result",
					tool_use_id: message["tool_call_id"],
					content: typeof raw === "string" ? raw : anthropicContent(raw)
				});
				continue;
			}
			flushToolResults();
			const content = anthropicContent(message["content"]);
			const toolCalls = Array.isArray(message["tool_calls"]) ? message["tool_calls"].filter(isRecord) : [];
			for (const call of toolCalls) {
				const fn = isRecord(call["function"]) ? call["function"] : {};
				let input = {};
				try {
					input = JSON.parse(jsonText(fn["arguments"]));
				} catch {
					input = { raw: fn["arguments"] };
				}
				content.push({
					type: "tool_use",
					id: call["id"],
					name: fn["name"],
					input
				});
			}
			if (content.length === 0) continue;
			converted.push({
				role: message["role"] === "assistant" ? "assistant" : "user",
				content
			});
		}
		flushToolResults();
		const tools = Array.isArray(chat["tools"]) ? chat["tools"].filter(isRecord).flatMap((tool) => {
			if (tool["type"] !== void 0 && tool["type"] !== "function") return [];
			const fn = isRecord(tool["function"]) ? tool["function"] : {};
			if (typeof fn["name"] !== "string" || fn["name"].length === 0) return [];
			return [{
				name: fn["name"],
				description: fn["description"],
				input_schema: fn["parameters"] ?? {
					type: "object",
					properties: {}
				}
			}];
		}) : [];
		const toolChoice = toolChoiceFromChat("anthropic-messages", chat["tool_choice"]);
		const stop = chat["stop"] === void 0 ? void 0 : Array.isArray(chat["stop"]) ? chat["stop"] : [chat["stop"]];
		const userId = typeof chat["user"] === "string" && chat["user"].length > 0 ? chat["user"] : metadataUserId(chat["metadata"]);
		return {
			model: chat["model"],
			messages: converted,
			max_tokens: chat["max_completion_tokens"] ?? chat["max_tokens"] ?? defaultMaxTokens,
			...system.length === 0 ? {} : { system },
			...chat["temperature"] === void 0 ? {} : { temperature: chat["temperature"] },
			...chat["top_p"] === void 0 ? {} : { top_p: chat["top_p"] },
			...stop === void 0 ? {} : { stop_sequences: stop },
			...chat["stream"] === void 0 ? {} : { stream: chat["stream"] },
			...tools.length === 0 ? {} : { tools },
			...toolChoice === void 0 || tools.length === 0 ? {} : { tool_choice: toolChoice },
			...userId === void 0 ? {} : { metadata: { user_id: userId } }
		};
	}
	const input = [];
	for (const message of messages) {
		if (message["role"] === "tool") {
			const raw = message["content"];
			const output = typeof raw === "string" ? raw : responsesContent(raw, "user");
			input.push({
				type: "function_call_output",
				call_id: message["tool_call_id"],
				output: Array.isArray(output) && output.length === 0 ? "" : output
			});
			continue;
		}
		const role = message["role"] === "assistant" ? "assistant" : "user";
		const content = responsesContent(message["content"], role);
		if (content.length > 0) input.push({
			role,
			content
		});
		const toolCalls = Array.isArray(message["tool_calls"]) ? message["tool_calls"].filter(isRecord) : [];
		for (const call of toolCalls) {
			const fn = isRecord(call["function"]) ? call["function"] : {};
			input.push({
				type: "function_call",
				call_id: call["id"],
				name: fn["name"],
				arguments: jsonText(fn["arguments"], "{}")
			});
		}
	}
	const tools = Array.isArray(chat["tools"]) ? chat["tools"].filter(isRecord).flatMap((tool) => {
		if (tool["type"] !== void 0 && tool["type"] !== "function") return [];
		const fn = isRecord(tool["function"]) ? tool["function"] : {};
		if (typeof fn["name"] !== "string" || fn["name"].length === 0) return [];
		return [{
			type: "function",
			name: fn["name"],
			description: fn["description"],
			parameters: fn["parameters"] ?? {
				type: "object",
				properties: {}
			}
		}];
	}) : [];
	const toolChoice = toolChoiceFromChat("openai-responses", chat["tool_choice"]);
	const metadata = {};
	if (isRecord(chat["metadata"])) {
		for (const [key, value] of Object.entries(chat["metadata"])) if (typeof value === "string") metadata[key] = value;
	}
	if (metadata["user_id"] === void 0 && typeof chat["user"] === "string" && chat["user"].length > 0) metadata["user_id"] = chat["user"];
	return {
		model: chat["model"],
		input,
		...system.length === 0 ? {} : { instructions: system },
		...chat["max_completion_tokens"] === void 0 && chat["max_tokens"] === void 0 ? {} : { max_output_tokens: chat["max_completion_tokens"] ?? chat["max_tokens"] },
		...chat["temperature"] === void 0 ? {} : { temperature: chat["temperature"] },
		...chat["top_p"] === void 0 ? {} : { top_p: chat["top_p"] },
		...chat["stream"] === void 0 ? {} : { stream: chat["stream"] },
		...tools.length === 0 ? {} : { tools },
		...toolChoice === void 0 || tools.length === 0 ? {} : { tool_choice: toolChoice },
		...Object.keys(metadata).length === 0 ? {} : { metadata }
	};
}
function usageNumber(value) {
	return typeof value === "number" && Number.isFinite(value) ? value : void 0;
}
function responseToCanonical(protocol, body) {
	if (protocol === "openai-completions") {
		const choice = (Array.isArray(body["choices"]) ? body["choices"].filter(isRecord) : [])[0] ?? {};
		const message = isRecord(choice["message"]) ? choice["message"] : {};
		const usage = isRecord(body["usage"]) ? body["usage"] : {};
		const inputTokens = usageNumber(usage["prompt_tokens"]);
		const outputTokens = usageNumber(usage["completion_tokens"]);
		const cachedTokens = isRecord(usage["prompt_tokens_details"]) ? usageNumber(usage["prompt_tokens_details"]["cached_tokens"]) : void 0;
		return {
			id: scalarText(body["id"], `chatcmpl-${Date.now()}`),
			model: scalarText(body["model"]),
			text: textOf(message["content"]),
			finishReason: typeof choice["finish_reason"] === "string" ? choice["finish_reason"] : null,
			toolCalls: (Array.isArray(message["tool_calls"]) ? message["tool_calls"].filter(isRecord) : []).map((call) => {
				const fn = isRecord(call["function"]) ? call["function"] : {};
				return {
					id: scalarText(call["id"]),
					name: scalarText(fn["name"]),
					arguments: jsonText(fn["arguments"])
				};
			}),
			...inputTokens === void 0 ? {} : { inputTokens },
			...outputTokens === void 0 ? {} : { outputTokens },
			...cachedTokens === void 0 ? {} : { cacheReadInputTokens: cachedTokens }
		};
	}
	if (protocol === "anthropic-messages") {
		const content = Array.isArray(body["content"]) ? body["content"].filter(isRecord) : [];
		const usage = isRecord(body["usage"]) ? body["usage"] : {};
		const rawInput = usageNumber(usage["input_tokens"]);
		const cacheRead = usageNumber(usage["cache_read_input_tokens"]);
		const cacheWrite = usageNumber(usage["cache_creation_input_tokens"]);
		const inputTokens = rawInput === void 0 && cacheRead === void 0 && cacheWrite === void 0 ? void 0 : (rawInput ?? 0) + (cacheRead ?? 0) + (cacheWrite ?? 0);
		const outputTokens = usageNumber(usage["output_tokens"]);
		return {
			id: scalarText(body["id"], `msg_${Date.now()}`),
			model: scalarText(body["model"]),
			text: textOf(content),
			finishReason: body["stop_reason"] === "max_tokens" ? "length" : body["stop_reason"] === "tool_use" ? "tool_calls" : typeof body["stop_reason"] === "string" ? "stop" : null,
			toolCalls: content.filter((block) => block["type"] === "tool_use").map((block) => ({
				id: scalarText(block["id"]),
				name: scalarText(block["name"]),
				arguments: jsonText(block["input"])
			})),
			...inputTokens === void 0 ? {} : { inputTokens },
			...outputTokens === void 0 ? {} : { outputTokens },
			...cacheRead === void 0 ? {} : { cacheReadInputTokens: cacheRead },
			...cacheWrite === void 0 ? {} : { cacheCreationInputTokens: cacheWrite }
		};
	}
	const output = Array.isArray(body["output"]) ? body["output"].filter(isRecord) : [];
	const usage = isRecord(body["usage"]) ? body["usage"] : {};
	const inputTokens = usageNumber(usage["input_tokens"]);
	const outputTokens = usageNumber(usage["output_tokens"]);
	const cachedTokens = isRecord(usage["input_tokens_details"]) ? usageNumber(usage["input_tokens_details"]["cached_tokens"]) : void 0;
	const bodyText = body["output_text"];
	const text = typeof bodyText === "string" && bodyText.length > 0 ? bodyText : textOf(output.flatMap((item) => {
		const content = item["content"];
		return Array.isArray(content) ? content : [];
	}));
	const incompleteReason = isRecord(body["incomplete_details"]) ? body["incomplete_details"]["reason"] : void 0;
	return {
		id: scalarText(body["id"], `resp_${Date.now()}`),
		model: scalarText(body["model"]),
		text,
		finishReason: body["status"] === "completed" ? "stop" : body["status"] === "incomplete" ? incompleteReason === "max_output_tokens" ? "length" : "stop" : null,
		toolCalls: output.filter((item) => item["type"] === "function_call").map((item) => ({
			id: scalarText(item["call_id"] ?? item["id"]),
			name: scalarText(item["name"]),
			arguments: jsonText(item["arguments"])
		})),
		...inputTokens === void 0 ? {} : { inputTokens },
		...outputTokens === void 0 ? {} : { outputTokens },
		...cachedTokens === void 0 ? {} : { cacheReadInputTokens: cachedTokens }
	};
}
function canonicalToResponse(protocol, value) {
	if (protocol === "openai-completions") {
		const toolCalls = value.toolCalls.map((call) => ({
			id: call.id,
			type: "function",
			function: {
				name: call.name,
				arguments: call.arguments
			}
		}));
		return {
			id: value.id,
			object: "chat.completion",
			created: Math.floor(Date.now() / 1e3),
			model: value.model,
			choices: [{
				index: 0,
				message: {
					role: "assistant",
					content: value.text,
					...toolCalls.length === 0 ? {} : { tool_calls: toolCalls }
				},
				finish_reason: toolCalls.length > 0 ? "tool_calls" : value.finishReason ?? "stop"
			}],
			usage: {
				prompt_tokens: value.inputTokens ?? 0,
				completion_tokens: value.outputTokens ?? 0,
				total_tokens: (value.inputTokens ?? 0) + (value.outputTokens ?? 0),
				...value.cacheReadInputTokens === void 0 ? {} : { prompt_tokens_details: { cached_tokens: value.cacheReadInputTokens } }
			}
		};
	}
	if (protocol === "anthropic-messages") {
		const content = value.text.length === 0 ? [] : [{
			type: "text",
			text: value.text
		}];
		for (const call of value.toolCalls) {
			let input = {};
			try {
				input = JSON.parse(call.arguments);
			} catch {
				input = { raw: call.arguments };
			}
			content.push({
				type: "tool_use",
				id: call.id,
				name: call.name,
				input
			});
		}
		const cacheRead = value.cacheReadInputTokens ?? 0;
		const cacheWrite = value.cacheCreationInputTokens ?? 0;
		return {
			id: value.id,
			type: "message",
			role: "assistant",
			model: value.model,
			content,
			stop_reason: value.toolCalls.length > 0 ? "tool_use" : value.finishReason === "length" ? "max_tokens" : "end_turn",
			stop_sequence: null,
			usage: {
				input_tokens: Math.max(0, (value.inputTokens ?? 0) - cacheRead - cacheWrite),
				output_tokens: value.outputTokens ?? 0,
				...cacheRead > 0 ? { cache_read_input_tokens: cacheRead } : {},
				...cacheWrite > 0 ? { cache_creation_input_tokens: cacheWrite } : {}
			}
		};
	}
	const messageId = `msg_${value.id}`;
	const output = value.text.length === 0 ? [] : [{
		id: messageId,
		type: "message",
		status: "completed",
		role: "assistant",
		content: [{
			type: "output_text",
			text: value.text,
			annotations: []
		}]
	}];
	output.push(...value.toolCalls.map((call) => ({
		id: `fc_${call.id}`,
		type: "function_call",
		status: "completed",
		call_id: call.id,
		name: call.name,
		arguments: call.arguments
	})));
	return {
		id: value.id,
		object: "response",
		created_at: Math.floor(Date.now() / 1e3),
		status: "completed",
		model: value.model,
		output,
		output_text: value.text,
		usage: {
			input_tokens: value.inputTokens ?? 0,
			output_tokens: value.outputTokens ?? 0,
			total_tokens: (value.inputTokens ?? 0) + (value.outputTokens ?? 0),
			...value.cacheReadInputTokens === void 0 ? {} : { input_tokens_details: { cached_tokens: value.cacheReadInputTokens } }
		}
	};
}
function endpoint(baseURL, protocol) {
	const base = new URL(baseURL);
	const normalized = base.pathname.replace(/\/+$/, "");
	const suffix = PROTOCOL_SUFFIXES[protocol];
	if (normalized.endsWith(suffix)) return base.toString();
	let addition = suffix;
	if (protocol === "anthropic-messages") {
		if (normalized.endsWith("/messages")) return base.toString();
		if (normalized.endsWith("/v1")) addition = "/messages";
	}
	base.pathname = `${normalized}${addition}`.replace(/\/+/g, "/");
	return base.toString();
}
function selectRoute(index, inbound, body, headers) {
	const headerSelector = headers[SELECTOR_HEADER];
	const selectorHeader = typeof headerSelector === "string" ? headerSelector : Array.isArray(headerSelector) ? headerSelector.find((value) => typeof value === "string" && value.length > 0) : void 0;
	const bodyProvider = typeof body["provider"] === "string" && body["provider"].length > 0 ? body["provider"] : void 0;
	const selector = selectorHeader !== void 0 && selectorHeader.length > 0 ? selectorHeader : bodyProvider;
	const dropProviderField = selectorHeader === void 0 && bodyProvider !== void 0;
	const modelId = typeof body["model"] === "string" ? body["model"] : void 0;
	if (modelId === void 0 || modelId.length === 0) throw new LocalRouteRequestError("Request body must contain a non-empty model.", 400);
	const candidates = (index.byModel.get(modelId) ?? []).filter((candidate) => candidate.profile.inboundApi === void 0 || candidate.profile.inboundApi.length === 0 || candidate.profile.inboundApi === inbound);
	if (selector !== void 0) {
		const selected = candidates.find((candidate) => candidate.provider === selector);
		if (selected === void 0) throw new LocalRouteRequestError(`Provider "${selector}" does not expose model "${modelId}" through ${inbound}.`, 404);
		return {
			...selected,
			inbound,
			dropProviderField
		};
	}
	if (candidates.length === 0) throw new LocalRouteRequestError(`No local route exposes model "${modelId}" through ${inbound}.`, 404);
	if (candidates.length > 1) throw new LocalRouteRequestError(`Model "${modelId}" is ambiguous; send the ${SELECTOR_HEADER} header with one of: ${candidates.map((c) => c.provider).join(", ")}.`, 400);
	return {
		...candidates[0],
		inbound,
		dropProviderField
	};
}
async function readBody(request) {
	let size = 0;
	const chunks = [];
	for await (const chunk of request) {
		const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		size += buffer.byteLength;
		if (size > MAX_BODY_BYTES) throw new LocalRouteRequestError(`Request body exceeds the ${MAX_BODY_LABEL} local-route limit.`, 413);
		chunks.push(buffer);
	}
	let parsed;
	try {
		parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
	} catch {
		throw new LocalRouteRequestError("Request body must be valid JSON.", 400);
	}
	if (!isRecord(parsed)) throw new LocalRouteRequestError("Request body must be a JSON object.", 400);
	return parsed;
}
const OMITTED_REQUEST_HEADERS = /* @__PURE__ */ new Set([
	"connection",
	"content-length",
	"content-encoding",
	"host",
	"keep-alive",
	"proxy-authenticate",
	"proxy-authorization",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade",
	"expect",
	"accept-encoding",
	"cookie",
	"authorization",
	"x-api-key",
	"api-key",
	"x-goog-api-key",
	SELECTOR_HEADER
]);
const OMITTED_RESPONSE_HEADERS = /* @__PURE__ */ new Set([
	"content-length",
	"content-encoding",
	"connection",
	"keep-alive",
	"transfer-encoding",
	"upgrade",
	"proxy-authenticate",
	"proxy-authorization",
	"te",
	"trailer"
]);
function upstreamHeaders(request, route, apiKey) {
	const headers = new Headers();
	for (const [name, raw] of Object.entries(request.headers)) {
		if (OMITTED_REQUEST_HEADERS.has(name.toLowerCase()) || raw === void 0) continue;
		headers.set(name, Array.isArray(raw) ? raw.join(", ") : raw);
	}
	headers.set("content-type", "application/json");
	for (const [name, value] of Object.entries(route.model.headers ?? {})) headers.set(name, value);
	if (apiKey !== void 0) {
		if (route.outbound === "anthropic-messages") headers.set("x-api-key", apiKey);
		else headers.set("authorization", `Bearer ${apiKey}`);
	}
	if (route.outbound === "anthropic-messages" && !headers.has("anthropic-version")) headers.set("anthropic-version", "2023-06-01");
	for (const [name, value] of Object.entries(route.profile.headers ?? {})) headers.set(name, value);
	return headers;
}
function writeJson(response, status, body) {
	response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
	response.end(JSON.stringify(body));
}
function errorTypeForStatus(status, anthropic) {
	if (status === 401) return "authentication_error";
	if (status === 403) return "permission_error";
	if (status === 429) return "rate_limit_error";
	if (anthropic) {
		if (status === 404) return "not_found_error";
		if (status === 413) return "request_too_large";
		if (status === 529) return "overloaded_error";
		if (status >= 500) return "api_error";
		return "invalid_request_error";
	}
	if (status === 404) return "not_found_error";
	if (status >= 500) return "server_error";
	return "invalid_request_error";
}
function writeError(response, protocol, status, error) {
	const message = error instanceof Error ? error.message : String(error);
	const type = errorTypeForStatus(status, protocol === "anthropic-messages");
	if (protocol === "anthropic-messages") writeJson(response, status, {
		type: "error",
		error: {
			type,
			message
		}
	});
	else writeJson(response, status, { error: {
		type,
		message
	} });
}
/**
* Write one chunk, honoring the socket's backpressure. Resolves once the chunk
* was accepted or the buffer drained, and rejects when the caller disappeared
* or the response failed — without this, a slow client lets an upstream stream
* accumulate in this process's memory without bound.
*/
function writeChunk(response, chunk) {
	return new Promise((resolve, reject) => {
		if (response.write(chunk)) {
			resolve();
			return;
		}
		const settle = (error) => {
			response.off("drain", onDrain);
			response.off("error", onError);
			response.off("close", onClose);
			if (error === void 0) resolve();
			else reject(error);
		};
		const onDrain = () => {
			settle();
		};
		const onError = (error) => {
			settle(error);
		};
		const onClose = () => {
			settle(/* @__PURE__ */ new Error("client disconnected before the response drained"));
		};
		response.once("drain", onDrain);
		response.once("error", onError);
		response.once("close", onClose);
	});
}
async function pipeResponse(upstream, response, abort, idleTimeoutMs) {
	const headers = {};
	for (const [name, value] of upstream.headers) {
		const lower = name.toLowerCase();
		if (!OMITTED_RESPONSE_HEADERS.has(lower)) headers[name] = value;
	}
	response.writeHead(upstream.status, headers);
	if (upstream.body === null) {
		response.end();
		return;
	}
	const reader = upstream.body.getReader();
	let timer;
	const arm = () => {
		if (timer !== void 0) clearTimeout(timer);
		if (!(idleTimeoutMs > 0)) return;
		timer = setTimeout(() => {
			abort.abort(/* @__PURE__ */ new Error(`local route: the upstream endpoint sent no data for ${idleTimeoutMs / 1e3} s`));
		}, idleTimeoutMs);
		timer.unref?.();
	};
	try {
		for (;;) {
			arm();
			const result = await reader.read();
			if (result.done) break;
			if (timer !== void 0) clearTimeout(timer);
			await writeChunk(response, result.value);
		}
		response.end();
	} catch (error) {
		await reader.cancel().catch(() => {});
		if (!response.destroyed) response.destroy(error instanceof Error ? error : new Error(String(error)));
		throw error;
	} finally {
		if (timer !== void 0) clearTimeout(timer);
		reader.releaseLock();
	}
}
async function readResponseText(upstream, abort, idleTimeoutMs) {
	if (upstream.body === null) return "";
	const reader = upstream.body.getReader();
	const decoder = new TextDecoder();
	let text = "";
	let timer;
	const arm = () => {
		if (timer !== void 0) clearTimeout(timer);
		if (!(idleTimeoutMs > 0)) return;
		timer = setTimeout(() => {
			abort.abort(/* @__PURE__ */ new Error(`local route: the upstream endpoint sent no data for ${idleTimeoutMs / 1e3} s`));
		}, idleTimeoutMs);
		timer.unref?.();
	};
	try {
		for (;;) {
			arm();
			const result = await reader.read();
			if (result.done) break;
			if (timer !== void 0) clearTimeout(timer);
			text += decoder.decode(result.value, { stream: true });
		}
		text += decoder.decode();
		return text;
	} catch (error) {
		await reader.cancel().catch(() => {});
		throw error;
	} finally {
		if (timer !== void 0) clearTimeout(timer);
		reader.releaseLock();
	}
}
function upstreamErrorMessage(text) {
	const trimmed = text.trim();
	if (trimmed.length === 0) return void 0;
	try {
		const parsed = JSON.parse(trimmed);
		if (isRecord(parsed)) {
			const error = parsed["error"];
			if (isRecord(error) && typeof error["message"] === "string" && error["message"].length > 0) return error["message"];
			if (typeof error === "string" && error.length > 0) return error;
			if (typeof parsed["message"] === "string" && parsed["message"].length > 0) return parsed["message"];
		}
	} catch {}
	return trimmed.slice(0, 2e3);
}
async function sse(response, event, data) {
	const frame = event !== void 0 ? `event: ${event}\ndata: ` : "data: ";
	const payload = typeof data === "string" ? data : JSON.stringify(data);
	await writeChunk(response, Buffer.from(`${frame}${payload}\n\n`));
}
async function writeSyntheticStream(response, protocol, body) {
	response.writeHead(200, {
		"content-type": "text/event-stream; charset=utf-8",
		"cache-control": "no-cache",
		connection: "keep-alive"
	});
	if (protocol === "openai-completions") {
		const choice = Array.isArray(body["choices"]) && isRecord(body["choices"][0]) ? body["choices"][0] : {};
		const message = isRecord(choice["message"]) ? choice["message"] : {};
		const rawCalls = message["tool_calls"];
		const calls = Array.isArray(rawCalls) ? rawCalls : void 0;
		const delta = calls === void 0 ? message : {
			...message,
			tool_calls: calls.map((call, index) => isRecord(call) ? {
				index,
				...call
			} : call)
		};
		await sse(response, void 0, {
			id: body["id"],
			object: "chat.completion.chunk",
			created: body["created"],
			model: body["model"],
			choices: [{
				index: 0,
				delta,
				finish_reason: null
			}]
		});
		await sse(response, void 0, {
			id: body["id"],
			object: "chat.completion.chunk",
			created: body["created"],
			model: body["model"],
			choices: [{
				index: 0,
				delta: {},
				finish_reason: choice["finish_reason"] ?? "stop"
			}]
		});
		await sse(response, void 0, "[DONE]");
	} else if (protocol === "anthropic-messages") {
		await sse(response, "message_start", {
			type: "message_start",
			message: {
				...body,
				content: [],
				stop_reason: null,
				stop_sequence: null
			}
		});
		const content = Array.isArray(body["content"]) ? body["content"] : [];
		for (let index = 0; index < content.length; index += 1) {
			const block = content[index];
			const record = isRecord(block) ? block : {
				type: "text",
				text: String(block)
			};
			if (record["type"] === "tool_use") {
				await sse(response, "content_block_start", {
					type: "content_block_start",
					index,
					content_block: {
						type: "tool_use",
						id: record["id"],
						name: record["name"],
						input: {}
					}
				});
				await sse(response, "content_block_delta", {
					type: "content_block_delta",
					index,
					delta: {
						type: "input_json_delta",
						partial_json: JSON.stringify(record["input"] ?? {})
					}
				});
			} else if (record["type"] === "text" || record["type"] === void 0) {
				await sse(response, "content_block_start", {
					type: "content_block_start",
					index,
					content_block: {
						type: "text",
						text: ""
					}
				});
				if (typeof record["text"] === "string" && record["text"].length > 0) await sse(response, "content_block_delta", {
					type: "content_block_delta",
					index,
					delta: {
						type: "text_delta",
						text: record["text"]
					}
				});
			} else await sse(response, "content_block_start", {
				type: "content_block_start",
				index,
				content_block: { ...record }
			});
			await sse(response, "content_block_stop", {
				type: "content_block_stop",
				index
			});
		}
		await sse(response, "message_delta", {
			type: "message_delta",
			delta: {
				stop_reason: body["stop_reason"] ?? null,
				stop_sequence: null
			},
			usage: body["usage"]
		});
		await sse(response, "message_stop", { type: "message_stop" });
	} else {
		const responseId = typeof body["id"] === "string" ? body["id"] : "resp_synthetic";
		const output = Array.isArray(body["output"]) ? body["output"] : [];
		let sequence = 0;
		const emit = async (event, payload) => {
			await sse(response, event, {
				type: event,
				sequence_number: sequence,
				...payload
			});
			sequence += 1;
		};
		const inProgress = {
			...body,
			status: "in_progress",
			output: [],
			output_text: ""
		};
		await emit("response.created", { response: inProgress });
		await emit("response.in_progress", { response: inProgress });
		for (let outputIndex = 0; outputIndex < output.length; outputIndex += 1) {
			const item = isRecord(output[outputIndex]) ? output[outputIndex] : {};
			const type = item["type"];
			if (type === "message") {
				const itemId = typeof item["id"] === "string" ? item["id"] : `msg_${responseId}_${outputIndex}`;
				const itemBase = {
					id: itemId,
					type: "message",
					status: "in_progress",
					role: item["role"] ?? "assistant",
					content: []
				};
				await emit("response.output_item.added", {
					output_index: outputIndex,
					item: itemBase
				});
				const content = Array.isArray(item["content"]) ? item["content"] : [];
				for (let contentIndex = 0; contentIndex < content.length; contentIndex += 1) {
					const part = isRecord(content[contentIndex]) ? content[contentIndex] : {};
					if (part["type"] !== "output_text" && part["type"] !== "text") continue;
					const text = typeof part["text"] === "string" ? part["text"] : "";
					await emit("response.content_part.added", {
						item_id: itemId,
						output_index: outputIndex,
						content_index: contentIndex,
						part: {
							type: "output_text",
							text: "",
							annotations: []
						}
					});
					if (text.length > 0) await emit("response.output_text.delta", {
						item_id: itemId,
						output_index: outputIndex,
						content_index: contentIndex,
						delta: text,
						logprobs: []
					});
					await emit("response.output_text.done", {
						item_id: itemId,
						output_index: outputIndex,
						content_index: contentIndex,
						text,
						logprobs: []
					});
					await emit("response.content_part.done", {
						item_id: itemId,
						output_index: outputIndex,
						content_index: contentIndex,
						part: {
							type: "output_text",
							text,
							annotations: Array.isArray(part["annotations"]) ? part["annotations"] : []
						}
					});
				}
				await emit("response.output_item.done", {
					output_index: outputIndex,
					item: {
						...item,
						id: itemId,
						type: "message",
						status: "completed",
						content
					}
				});
			} else if (type === "function_call") {
				const itemId = typeof item["id"] === "string" ? item["id"] : `fc_${responseId}_${outputIndex}`;
				const callId = typeof item["call_id"] === "string" ? item["call_id"] : itemId;
				const name = typeof item["name"] === "string" ? item["name"] : "";
				const argumentsText = typeof item["arguments"] === "string" ? item["arguments"] : JSON.stringify(item["arguments"] ?? {});
				await emit("response.output_item.added", {
					output_index: outputIndex,
					item: {
						id: itemId,
						type: "function_call",
						status: "in_progress",
						call_id: callId,
						name,
						arguments: ""
					}
				});
				if (argumentsText.length > 0) await emit("response.function_call_arguments.delta", {
					item_id: itemId,
					output_index: outputIndex,
					delta: argumentsText
				});
				await emit("response.function_call_arguments.done", {
					item_id: itemId,
					output_index: outputIndex,
					name,
					arguments: argumentsText
				});
				await emit("response.output_item.done", {
					output_index: outputIndex,
					item: {
						...item,
						id: itemId,
						type: "function_call",
						status: "completed",
						call_id: callId,
						name,
						arguments: argumentsText
					}
				});
			} else {
				const itemId = typeof item["id"] === "string" ? item["id"] : `item_${responseId}_${outputIndex}`;
				await emit("response.output_item.added", {
					output_index: outputIndex,
					item: {
						...item,
						id: itemId,
						status: "in_progress"
					}
				});
				await emit("response.output_item.done", {
					output_index: outputIndex,
					item: {
						...item,
						id: itemId,
						status: "completed"
					}
				});
			}
		}
		await emit("response.completed", { response: {
			...body,
			output,
			status: body["status"] ?? "completed"
		} });
	}
	response.end();
}
async function handleProxy(request, response, options, index) {
	const url = new URL(request.url ?? "/", `http://${HOST}`);
	if (request.method === "GET" && url.pathname === "/health") {
		writeJson(response, 200, {
			status: "ok",
			host: HOST,
			routes: [...options.profiles().keys()],
			endpoints: Object.values(PROTOCOL_PATHS)
		});
		return;
	}
	const inbound = protocolOfPath(url.pathname);
	if (request.method !== "POST" || inbound === void 0) {
		writeError(response, inbound, 404, /* @__PURE__ */ new Error(`Use POST ${Object.values(PROTOCOL_PATHS).join(", ")} or GET /health.`));
		return;
	}
	let body;
	try {
		body = await readBody(request);
	} catch (error) {
		request.resume();
		writeError(response, inbound, error instanceof LocalRouteRequestError ? error.status : 400, error);
		return;
	}
	const abort = new AbortController();
	let clientGone = false;
	const onClientClose = () => {
		if (response.writableEnded) return;
		clientGone = true;
		abort.abort(/* @__PURE__ */ new Error("local route: the caller disconnected before the response was sent"));
	};
	response.on("close", onClientClose);
	let headerTimer;
	try {
		const route = selectRoute(index, inbound, body, request.headers);
		const apiKey = await options.resolveApiKey(route.provider, route.profile);
		const inboundStream = body["stream"] === true;
		const cleanBody = { ...body };
		if (route.dropProviderField) delete cleanBody["provider"];
		let outboundBody = route.inbound === route.outbound ? cleanBody : requestFromChat(route.outbound, requestToChat(inbound, cleanBody), route.model.maxTokens);
		outboundBody = {
			...outboundBody,
			...route.profile.bodyOverrides
		};
		outboundBody["stream"] = route.inbound === route.outbound && inboundStream ? outboundBody["stream"] !== false : false;
		headerTimer = setTimeout(() => {
			abort.abort(/* @__PURE__ */ new Error(`local route: the upstream endpoint did not answer within ${UPSTREAM_HEADER_TIMEOUT_MS / 1e3} s`));
		}, UPSTREAM_HEADER_TIMEOUT_MS);
		headerTimer.unref?.();
		const upstream = await fetch(endpoint(route.model.baseUrl, route.outbound), {
			method: "POST",
			headers: upstreamHeaders(request, route, apiKey),
			body: JSON.stringify(outboundBody),
			signal: abort.signal
		});
		clearTimeout(headerTimer);
		headerTimer = void 0;
		if (!upstream.ok) {
			if (route.inbound === route.outbound) {
				await pipeResponse(upstream, response, abort, route.profile.streamIdleTimeoutMs);
				return;
			}
			const message = upstreamErrorMessage(await readResponseText(upstream, abort, route.profile.streamIdleTimeoutMs)) ?? `Upstream responded with HTTP ${upstream.status}.`;
			writeError(response, inbound, upstream.status, new Error(message));
			return;
		}
		if (route.inbound === route.outbound && outboundBody["stream"] === true) {
			await pipeResponse(upstream, response, abort, route.profile.streamIdleTimeoutMs);
			return;
		}
		const text = await readResponseText(upstream, abort, route.profile.streamIdleTimeoutMs);
		let raw;
		try {
			raw = JSON.parse(text);
		} catch {
			throw new Error("Upstream response must be valid JSON.");
		}
		if (!isRecord(raw)) throw new Error("Upstream response must be a JSON object.");
		const canonical = route.inbound === route.outbound ? void 0 : responseToCanonical(route.outbound, raw);
		if (canonical !== void 0 && canonical.model.length === 0) canonical.model = route.model.id;
		const converted = canonical === void 0 ? raw : canonicalToResponse(route.inbound, canonical);
		if (inboundStream) await writeSyntheticStream(response, route.inbound, converted);
		else writeJson(response, upstream.status, converted);
	} catch (error) {
		if (clientGone) {
			if (!response.destroyed) response.destroy();
			return;
		}
		if (response.headersSent || response.destroyed) {
			if (!response.destroyed) response.destroy(error instanceof Error ? error : new Error(String(error)));
			return;
		}
		const timedOut = abort.signal.aborted;
		writeError(response, inbound, timedOut ? 504 : error instanceof LocalRouteRequestError ? error.status : 502, timedOut ? abort.signal.reason : error);
	} finally {
		if (headerTimer !== void 0) clearTimeout(headerTimer);
		response.off("close", onClientClose);
	}
}
/** Owns the atomic start/stop/rebind lifecycle for one plugin instance. */
var LocalRouteServer = class {
	options;
	server;
	activePort;
	transition = Promise.resolve();
	/** Model-id index for the route set currently held by {@link options}. */
	index;
	constructor(options) {
		this.options = options;
	}
	/**
	* The index for the current route set, rebuilt only when the set itself is
	* replaced. The route set is a stable object between configuration
	* revisions, so identity is what decides: an unchanged set costs a lookup.
	*/
	routeIndex() {
		const source = this.options.profiles();
		if (this.index?.source !== source) this.index = buildRouteIndex(source);
		return this.index;
	}
	/** Actual listening port; useful for diagnostics and port-zero tests. */
	get port() {
		return this.activePort;
	}
	/** Apply desired settings in order; changing ports keeps the old listener if the new bind fails. */
	configure(config) {
		const enabled = config?.enabled === true;
		const port = config?.port ?? 8317;
		const run = async () => {
			if (!enabled) {
				await this.stop(true);
				return;
			}
			if (this.server !== void 0 && this.activePort === port) return;
			const candidate = createServer((request, response) => {
				let index;
				try {
					index = this.routeIndex();
				} catch (error) {
					writeError(response, void 0, 500, error);
					return;
				}
				handleProxy(request, response, this.options, index).catch((error) => {
					if (!response.headersSent) writeError(response, void 0, 500, error);
					else response.destroy(error instanceof Error ? error : new Error(String(error)));
				});
			});
			await new Promise((resolve, reject) => {
				const onError = (error) => {
					candidate.off("listening", onListening);
					reject(error);
				};
				const onListening = () => {
					candidate.off("error", onError);
					candidate.on("error", (error) => {
						this.options.logger?.error("llm-pi-ai: local route server error", error);
					});
					resolve();
				};
				candidate.once("error", onError);
				candidate.once("listening", onListening);
				candidate.listen(port, HOST);
			});
			const address = candidate.address();
			const actualPort = typeof address === "object" && address !== null ? address.port : port;
			const previous = this.server;
			this.server = candidate;
			this.activePort = actualPort;
			if (previous !== void 0) {
				previous.closeAllConnections();
				await new Promise((resolve) => previous.close(() => {
					resolve();
				}));
			}
			this.options.logger?.info(`llm-pi-ai: local route listening at http://${HOST}:${String(actualPort)}`);
		};
		this.transition = this.transition.then(run, run).catch((error) => {
			this.options.logger?.error(`llm-pi-ai: failed to apply local route on ${HOST}:${String(port)}`, error);
			throw error;
		});
		return this.transition;
	}
	/** Stop accepting requests and close active connections. */
	async close() {
		await this.transition.catch(() => {});
		await this.stop(true);
	}
	async stop(force = false) {
		const server = this.server;
		if (server === void 0) return;
		this.server = void 0;
		this.activePort = void 0;
		if (force) server.closeAllConnections();
		await new Promise((resolve) => server.close(() => {
			resolve();
		}));
		this.options.logger?.info("llm-pi-ai: local route stopped");
	}
};
//#endregion
//#region src/native-request.ts
/** Internal header used only between DSH's header hook and this fetch wrapper. */
const NATIVE_ROUTE_HEADER = "x-dsh-models-plus-body-overrides";
function nonEmptyOverrides(profile) {
	const overrides = profile?.bodyOverrides;
	return overrides !== void 0 && Object.keys(overrides).length > 0 ? overrides : void 0;
}
function nativeCustomizationEnabled(profile) {
	return profile?.nativeCustomization !== false;
}
/**
* Prepare headers for one DSH-native inference request in place.
*
* When customization is enabled, routes with body overrides get the internal
* tag consumed by the fetch wrapper. When it is disabled, remove the profile
* headers copied by DSH's adapter and never tag the request. Called from the
* `llm-pi-ai/request-headers` waterfall listener before `next()`.
*/
function prepareNativeRequest(provider, profile, headers) {
	headers.delete(NATIVE_ROUTE_HEADER);
	if (nativeCustomizationEnabled(profile)) {
		if (nonEmptyOverrides(profile) !== void 0) headers.set(NATIVE_ROUTE_HEADER, encodeURIComponent(provider));
		return headers;
	}
	for (const [name, value] of Object.entries(profile?.headers ?? {})) if (headers.get(name) === value) headers.delete(name);
	return headers;
}
function findMarker(headers) {
	if (headers === void 0) return void 0;
	if (headers instanceof Headers) return headers.get("x-dsh-models-plus-body-overrides") ?? void 0;
	if (Array.isArray(headers)) {
		for (const pair of headers) if (pair.length === 2 && String(pair[0]).toLowerCase() === "x-dsh-models-plus-body-overrides" && typeof pair[1] === "string") return pair[1];
		return;
	}
	if (typeof headers === "object" && headers !== null) {
		for (const [name, value] of Object.entries(headers)) if (name.toLowerCase() === "x-dsh-models-plus-body-overrides" && typeof value === "string") return value;
	}
}
function mergedHeaders(input, init) {
	const headers = new Headers(input instanceof Request ? input.headers : void 0);
	if (init?.headers !== void 0) for (const [name, value] of new Headers(init.headers)) headers.set(name, value);
	return headers;
}
/**
* Install a fetch wrapper that applies body overrides only to requests tagged
* for a profile that currently has them. Returns the disposer that restores
* the previous global fetch when no later wrapper has replaced it.
*/
function installNativeBodyOverrides(profiles) {
	const originalFetch = globalThis.fetch;
	const wrapped = async (input, init) => {
		let marker = findMarker(init?.headers);
		if (marker === void 0 && input instanceof Request) marker = findMarker(input.headers);
		if (marker === void 0) return originalFetch(input, init);
		const headers = mergedHeaders(input, init);
		headers.delete(NATIVE_ROUTE_HEADER);
		let provider;
		try {
			provider = decodeURIComponent(marker);
		} catch {}
		const activeProfile = provider === void 0 ? void 0 : profiles().get(provider);
		const overrides = activeProfile !== void 0 && nativeCustomizationEnabled(activeProfile) ? nonEmptyOverrides(activeProfile) : void 0;
		const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
		let body = init?.body;
		let bodyChanged = false;
		if (method === "POST" && overrides !== void 0 && typeof body === "string") try {
			const parsed = JSON.parse(body);
			if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
				body = JSON.stringify({
					...parsed,
					...overrides
				});
				bodyChanged = true;
			}
		} catch {}
		const nextInit = init === void 0 ? {
			headers,
			...bodyChanged ? { body } : {}
		} : {
			...init,
			headers,
			...bodyChanged ? { body } : {}
		};
		return originalFetch(input, nextInit);
	};
	globalThis.fetch = wrapped;
	return () => {
		if (globalThis.fetch === wrapped) globalThis.fetch = originalFetch;
	};
}
//#endregion
//#region src/index.ts
const VOLATILE_WRITE = Symbol.for("cosmokit.volatile.write");
const LEGACY_VOLATILE_PATCH = Symbol.for("dsh-models-plus.legacy-volatile-resolve");
/**
* A linked plugin can resolve its own published schemastery copy (3.18.x),
* which lacks `.volatile()`. DSH's settings service checks `meta.volatile`, but
* its Loader also expects resolved volatile fields to be cosmokit references
* (`{ get(), [Symbol.for('cosmokit.volatile.write')](next) }`) so it can update
* the running fiber in place. Patch the local resolver to add that wrapping
* when the host's native implementation is unavailable.
*/
function installLegacyVolatileResolver() {
	const api = z;
	if (typeof api.resolve !== "function" || api.resolve[LEGACY_VOLATILE_PATCH]) return;
	if (typeof api.boolean === "function" && typeof api.boolean().volatile === "function") return;
	const originalResolve = api.resolve;
	const innerSchemas = /* @__PURE__ */ new WeakMap();
	const resolve = function(data, schema, options = {}, strict = false) {
		if (schema?.meta?.volatile) {
			let inner = innerSchemas.get(schema);
			if (inner === void 0) {
				inner = api({
					...schema,
					meta: {
						...schema.meta,
						volatile: false
					}
				});
				innerSchemas.set(schema, inner);
			}
			const [value, adapted] = originalResolve(data, inner, options, strict);
			let current = value;
			return [Object.freeze({
				get: () => current,
				[VOLATILE_WRITE]: (next) => {
					current = next;
				}
			}), adapted];
		}
		return originalResolve(data, schema, options, strict);
	};
	resolve[LEGACY_VOLATILE_PATCH] = true;
	api.resolve = resolve;
}
installLegacyVolatileResolver();
/**
* Mark one configuration value loader-volatile, so an edit applies live.
*
* The harness extends schemastery with this modifier; the published schemastery
* declares neither the member nor a shape this package can augment (see
* ./harness.ts), so the single call crossing that boundary names the method it
* needs and keeps the receiver, because the modifier may return a new schema
* rather than mutate this one. When only the old published copy is available,
* set the same metadata marker; `installLegacyVolatileResolver` supplies the
* runtime reference wrapping the Loader expects.
* @param schema - the schema to mark volatile.
* @returns the harness's schema when it supports the modifier, otherwise the input.
*/
function volatileSchema(schema) {
	const marked = schema;
	if (typeof marked.volatile === "function") return marked.volatile.call(schema);
	if (marked.meta !== void 0) marked.meta.volatile = true;
	return schema;
}
const Config = z.object({
	enabled: volatileSchema(z.boolean().default(false)),
	port: volatileSchema(z.number().step(1).min(1024).max(65535).default(DEFAULT_LOCAL_ROUTE_PORT))
});
const name = "dsh-local-route";
const inject = ["credentials"];
/** One-line rendering of an unknown throwable for a log call. */
function message(error) {
	return error instanceof Error ? error.message : String(error);
}
/**
* Extract active provider profiles configured in DSH.
*
* Inspects ctx.configEditor, ctx.loader, and ctx.settings in that order — the
* same three views a request may be served from — and reports the first source
* that answers. `undefined` therefore means "no source could be read", which
* the caller must not confuse with "the source describes no providers": the
* former is a transient read failure that must keep the last serving route
* set, the latter is a deployment that genuinely configured none.
* @param ctx - host context carrying the configuration services.
* @returns the configured providers keyed by route, or `undefined` when no
*   configuration source answered.
*/
function extractProviders(ctx) {
	try {
		const configEditor = ctx.get("configEditor");
		const configuration = typeof configEditor?.configuration === "function" ? configEditor.configuration() : void 0;
		if (Array.isArray(configuration)) {
			const piAi = configuration.find((c) => c.entry.options.id === "llm-pi-ai");
			if (piAi !== void 0) return {
				...piAi.inherited?.providers ?? {},
				...piAi.override?.providers ?? {}
			};
		}
	} catch {}
	try {
		const loader = ctx.loader;
		if (typeof loader?.entries === "function") {
			for (const entry of loader.entries()) if (entry.options?.id === "llm-pi-ai") return entry.options?.config?.providers ?? {};
		}
	} catch {}
	try {
		const settings = ctx.get("settings");
		if (typeof settings?.describe === "function") {
			const piAi = settings.describe().find((d) => d.ns === "llm-pi-ai");
			if (piAi !== void 0) return piAi.value?.providers ?? {};
		}
	} catch {}
}
function apply(ctx, config) {
	/**
	* The serving route set, rebuilt when configuration changes rather than on
	* every request: resolution materializes each route's model catalog and
	* pi-ai provider, which is work per configuration revision, not per proxy
	* call, and a request must never pay for it.
	*/
	let profiles = /* @__PURE__ */ new Map();
	const bus = ctx;
	/**
	* Re-resolve the route set, keeping the previous one when the replacement is
	* unreadable or unserviceable. Resolution happens on the configuration path
	* now, so a rejected snapshot can no longer fail every in-flight request
	* with a 502 — the last good routes keep serving until the configuration is
	* corrected.
	*/
	const refreshProfiles = () => {
		let providers;
		try {
			providers = extractProviders(ctx);
		} catch (error) {
			ctx.logger.warn("dsh-local-route: reading provider configuration failed (%s); keeping the previous route set", message(error));
			return;
		}
		if (providers === void 0) {
			ctx.logger.warn("dsh-local-route: no provider configuration source answered; keeping the previous route set");
			return;
		}
		try {
			profiles = resolveProfiles(providers);
		} catch (error) {
			ctx.logger.warn("dsh-local-route: provider configuration is not serviceable (%s); keeping the previous route set", message(error));
		}
	};
	bus.on("llm-pi-ai/request-headers", (request, headers, next) => {
		if (typeof next !== "function") return headers;
		try {
			prepareNativeRequest(request.provider, profiles.get(request.provider), headers);
		} catch (error) {
			ctx.logger.warn("dsh-local-route: native request customization skipped (%s)", message(error));
		}
		return next();
	});
	ctx.effect(() => {
		const restore = installNativeBodyOverrides(() => profiles);
		return () => {
			restore();
		};
	});
	const resolveApiKey = async (provider, profile) => {
		const ref = profile.apiKeyEnv;
		if (!ref) return void 0;
		try {
			const credentials = ctx.get("credentials");
			if (credentials?.resolve) {
				const hit = await credentials.resolve(ref);
				if (hit?.value && hit.value.length > 0) return hit.value;
			}
		} catch {}
		const fromEnv = process.env[ref];
		if (typeof fromEnv === "string" && fromEnv.length > 0) return fromEnv;
		throw new Error(`llm-pi-ai: credential "${ref}" for provider "${provider}" is not configured in Credentials or the environment`);
	};
	const server = new LocalRouteServer({
		profiles: () => profiles,
		resolveApiKey,
		logger: {
			info: (msg) => ctx.logger.info(msg),
			error: (msg, err) => {
				ctx.logger.error(msg);
				ctx.logger.error(err);
			}
		}
	});
	const sync = () => {
		const isEnabled = typeof config.enabled?.get === "function" ? config.enabled.get() : config.enabled === true;
		const currentPort = typeof config.port?.get === "function" ? config.port.get() : typeof config.port === "number" ? config.port : DEFAULT_LOCAL_ROUTE_PORT;
		refreshProfiles();
		server.configure({
			enabled: isEnabled,
			port: currentPort
		}).catch((err) => {
			ctx.logger.warn("Failed to configure local route server: %s", message(err));
		});
	};
	sync();
	bus.on("loader/volatile-update", sync);
	bus.on("settings/document-updated", () => {
		sync();
	});
	bus.on("app-boot/config-reload", () => {
		sync();
	});
	ctx.effect(() => async () => {
		await server.close();
	});
}
//#endregion
export { Config, LocalRouteServer, apply, inject, name };
