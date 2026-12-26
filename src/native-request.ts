/**
 * Apply per-provider request customization to DeepSeek Harness's own model calls.
 *
 * DSH's pi-ai adapter already applies profile headers itself and exposes the
 * `llm-pi-ai/request-headers` waterfall, but it has no payload hook. The
 * waterfall is used both to remove profile headers when native customization
 * is disabled and to tag enabled routes for body overrides. SDK-backed
 * protocols eventually send through global `fetch`, where the wrapper merges
 * the overrides into JSON requests carrying that tag. The internal tag is
 * stripped before every dispatch, even when no override applies, and requests
 * from the local Route never carry it.
 * @module dsh-models-plus/native-request
 */

import type { ResolvedPiAiProviderProfile } from './config.ts'

/** Internal header used only between DSH's header hook and this fetch wrapper. */
export const NATIVE_ROUTE_HEADER = 'x-dsh-models-plus-body-overrides'

type Fetch = typeof fetch

function nonEmptyOverrides(profile: ResolvedPiAiProviderProfile | undefined): Record<string, unknown> | undefined {
  const overrides = profile?.bodyOverrides
  return overrides !== undefined && Object.keys(overrides).length > 0 ? overrides : undefined
}

function nativeCustomizationEnabled(profile: ResolvedPiAiProviderProfile | undefined): boolean {
  return profile?.nativeCustomization !== false
}

/**
 * Prepare headers for one DSH-native inference request in place.
 *
 * When customization is enabled, routes with body overrides get the internal
 * tag consumed by the fetch wrapper. When it is disabled, remove the profile
 * headers copied by DSH's adapter and never tag the request. Called from the
 * `llm-pi-ai/request-headers` waterfall listener before `next()`.
 */
export function prepareNativeRequest(
  provider: string,
  profile: ResolvedPiAiProviderProfile | undefined,
  headers: Headers,
): Headers {
  headers.delete(NATIVE_ROUTE_HEADER)
  if (nativeCustomizationEnabled(profile)) {
    if (nonEmptyOverrides(profile) !== undefined) {
      headers.set(NATIVE_ROUTE_HEADER, encodeURIComponent(provider))
    }
    return headers
  }
  for (const [name, value] of Object.entries(profile?.headers ?? {})) {
    if (headers.get(name) === value) headers.delete(name)
  }
  return headers
}

function findMarker(headers: HeadersInit | undefined): string | undefined {
  if (headers === undefined) return undefined
  if (headers instanceof Headers) return headers.get(NATIVE_ROUTE_HEADER) ?? undefined
  if (Array.isArray(headers)) {
    for (const pair of headers) {
      if (pair.length === 2 && String(pair[0]).toLowerCase() === NATIVE_ROUTE_HEADER && typeof pair[1] === 'string') {
        return pair[1]
      }
    }
    return undefined
  }
  if (typeof headers === 'object' && headers !== null) {
    for (const [name, value] of Object.entries(headers)) {
      if (name.toLowerCase() === NATIVE_ROUTE_HEADER && typeof value === 'string') return value
    }
  }
  return undefined
}

function mergedHeaders(input: Parameters<Fetch>[0], init: Parameters<Fetch>[1]): Headers {
  const headers = new Headers(input instanceof Request ? input.headers : undefined)
  if (init?.headers !== undefined) {
    for (const [name, value] of new Headers(init.headers)) headers.set(name, value)
  }
  return headers
}

/**
 * Install a fetch wrapper that applies body overrides only to requests tagged
 * for a profile that currently has them. Returns the disposer that restores
 * the previous global fetch when no later wrapper has replaced it.
 */
export function installNativeBodyOverrides(
  profiles: () => ReadonlyMap<string, ResolvedPiAiProviderProfile>,
): () => void {
  const originalFetch = globalThis.fetch
  const wrapped: Fetch = async (input, init) => {
    let marker = findMarker(init?.headers)
    if (marker === undefined && input instanceof Request) marker = findMarker(input.headers)
    if (marker === undefined) return originalFetch(input, init)

    const headers = mergedHeaders(input, init)
    headers.delete(NATIVE_ROUTE_HEADER)
    let provider: string | undefined
    try {
      provider = decodeURIComponent(marker)
    } catch {
      // A malformed internal marker still gets stripped; no override applies.
    }
    const activeProfile = provider === undefined ? undefined : profiles().get(provider)
    const overrides = activeProfile !== undefined && nativeCustomizationEnabled(activeProfile)
      ? nonEmptyOverrides(activeProfile)
      : undefined
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    let body = init?.body
    let bodyChanged = false
    if (method === 'POST' && overrides !== undefined && typeof body === 'string') {
      try {
        const parsed: unknown = JSON.parse(body)
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          body = JSON.stringify({ ...(parsed as Record<string, unknown>), ...overrides })
          bodyChanged = true
        }
      } catch {
        // Non-JSON bodies pass through with only the internal tag removed.
      }
    }
    const nextInit: RequestInit = init === undefined
      ? { headers, ...(bodyChanged ? { body } : {}) }
      : { ...init, headers, ...(bodyChanged ? { body } : {}) }
    return originalFetch(input, nextInit)
  }
  globalThis.fetch = wrapped
  return () => {
    if (globalThis.fetch === wrapped) globalThis.fetch = originalFetch
  }
}
