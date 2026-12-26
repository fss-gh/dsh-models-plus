/**
 * Loopback Local Route proxy plugin for DeepSeek Harness.
 * Provides an HTTP proxy server on a configurable port (default 8317)
 * translating OpenAI (/v1/chat/completions, /v1/responses) and
 * Anthropic (/v1/messages) protocols to providers configured in Harness.
 *
 * @module dsh-models-plus
 */

import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { LocalRouteServer } from './local-route.ts'
import { DEFAULT_LOCAL_ROUTE_PORT, resolveProfiles } from './config.ts'
import type { PiAiProviderProfile, ResolvedPiAiProviderProfile } from './config.ts'
import type { HarnessEventBus } from './harness.ts'
import { installNativeBodyOverrides, prepareNativeRequest } from './native-request.ts'

export interface LocalRouteConfig {
  enabled: Volatile<boolean>
  port: Volatile<number>
}

const VOLATILE_WRITE = Symbol.for('cosmokit.volatile.write')
const LEGACY_VOLATILE_PATCH = Symbol.for('dsh-models-plus.legacy-volatile-resolve')

/**
 * A linked plugin can resolve its own published schemastery copy (3.18.x),
 * which lacks `.volatile()`. DSH's settings service checks `meta.volatile`, but
 * its Loader also expects resolved volatile fields to be cosmokit references
 * (`{ get(), [Symbol.for('cosmokit.volatile.write')](next) }`) so it can update
 * the running fiber in place. Patch the local resolver to add that wrapping
 * when the host's native implementation is unavailable.
 */
function installLegacyVolatileResolver(): void {
  const api = z as any
  if (typeof api.resolve !== 'function' || api.resolve[LEGACY_VOLATILE_PATCH]) return
  if (typeof api.boolean === 'function' && typeof api.boolean().volatile === 'function') return

  const originalResolve = api.resolve
  const innerSchemas = new WeakMap<object, any>()
  const resolve = function (data: unknown, schema: any, options: any = {}, strict = false) {
    if (schema?.meta?.volatile) {
      let inner = innerSchemas.get(schema)
      if (inner === undefined) {
        inner = api({ ...schema, meta: { ...schema.meta, volatile: false } })
        innerSchemas.set(schema, inner)
      }
      const [value, adapted] = originalResolve(data, inner, options, strict)
      let current = value
      const ref = Object.freeze({
        get: () => current,
        [VOLATILE_WRITE]: (next: unknown) => { current = next },
      })
      return [ref, adapted]
    }
    return originalResolve(data, schema, options, strict)
  }
  ;(resolve as any)[LEGACY_VOLATILE_PATCH] = true
  api.resolve = resolve
}

installLegacyVolatileResolver()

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
function volatileSchema<T>(schema: T): T {
  const marked = schema as T & { volatile?: () => T; meta?: { volatile?: boolean } }
  if (typeof marked.volatile === 'function') return marked.volatile.call(schema)
  if (marked.meta !== undefined) marked.meta.volatile = true
  return schema
}

export const Config = z.object({
  enabled: volatileSchema(z.boolean().default(false)),
  port: volatileSchema(z.number().step(1).min(1024).max(65535).default(DEFAULT_LOCAL_ROUTE_PORT)),
})

export const name = 'dsh-local-route'
export const inject = ['credentials']

export { LocalRouteServer } from './local-route.ts'
export type { LocalRouteProtocol, LocalRouteServerOptions } from './local-route.ts'

/** One-line rendering of an unknown throwable for a log call. */
function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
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
function extractProviders(ctx: Context): Record<string, PiAiProviderProfile> | undefined {
  // 1. configEditor holds the merged (inherited + user override) view the
  //    settings page renders, so it is the most complete single answer.
  try {
    const configEditor = ctx.get('configEditor') as any
    const configuration = typeof configEditor?.configuration === 'function' ? configEditor.configuration() : undefined
    if (Array.isArray(configuration)) {
      const piAi = configuration.find((c: any) => c.entry.options.id === 'llm-pi-ai')
      if (piAi !== undefined) {
        return { ...(piAi.inherited?.providers ?? {}), ...(piAi.override?.providers ?? {}) }
      }
    }
  } catch {}

  // 2. The loader's entry options carry the composition-time route set.
  try {
    const loader = (ctx as any).loader
    if (typeof loader?.entries === 'function') {
      for (const entry of loader.entries()) {
        if (entry.options?.id === 'llm-pi-ai') return entry.options?.config?.providers ?? {}
      }
    }
  } catch {}

  // 3. The settings service describes each namespace as a redacted document.
  try {
    const settings = ctx.get('settings') as any
    if (typeof settings?.describe === 'function') {
      const piAi = settings.describe().find((d: any) => d.ns === 'llm-pi-ai')
      if (piAi !== undefined) return piAi.value?.providers ?? {}
    }
  } catch {}

  return undefined
}

export function apply(ctx: Context, config: LocalRouteConfig): void {
  /**
   * The serving route set, rebuilt when configuration changes rather than on
   * every request: resolution materializes each route's model catalog and
   * pi-ai provider, which is work per configuration revision, not per proxy
   * call, and a request must never pay for it.
   */
  let profiles: ReadonlyMap<string, ResolvedPiAiProviderProfile> = new Map()
  // The loader, settings and boot services emit these; see ./harness.ts for why
  // the published cordis event map does not carry them.
  const bus = ctx as unknown as HarnessEventBus

  /**
   * Re-resolve the route set, keeping the previous one when the replacement is
   * unreadable or unserviceable. Resolution happens on the configuration path
   * now, so a rejected snapshot can no longer fail every in-flight request
   * with a 502 — the last good routes keep serving until the configuration is
   * corrected.
   */
  const refreshProfiles = (): void => {
    let providers: Record<string, PiAiProviderProfile> | undefined
    try {
      providers = extractProviders(ctx)
    } catch (error) {
      ctx.logger.warn('dsh-local-route: reading provider configuration failed (%s); keeping the previous route set', message(error))
      return
    }
    if (providers === undefined) {
      ctx.logger.warn('dsh-local-route: no provider configuration source answered; keeping the previous route set')
      return
    }
    try {
      profiles = resolveProfiles(providers)
    } catch (error) {
      ctx.logger.warn('dsh-local-route: provider configuration is not serviceable (%s); keeping the previous route set', message(error))
    }
  }

  // DSH's own pi-ai adapter copies profile.headers into the request headers
  // before this waterfall. Use it to remove those headers when native
  // customization is disabled, or to tag enabled routes for the fetch wrapper
  // that merges body overrides into the final JSON payload.
  bus.on('llm-pi-ai/request-headers', (request, headers, next) => {
    if (typeof next !== 'function') return headers
    try {
      prepareNativeRequest(request.provider, profiles.get(request.provider), headers)
    } catch (error) {
      // Fail open: a tag failure must not break DSH's native model call.
      ctx.logger.warn('dsh-local-route: native request customization skipped (%s)', message(error))
    }
    return next()
  })
  ctx.effect(() => {
    const restore = installNativeBodyOverrides(() => profiles)
    return () => { restore() }
  })

  const resolveApiKey = async (provider: string, profile: ResolvedPiAiProviderProfile): Promise<string | undefined> => {
    const ref = profile.apiKeyEnv
    if (!ref) return undefined
    try {
      const credentials = ctx.get('credentials') as any
      if (credentials?.resolve) {
        const hit = await credentials.resolve(ref)
        if (hit?.value && hit.value.length > 0) return hit.value
      }
    } catch {}
    const fromEnv = process.env[ref]
    if (typeof fromEnv === 'string' && fromEnv.length > 0) return fromEnv
    // A profile that names a credential but cannot produce it must fail loudly:
    // calling the upstream unauthenticated turns a configuration mistake into a
    // confusing provider error, or worse, a silent anonymous request.
    throw new Error(
      `llm-pi-ai: credential "${ref}" for provider "${provider}" is not configured in Credentials or the environment`,
    )
  }

  const server = new LocalRouteServer({
    profiles: () => profiles,
    resolveApiKey,
    logger: {
      info: msg => ctx.logger.info(msg),
      error: (msg, err) => {
        ctx.logger.error(msg)
        ctx.logger.error(err)
      },
    },
  })

  const sync = (): void => {
    const isEnabled = typeof (config.enabled as any)?.get === 'function'
      ? config.enabled.get()
      : (config.enabled as unknown as boolean) === true
    const currentPort = typeof (config.port as any)?.get === 'function'
      ? config.port.get()
      : (typeof config.port === 'number' ? config.port : DEFAULT_LOCAL_ROUTE_PORT)

    refreshProfiles()

    void server.configure({
      enabled: isEnabled,
      port: currentPort,
    }).catch(err => {
      ctx.logger.warn('Failed to configure local route server: %s', message(err))
    })
  }

  sync()

  bus.on('loader/volatile-update', sync)
  bus.on('settings/document-updated', () => { sync() })
  bus.on('app-boot/config-reload', () => { sync() })
  ctx.effect(() => async () => { await server.close() })
}
