/** Loopback HTTP proxy and protocol conversion for configured pi-ai routes. */

import { createServer } from 'node:http'
import type { IncomingHttpHeaders, IncomingMessage, Server, ServerResponse } from 'node:http'
import type { ResolvedPiAiProviderProfile } from './config.ts'
import { DEFAULT_LOCAL_ROUTE_PORT } from './config.ts'

export type LocalRouteProtocol = 'openai-completions' | 'openai-responses' | 'anthropic-messages'

const HOST = '127.0.0.1'
const MAX_BODY_BYTES = 10 * 1024 * 1024
/** {@link MAX_BODY_BYTES} spelled for the refusal a caller reads. */
const MAX_BODY_LABEL = '10 MiB'
/**
 * How long the upstream endpoint may take to *answer* before the request is
 * abandoned. It bounds the wait for response headers alone: a stream that has
 * already started is never cut off mid-answer, which is what a whole-request
 * deadline would do to a long completion.
 */
const UPSTREAM_HEADER_TIMEOUT_MS = 120_000
const SELECTOR_HEADER = 'x-dsh-provider'
const PROTOCOL_PATHS: Readonly<Record<LocalRouteProtocol, string>> = {
  'openai-completions': '/v1/chat/completions',
  'openai-responses': '/v1/responses',
  'anthropic-messages': '/v1/messages',
}
/**
 * Path appended to a provider's `baseUrl` to reach its upstream endpoint.
 * OpenAI clients resolve `chat/completions` and `responses` relative to their
 * baseURL (which may end in `/v4`, `/compatible-mode/v1`, `/api/v1`, ...), so
 * prefixing `/v1` would break every gateway whose version segment is not
 * `/v1`. Anthropic's SDK always calls `/v1/messages`, but also accept a base
 * already ending at `/v1` or at the full endpoint.
 */
const PROTOCOL_SUFFIXES: Readonly<Record<LocalRouteProtocol, string>> = {
  'openai-completions': '/chat/completions',
  'openai-responses': '/responses',
  'anthropic-messages': '/v1/messages',
}

interface LocalRouteLogger {
  info(message: string): void
  error(message: string, error: unknown): void
}

export interface LocalRouteServerOptions {
  profiles: () => ReadonlyMap<string, ResolvedPiAiProviderProfile>
  resolveApiKey: (provider: string, profile: ResolvedPiAiProviderProfile) => Promise<string | undefined>
  logger?: LocalRouteLogger
}

/** One model, as the route's own pi-ai provider reports it. */
type RouteModel = ReturnType<ResolvedPiAiProviderProfile['piProvider']['getModels']>[number]

interface SelectedRoute {
  provider: string
  profile: ResolvedPiAiProviderProfile
  model: RouteModel
  inbound: LocalRouteProtocol
  outbound: LocalRouteProtocol
  /** True when the `provider` body field chose the route and must not be forwarded. */
  dropProviderField: boolean
}

/** One route able to serve a given model id, decided once per route set. */
interface RouteCandidate {
  provider: string
  profile: ResolvedPiAiProviderProfile
  model: RouteModel
  outbound: LocalRouteProtocol
}

/**
 * A route set plus the model-id index built from it.
 *
 * Building the index costs one pass over every configured model, so it is built
 * when the route set is replaced and reused for every request against it: a
 * request then filters the handful of routes exposing the model it names,
 * instead of walking every profile and re-materializing each catalog.
 */
interface RouteIndex {
  /** The route set this index describes; identity decides when to rebuild. */
  source: ReadonlyMap<string, ResolvedPiAiProviderProfile>
  byModel: ReadonlyMap<string, readonly RouteCandidate[]>
}

/** Index one route set by the model ids its routes can serve. */
function buildRouteIndex(source: ReadonlyMap<string, ResolvedPiAiProviderProfile>): RouteIndex {
  const byModel = new Map<string, RouteCandidate[]>()
  for (const [provider, profile] of source) {
    for (const model of profile.piProvider.getModels()) {
      const outbound = model.api ?? profile.api
      // A model whose protocol this proxy cannot convert is not a local route:
      // it stays reachable through Harness, just not through this endpoint.
      if (!isLocalRouteProtocol(outbound)) continue
      const candidate: RouteCandidate = { provider, profile, model, outbound }
      const bucket = byModel.get(model.id)
      if (bucket === undefined) byModel.set(model.id, [candidate])
      else bucket.push(candidate)
    }
  }
  return { source, byModel }
}

interface CanonicalResponse {
  id: string
  model: string
  text: string
  finishReason: string | null
  toolCalls: Array<{ id: string; name: string; arguments: string }>
  inputTokens?: number
  outputTokens?: number
  cacheReadInputTokens?: number
  cacheCreationInputTokens?: number
}

/**
 * A request this route refuses before any upstream call.
 *
 * Carries the status the caller sees, so a request naming a model no route
 * serves is not reported as an upstream failure: the two demand opposite
 * responses — fix the request, or retry against a recovered upstream. Every
 * other throw on the request path reaches the caller as `502`.
 */
class LocalRouteRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'LocalRouteRequestError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function protocolOfPath(pathname: string): LocalRouteProtocol | undefined {
  return (Object.entries(PROTOCOL_PATHS) as Array<[LocalRouteProtocol, string]>)
    .find(([, path]) => path === pathname)?.[0]
}

function isLocalRouteProtocol(value: unknown): value is LocalRouteProtocol {
  return value === 'openai-completions' || value === 'openai-responses' || value === 'anthropic-messages'
}

function metadataUserId(metadata: unknown): string | undefined {
  return isRecord(metadata) && typeof metadata['user_id'] === 'string' ? metadata['user_id'] : undefined
}

/** Map an inbound protocol's `tool_choice` to the Chat Completions shape. */
function toolChoiceToChat(protocol: LocalRouteProtocol, choice: unknown): unknown {
  if (choice === undefined) return undefined
  if (protocol === 'openai-completions') return choice
  if (protocol === 'anthropic-messages') {
    if (!isRecord(choice)) return undefined
    switch (choice['type']) {
      case 'auto': return 'auto'
      case 'none': return 'none'
      case 'any': return 'required'
      case 'tool': {
        const name = choice['name']
        return typeof name === 'string' ? { type: 'function', function: { name } } : undefined
      }
      default: return undefined
    }
  }
  if (typeof choice === 'string') return choice
  if (isRecord(choice) && choice['type'] === 'function') {
    const fn = isRecord(choice['function']) ? choice['function'] : {}
    const name = typeof choice['name'] === 'string' ? choice['name'] : fn['name']
    return typeof name === 'string' ? { type: 'function', function: { name } } : undefined
  }
  return undefined
}

/** Map the intermediate Chat `tool_choice` to the target protocol's shape. */
function toolChoiceFromChat(protocol: LocalRouteProtocol, choice: unknown): unknown {
  if (choice === undefined) return undefined
  if (protocol === 'openai-completions') return choice
  if (typeof choice === 'string') {
    if (choice !== 'auto' && choice !== 'none' && choice !== 'required') return undefined
    if (protocol === 'anthropic-messages') return choice === 'required' ? { type: 'any' } : { type: choice }
    return choice
  }
  if (!isRecord(choice) || choice['type'] !== 'function') return undefined
  const fn = isRecord(choice['function']) ? choice['function'] : {}
  const name = typeof fn['name'] === 'string' ? fn['name'] : typeof choice['name'] === 'string' ? choice['name'] : undefined
  if (name === undefined) return undefined
  return protocol === 'anthropic-messages' ? { type: 'tool', name } : { type: 'function', name }
}

function scalarText(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return fallback
}

function jsonText(value: unknown, fallback = '{}'): string {
  if (typeof value === 'string') return value
  if (value === undefined) return fallback
  const encoded = JSON.stringify(value)
  return typeof encoded === 'string' ? encoded : fallback
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === undefined || value === null) return ''
  const parts: unknown[] = Array.isArray(value) ? value : [value]
  return parts.flatMap((part) => {
    if (!isRecord(part)) return []
    const text = part['text'] ?? part['input_text'] ?? part['output_text']
    return typeof text === 'string' ? [text] : []
  }).join('')
}

function openAIContent(value: unknown): unknown {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return value
  const parts: unknown[] = value
  const converted = parts.flatMap((part) => {
    if (!isRecord(part)) return [part]
    if (part['type'] === 'text' && typeof part['text'] === 'string') {
      return [{ type: 'text', text: part['text'] }]
    }
    if (part['type'] === 'image' && isRecord(part['source'])) {
      const source = part['source']
      const url = source['type'] === 'base64' && typeof source['data'] === 'string'
        ? `data:${scalarText(source['media_type'], 'application/octet-stream')};base64,${source['data']}`
        : typeof source['url'] === 'string' ? source['url'] : undefined
      return url === undefined ? [] : [{ type: 'image_url', image_url: { url } }]
    }
    if (part['type'] === 'input_text' || part['type'] === 'output_text') {
      return [{ type: 'text', text: scalarText(part['text']) }]
    }
    if (part['type'] === 'input_image') {
      const url = isRecord(part['image_url']) ? part['image_url']['url'] : part['image_url']
      return typeof url === 'string' ? [{ type: 'image_url', image_url: { url } }] : []
    }
    if (part['type'] === 'refusal' && typeof part['refusal'] === 'string') {
      return [{ type: 'text', text: part['refusal'] }]
    }
    // Anthropic thinking state cannot be expressed as Chat content parts.
    if (part['type'] === 'thinking' || part['type'] === 'redacted_thinking') return []
    return [part]
  })
  // Text-only assistant content is sent as a plain string: it is equivalent
  // under the spec and is the shape every OpenAI-compatible provider accepts.
  return converted.every(part => isRecord(part) && part['type'] === 'text' && typeof part['text'] === 'string')
    ? converted.map(part => (part as Record<string, unknown>)['text'] as string).join('')
    : converted
}

function anthropicContent(value: unknown): unknown[] {
  if (value === undefined || value === null) return []
  if (typeof value === 'string') return value.length === 0 ? [] : [{ type: 'text', text: value }]
  if (!Array.isArray(value)) {
    const text = scalarText(value)
    return text.length === 0 ? [] : [{ type: 'text', text }]
  }
  const parts: unknown[] = value
  return parts.flatMap((part) => {
    if (typeof part === 'string') return part.length === 0 ? [] : [{ type: 'text', text: part }]
    if (!isRecord(part)) {
      const text = scalarText(part)
      return text.length === 0 ? [] : [{ type: 'text', text }]
    }
    if (part['type'] === 'text' || part['type'] === 'tool_use' || part['type'] === 'tool_result') return [part]
    if (part['type'] === 'image_url' && isRecord(part['image_url'])) {
      const url = part['image_url']['url']
      if (typeof url !== 'string') return []
      if (url.startsWith('data:')) {
        const match = /^data:([^;,]+);base64,(.*)$/.exec(url)
        if (match !== null) return [{ type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } }]
      }
      return [{ type: 'image', source: { type: 'url', url } }]
    }
    if (part['type'] === 'input_image') {
      return anthropicContent([{ type: 'image_url', image_url: { url: isRecord(part['image_url']) ? part['image_url']['url'] : part['image_url'] } }])
    }
    if (part['type'] === 'thinking' || part['type'] === 'redacted_thinking') return []
    const text = textOf([part])
    return text.length === 0 ? [] : [{ type: 'text', text }]
  })
}

function responsesContent(value: unknown, role: 'assistant' | 'user' = 'user'): unknown[] {
  const textType = role === 'assistant' ? 'output_text' : 'input_text'
  if (value === undefined || value === null) return []
  if (typeof value === 'string') return value.length === 0 ? [] : [{ type: textType, text: value }]
  if (!Array.isArray(value)) {
    const text = scalarText(value)
    return text.length === 0 ? [] : [{ type: textType, text }]
  }
  const parts: unknown[] = value
  return parts.flatMap((part) => {
    if (typeof part === 'string') return part.length === 0 ? [] : [{ type: textType, text: part }]
    if (!isRecord(part)) return []
    if (part['type'] === 'text') {
      return typeof part['text'] === 'string' && part['text'].length > 0 ? [{ type: textType, text: part['text'] }] : []
    }
    if (part['type'] === 'input_text' || part['type'] === 'output_text') {
      return typeof part['text'] === 'string' && part['text'].length > 0 ? [{ type: textType, text: part['text'] }] : []
    }
    if (part['type'] === 'refusal') {
      return typeof part['refusal'] === 'string' && part['refusal'].length > 0 ? [{ type: textType, text: part['refusal'] }] : []
    }
    if (part['type'] === 'image_url' && isRecord(part['image_url'])) {
      const url = part['image_url']['url']
      return typeof url === 'string' ? [{ type: 'input_image', image_url: url }] : []
    }
    if (part['type'] === 'input_image') return [part]
    return []
  })
}

/** Convert one supported request into OpenAI Chat Completions as an intermediate form. */
export function requestToChat(protocol: LocalRouteProtocol, body: Record<string, unknown>): Record<string, unknown> {
  if (protocol === 'openai-completions') return { ...body }
  if (protocol === 'anthropic-messages') {
    const messages: Record<string, unknown>[] = []
    const system = textOf(body['system'])
    if (system.length > 0) messages.push({ role: 'system', content: system })
    for (const item of Array.isArray(body['messages']) ? body['messages'] : []) {
      if (!isRecord(item)) continue
      const blocks = Array.isArray(item['content']) ? item['content'] : [item['content']]
      for (const block of blocks) {
        if (!isRecord(block) || block['type'] !== 'tool_result') continue
        const result = block['content']
        messages.push({
          role: 'tool',
          tool_call_id: block['tool_use_id'],
          content: typeof result === 'string' ? result : textOf(result),
        })
      }
      // Thinking blocks are Anthropic-only reasoning state; Chat/Responses
      // upstreams reject them as content parts, so they never cross protocols.
      const normal = blocks.filter(block => !(isRecord(block) && (
        block['type'] === 'tool_result' || block['type'] === 'thinking' || block['type'] === 'redacted_thinking'
      )))
      if (normal.length === 0) continue
      const toolCalls = normal.flatMap((block) => {
        if (!isRecord(block) || block['type'] !== 'tool_use') return []
        return [{
          id: block['id'],
          type: 'function',
          function: { name: block['name'], arguments: JSON.stringify(block['input'] ?? {}) },
        }]
      })
      const contentBlocks = normal.filter(block => !(isRecord(block) && block['type'] === 'tool_use'))
      const content = openAIContent(contentBlocks)
      const hasContent = typeof content === 'string'
        ? content.length > 0
        : Array.isArray(content) ? content.length > 0 : content !== undefined
      if (!hasContent && toolCalls.length === 0) continue
      messages.push({
        role: item['role'],
        ...hasContent ? { content } : { content: null },
        ...toolCalls.length === 0 ? {} : { tool_calls: toolCalls },
      })
    }
    const tools = Array.isArray(body['tools'])
      ? body['tools'].filter(isRecord).map(tool => ({
        type: 'function',
        function: {
          name: tool['name'],
          description: tool['description'],
          parameters: tool['input_schema'] ?? { type: 'object', properties: {} },
        },
      })).filter(tool => typeof tool.function.name === 'string' && tool.function.name.length > 0)
      : []
    const toolChoice = toolChoiceToChat('anthropic-messages', body['tool_choice'])
    const user = typeof body['user'] === 'string' && body['user'].length > 0
      ? body['user']
      : metadataUserId(body['metadata'])
    const stop = body['stop_sequences']
    return {
      model: body['model'],
      messages,
      ...body['max_tokens'] === undefined ? {} : { max_tokens: body['max_tokens'] },
      ...body['temperature'] === undefined ? {} : { temperature: body['temperature'] },
      ...body['top_p'] === undefined ? {} : { top_p: body['top_p'] },
      ...stop === undefined ? {} : { stop: Array.isArray(stop) ? stop : [stop] },
      ...body['stream'] === undefined ? {} : { stream: body['stream'] },
      ...tools.length === 0 ? {} : { tools },
      ...toolChoice === undefined || tools.length === 0 ? {} : { tool_choice: toolChoice },
      ...user === undefined ? {} : { user },
    }
  }

  const messages: Record<string, unknown>[] = []
  const instructions = textOf(body['instructions'])
  if (instructions.length > 0) messages.push({ role: 'system', content: instructions })
  const input = body['input']
  if (typeof input === 'string' && input.length > 0) messages.push({ role: 'user', content: input })
  for (const item of Array.isArray(input) ? input : []) {
    if (!isRecord(item)) continue
    if (item['type'] === 'function_call_output') {
      const output = item['output']
      messages.push({
        role: 'tool',
        tool_call_id: item['call_id'],
        content: typeof output === 'string' ? output : openAIContent(output),
      })
    } else if (item['type'] === 'function_call') {
      const call = {
        id: item['call_id'],
        type: 'function',
        function: { name: item['name'], arguments: jsonText(item['arguments'], '{}') },
      }
      const last = messages[messages.length - 1]
      if (last !== undefined && last['role'] === 'assistant' && Array.isArray(last['tool_calls'])) {
        last['tool_calls'].push(call)
      } else {
        messages.push({ role: 'assistant', content: null, tool_calls: [call] })
      }
    } else if (item['type'] === 'reasoning' || item['type'] === 'item_reference') {
      continue
    } else if (item['content'] !== undefined || item['role'] !== undefined) {
      const role = typeof item['role'] === 'string' ? item['role'] : 'user'
      const content = openAIContent(item['content'])
      if (content === undefined) continue
      const last = messages[messages.length - 1]
      if (role === 'assistant' && last !== undefined && last['role'] === 'assistant'
        && typeof last['content'] === 'string' && typeof content === 'string') {
        last['content'] = last['content'].length === 0 ? content : `${last['content']}\n${content}`
      } else {
        messages.push({ role, content })
      }
    }
  }
  const tools = Array.isArray(body['tools'])
    ? body['tools'].filter(isRecord).map(tool => tool['type'] === 'function'
      ? { type: 'function', function: { name: tool['name'], description: tool['description'], parameters: tool['parameters'] } }
      : tool)
    : []
  const toolChoice = toolChoiceToChat('openai-responses', body['tool_choice'])
  const user = typeof body['user'] === 'string' && body['user'].length > 0 ? body['user'] : metadataUserId(body['metadata'])
  return {
    model: body['model'],
    messages,
    ...body['max_output_tokens'] === undefined ? {} : { max_tokens: body['max_output_tokens'] },
    ...body['temperature'] === undefined ? {} : { temperature: body['temperature'] },
    ...body['top_p'] === undefined ? {} : { top_p: body['top_p'] },
    ...body['stream'] === undefined ? {} : { stream: body['stream'] },
    ...tools.length === 0 ? {} : { tools },
    ...toolChoice === undefined ? {} : { tool_choice: toolChoice },
    ...user === undefined ? {} : { user },
  }
}

/** Convert the intermediate Chat request to the selected upstream protocol. */
export function requestFromChat(
  protocol: LocalRouteProtocol,
  chat: Record<string, unknown>,
  defaultMaxTokens: number,
): Record<string, unknown> {
  if (protocol === 'openai-completions') return { ...chat }
  const sourceMessages = Array.isArray(chat['messages']) ? chat['messages'].filter(isRecord) : []
  const isSystemRole = (role: unknown): boolean => role === 'system' || role === 'developer'
  const system = sourceMessages.filter(message => isSystemRole(message['role']))
    .map(message => textOf(message['content'])).filter(text => text.length > 0).join('\n\n')
  const messages = sourceMessages.filter(message => !isSystemRole(message['role']))

  if (protocol === 'anthropic-messages') {
    const converted: Record<string, unknown>[] = []
    let pendingToolResults: Record<string, unknown>[] = []
    const flushToolResults = (): void => {
      if (pendingToolResults.length === 0) return
      // Every result for one assistant tool_use turn belongs in a single user
      // message; splitting them can be refused by Anthropic-compatible APIs.
      converted.push({ role: 'user', content: pendingToolResults })
      pendingToolResults = []
    }
    for (const message of messages) {
      if (message['role'] === 'tool') {
        const raw = message['content']
        pendingToolResults.push({
          type: 'tool_result',
          tool_use_id: message['tool_call_id'],
          content: typeof raw === 'string' ? raw : anthropicContent(raw),
        })
        continue
      }
      flushToolResults()
      const content = anthropicContent(message['content'])
      const toolCalls = Array.isArray(message['tool_calls']) ? message['tool_calls'].filter(isRecord) : []
      for (const call of toolCalls) {
        const fn = isRecord(call['function']) ? call['function'] : {}
        let input: unknown = {}
        try { input = JSON.parse(jsonText(fn['arguments'])) as unknown } catch { input = { raw: fn['arguments'] } }
        content.push({ type: 'tool_use', id: call['id'], name: fn['name'], input })
      }
      if (content.length === 0) continue
      converted.push({ role: message['role'] === 'assistant' ? 'assistant' : 'user', content })
    }
    flushToolResults()
    const tools = Array.isArray(chat['tools'])
      ? chat['tools'].filter(isRecord).flatMap((tool) => {
        if (tool['type'] !== undefined && tool['type'] !== 'function') return []
        const fn = isRecord(tool['function']) ? tool['function'] : {}
        if (typeof fn['name'] !== 'string' || fn['name'].length === 0) return []
        return [{
          name: fn['name'],
          description: fn['description'],
          input_schema: fn['parameters'] ?? { type: 'object', properties: {} },
        }]
      })
      : []
    const toolChoice = toolChoiceFromChat('anthropic-messages', chat['tool_choice'])
    const stop = chat['stop'] === undefined ? undefined : Array.isArray(chat['stop']) ? chat['stop'] : [chat['stop']]
    const userId = typeof chat['user'] === 'string' && chat['user'].length > 0 ? chat['user'] : metadataUserId(chat['metadata'])
    return {
      model: chat['model'],
      messages: converted,
      max_tokens: chat['max_completion_tokens'] ?? chat['max_tokens'] ?? defaultMaxTokens,
      ...system.length === 0 ? {} : { system },
      ...chat['temperature'] === undefined ? {} : { temperature: chat['temperature'] },
      ...chat['top_p'] === undefined ? {} : { top_p: chat['top_p'] },
      ...stop === undefined ? {} : { stop_sequences: stop },
      ...chat['stream'] === undefined ? {} : { stream: chat['stream'] },
      ...tools.length === 0 ? {} : { tools },
      ...toolChoice === undefined || tools.length === 0 ? {} : { tool_choice: toolChoice },
      ...userId === undefined ? {} : { metadata: { user_id: userId } },
    }
  }

  const input: Record<string, unknown>[] = []
  for (const message of messages) {
    if (message['role'] === 'tool') {
      const raw = message['content']
      const output = typeof raw === 'string' ? raw : responsesContent(raw, 'user')
      input.push({
        type: 'function_call_output',
        call_id: message['tool_call_id'],
        output: Array.isArray(output) && output.length === 0 ? '' : output,
      })
      continue
    }
    const role = message['role'] === 'assistant' ? 'assistant' : 'user'
    const content = responsesContent(message['content'], role)
    if (content.length > 0) input.push({ role, content })
    const toolCalls = Array.isArray(message['tool_calls']) ? message['tool_calls'].filter(isRecord) : []
    for (const call of toolCalls) {
      const fn = isRecord(call['function']) ? call['function'] : {}
      input.push({
        type: 'function_call',
        call_id: call['id'],
        name: fn['name'],
        arguments: jsonText(fn['arguments'], '{}'),
      })
    }
  }
  const tools = Array.isArray(chat['tools'])
    ? chat['tools'].filter(isRecord).flatMap((tool) => {
      if (tool['type'] !== undefined && tool['type'] !== 'function') return []
      const fn = isRecord(tool['function']) ? tool['function'] : {}
      if (typeof fn['name'] !== 'string' || fn['name'].length === 0) return []
      return [{
        type: 'function',
        name: fn['name'],
        description: fn['description'],
        parameters: fn['parameters'] ?? { type: 'object', properties: {} },
      }]
    })
    : []
  const toolChoice = toolChoiceFromChat('openai-responses', chat['tool_choice'])
  const metadata: Record<string, string> = {}
  if (isRecord(chat['metadata'])) {
    for (const [key, value] of Object.entries(chat['metadata'])) {
      if (typeof value === 'string') metadata[key] = value
    }
  }
  if (metadata['user_id'] === undefined && typeof chat['user'] === 'string' && chat['user'].length > 0) {
    metadata['user_id'] = chat['user']
  }
  return {
    model: chat['model'],
    input,
    ...system.length === 0 ? {} : { instructions: system },
    ...chat['max_completion_tokens'] === undefined && chat['max_tokens'] === undefined
      ? {}
      : { max_output_tokens: chat['max_completion_tokens'] ?? chat['max_tokens'] },
    ...chat['temperature'] === undefined ? {} : { temperature: chat['temperature'] },
    ...chat['top_p'] === undefined ? {} : { top_p: chat['top_p'] },
    ...chat['stream'] === undefined ? {} : { stream: chat['stream'] },
    ...tools.length === 0 ? {} : { tools },
    ...toolChoice === undefined || tools.length === 0 ? {} : { tool_choice: toolChoice },
    ...Object.keys(metadata).length === 0 ? {} : { metadata },
  }
}

function usageNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function responseToCanonical(protocol: LocalRouteProtocol, body: Record<string, unknown>): CanonicalResponse {
  if (protocol === 'openai-completions') {
    const choices = Array.isArray(body['choices']) ? body['choices'].filter(isRecord) : []
    const choice = choices[0] ?? {}
    const message = isRecord(choice['message']) ? choice['message'] : {}
    const usage = isRecord(body['usage']) ? body['usage'] : {}
    const inputTokens = usageNumber(usage['prompt_tokens'])
    const outputTokens = usageNumber(usage['completion_tokens'])
    const cachedTokens = isRecord(usage['prompt_tokens_details'])
      ? usageNumber(usage['prompt_tokens_details']['cached_tokens'])
      : undefined
    return {
      id: scalarText(body['id'], `chatcmpl-${Date.now()}`),
      model: scalarText(body['model']),
      text: textOf(message['content']),
      finishReason: typeof choice['finish_reason'] === 'string' ? choice['finish_reason'] : null,
      toolCalls: (Array.isArray(message['tool_calls']) ? message['tool_calls'].filter(isRecord) : []).map((call) => {
        const fn = isRecord(call['function']) ? call['function'] : {}
        return { id: scalarText(call['id']), name: scalarText(fn['name']), arguments: jsonText(fn['arguments']) }
      }),
      ...inputTokens === undefined ? {} : { inputTokens },
      ...outputTokens === undefined ? {} : { outputTokens },
      ...cachedTokens === undefined ? {} : { cacheReadInputTokens: cachedTokens },
    }
  }
  if (protocol === 'anthropic-messages') {
    const content = Array.isArray(body['content']) ? body['content'].filter(isRecord) : []
    const usage = isRecord(body['usage']) ? body['usage'] : {}
    const rawInput = usageNumber(usage['input_tokens'])
    const cacheRead = usageNumber(usage['cache_read_input_tokens'])
    const cacheWrite = usageNumber(usage['cache_creation_input_tokens'])
    // Anthropic reports non-cached input separately from cache reads/writes;
    // OpenAI counts all of them in prompt_tokens/input_tokens.
    const inputTokens = rawInput === undefined && cacheRead === undefined && cacheWrite === undefined
      ? undefined
      : (rawInput ?? 0) + (cacheRead ?? 0) + (cacheWrite ?? 0)
    const outputTokens = usageNumber(usage['output_tokens'])
    return {
      id: scalarText(body['id'], `msg_${Date.now()}`),
      model: scalarText(body['model']),
      text: textOf(content),
      finishReason: body['stop_reason'] === 'max_tokens'
        ? 'length'
        : body['stop_reason'] === 'tool_use'
          ? 'tool_calls'
          : typeof body['stop_reason'] === 'string' ? 'stop' : null,
      toolCalls: content.filter(block => block['type'] === 'tool_use').map(block => ({
        id: scalarText(block['id']),
        name: scalarText(block['name']),
        arguments: jsonText(block['input']),
      })),
      ...inputTokens === undefined ? {} : { inputTokens },
      ...outputTokens === undefined ? {} : { outputTokens },
      ...cacheRead === undefined ? {} : { cacheReadInputTokens: cacheRead },
      ...cacheWrite === undefined ? {} : { cacheCreationInputTokens: cacheWrite },
    }
  }
  const output = Array.isArray(body['output']) ? body['output'].filter(isRecord) : []
  const usage = isRecord(body['usage']) ? body['usage'] : {}
  const inputTokens = usageNumber(usage['input_tokens'])
  const outputTokens = usageNumber(usage['output_tokens'])
  const cachedTokens = isRecord(usage['input_tokens_details'])
    ? usageNumber(usage['input_tokens_details']['cached_tokens'])
    : undefined
  const bodyText = body['output_text']
  const text = typeof bodyText === 'string' && bodyText.length > 0
    ? bodyText
    : textOf(output.flatMap((item): unknown[] => {
      const content = item['content']
      return Array.isArray(content) ? content : []
    }))
  const incompleteReason = isRecord(body['incomplete_details']) ? body['incomplete_details']['reason'] : undefined
  return {
    id: scalarText(body['id'], `resp_${Date.now()}`),
    model: scalarText(body['model']),
    text,
    finishReason: body['status'] === 'completed'
      ? 'stop'
      : body['status'] === 'incomplete'
        ? incompleteReason === 'max_output_tokens' ? 'length' : 'stop'
        : null,
    toolCalls: output.filter(item => item['type'] === 'function_call').map(item => ({
      id: scalarText(item['call_id'] ?? item['id']),
      name: scalarText(item['name']),
      arguments: jsonText(item['arguments']),
    })),
    ...inputTokens === undefined ? {} : { inputTokens },
    ...outputTokens === undefined ? {} : { outputTokens },
    ...cachedTokens === undefined ? {} : { cacheReadInputTokens: cachedTokens },
  }
}

function canonicalToResponse(protocol: LocalRouteProtocol, value: CanonicalResponse): Record<string, unknown> {
  if (protocol === 'openai-completions') {
    const toolCalls = value.toolCalls.map(call => ({
      id: call.id,
      type: 'function',
      function: { name: call.name, arguments: call.arguments },
    }))
    return {
      id: value.id,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: value.model,
      choices: [{
        index: 0,
        message: { role: 'assistant', content: value.text, ...toolCalls.length === 0 ? {} : { tool_calls: toolCalls } },
        finish_reason: toolCalls.length > 0 ? 'tool_calls' : value.finishReason ?? 'stop',
      }],
      usage: {
        prompt_tokens: value.inputTokens ?? 0,
        completion_tokens: value.outputTokens ?? 0,
        total_tokens: (value.inputTokens ?? 0) + (value.outputTokens ?? 0),
        ...value.cacheReadInputTokens === undefined
          ? {}
          : { prompt_tokens_details: { cached_tokens: value.cacheReadInputTokens } },
      },
    }
  }
  if (protocol === 'anthropic-messages') {
    const content: Record<string, unknown>[] = value.text.length === 0 ? [] : [{ type: 'text', text: value.text }]
    for (const call of value.toolCalls) {
      let input: unknown = {}
      try { input = JSON.parse(call.arguments) as unknown } catch { input = { raw: call.arguments } }
      content.push({ type: 'tool_use', id: call.id, name: call.name, input })
    }
    const cacheRead = value.cacheReadInputTokens ?? 0
    const cacheWrite = value.cacheCreationInputTokens ?? 0
    return {
      id: value.id,
      type: 'message',
      role: 'assistant',
      model: value.model,
      content,
      stop_reason: value.toolCalls.length > 0 ? 'tool_use' : value.finishReason === 'length' ? 'max_tokens' : 'end_turn',
      stop_sequence: null,
      usage: {
        input_tokens: Math.max(0, (value.inputTokens ?? 0) - cacheRead - cacheWrite),
        output_tokens: value.outputTokens ?? 0,
        ...cacheRead > 0 ? { cache_read_input_tokens: cacheRead } : {},
        ...cacheWrite > 0 ? { cache_creation_input_tokens: cacheWrite } : {},
      },
    }
  }
  const messageId = `msg_${value.id}`
  const output: Record<string, unknown>[] = value.text.length === 0 ? [] : [{
    id: messageId,
    type: 'message',
    status: 'completed',
    role: 'assistant',
    content: [{ type: 'output_text', text: value.text, annotations: [] }],
  }]
  output.push(...value.toolCalls.map(call => ({
    id: `fc_${call.id}`,
    type: 'function_call',
    status: 'completed',
    call_id: call.id,
    name: call.name,
    arguments: call.arguments,
  })))
  return {
    id: value.id,
    object: 'response',
    created_at: Math.floor(Date.now() / 1000),
    status: 'completed',
    model: value.model,
    output,
    output_text: value.text,
    usage: {
      input_tokens: value.inputTokens ?? 0,
      output_tokens: value.outputTokens ?? 0,
      total_tokens: (value.inputTokens ?? 0) + (value.outputTokens ?? 0),
      ...value.cacheReadInputTokens === undefined
        ? {}
        : { input_tokens_details: { cached_tokens: value.cacheReadInputTokens } },
    },
  }
}

function endpoint(baseURL: string, protocol: LocalRouteProtocol): string {
  const base = new URL(baseURL)
  const normalized = base.pathname.replace(/\/+$/, '')
  const suffix = PROTOCOL_SUFFIXES[protocol]
  if (normalized.endsWith(suffix)) return base.toString()
  let addition = suffix
  if (protocol === 'anthropic-messages') {
    // Accept a base that already points at the endpoint or at /v1.
    if (normalized.endsWith('/messages')) return base.toString()
    if (normalized.endsWith('/v1')) addition = '/messages'
  }
  base.pathname = `${normalized}${addition}`.replace(/\/+/g, '/')
  return base.toString()
}

function selectRoute(
  index: RouteIndex,
  inbound: LocalRouteProtocol,
  body: Record<string, unknown>,
  headers: IncomingHttpHeaders,
): SelectedRoute {
  const headerSelector = headers[SELECTOR_HEADER]
  const selectorHeader = typeof headerSelector === 'string'
    ? headerSelector
    : Array.isArray(headerSelector) ? headerSelector.find(value => typeof value === 'string' && value.length > 0) : undefined
  const bodyProvider = typeof body['provider'] === 'string' && body['provider'].length > 0 ? body['provider'] : undefined
  const selector = selectorHeader !== undefined && selectorHeader.length > 0 ? selectorHeader : bodyProvider
  // Only a string `provider` used as the route selector is proxy metadata.
  // Other values (notably OpenRouter's routing-preference object) are payload
  // and must survive same-protocol forwarding untouched.
  const dropProviderField = selectorHeader === undefined && bodyProvider !== undefined
  const modelId = typeof body['model'] === 'string' ? body['model'] : undefined
  if (modelId === undefined || modelId.length === 0) {
    throw new LocalRouteRequestError('Request body must contain a non-empty model.', 400)
  }

  // A route that pinned its caller-facing protocol only answers that protocol;
  // one that pinned none accepts every protocol the proxy can convert.
  const candidates = (index.byModel.get(modelId) ?? []).filter(candidate =>
    candidate.profile.inboundApi === undefined
    || candidate.profile.inboundApi.length === 0
    || candidate.profile.inboundApi === inbound)
  if (selector !== undefined) {
    const selected = candidates.find(candidate => candidate.provider === selector)
    if (selected === undefined) {
      throw new LocalRouteRequestError(`Provider "${selector}" does not expose model "${modelId}" through ${inbound}.`, 404)
    }
    return { ...selected, inbound, dropProviderField }
  }
  if (candidates.length === 0) {
    throw new LocalRouteRequestError(`No local route exposes model "${modelId}" through ${inbound}.`, 404)
  }
  if (candidates.length > 1) {
    throw new LocalRouteRequestError(
      `Model "${modelId}" is ambiguous; send the ${SELECTOR_HEADER} header with one of: ${candidates.map(c => c.provider).join(', ')}.`,
      400,
    )
  }
  return { ...(candidates[0] as RouteCandidate), inbound, dropProviderField }
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    size += buffer.byteLength
    if (size > MAX_BODY_BYTES) {
      throw new LocalRouteRequestError(`Request body exceeds the ${MAX_BODY_LABEL} local-route limit.`, 413)
    }
    chunks.push(buffer)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new LocalRouteRequestError('Request body must be valid JSON.', 400)
  }
  if (!isRecord(parsed)) throw new LocalRouteRequestError('Request body must be a JSON object.', 400)
  return parsed
}

const OMITTED_REQUEST_HEADERS = new Set([
  'connection', 'content-length', 'content-encoding', 'host', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'expect', 'accept-encoding', 'cookie',
  // Caller credentials belong to the external client, never the configured
  // upstream route: forwarding them leaks keys across channels.
  'authorization', 'x-api-key', 'api-key', 'x-goog-api-key', SELECTOR_HEADER,
])

const OMITTED_RESPONSE_HEADERS = new Set([
  'content-length', 'content-encoding', 'connection', 'keep-alive', 'transfer-encoding', 'upgrade',
  'proxy-authenticate', 'proxy-authorization', 'te', 'trailer',
])

function upstreamHeaders(
  request: IncomingMessage,
  route: SelectedRoute,
  apiKey: string | undefined,
): Headers {
  const headers = new Headers()
  for (const [name, raw] of Object.entries(request.headers)) {
    if (OMITTED_REQUEST_HEADERS.has(name.toLowerCase()) || raw === undefined) continue
    headers.set(name, Array.isArray(raw) ? raw.join(', ') : raw)
  }
  headers.set('content-type', 'application/json')
  for (const [name, value] of Object.entries(route.model.headers ?? {})) headers.set(name, value)
  if (apiKey !== undefined) {
    if (route.outbound === 'anthropic-messages') headers.set('x-api-key', apiKey)
    else headers.set('authorization', `Bearer ${apiKey}`)
  }
  if (route.outbound === 'anthropic-messages' && !headers.has('anthropic-version')) {
    headers.set('anthropic-version', '2023-06-01')
  }
  for (const [name, value] of Object.entries(route.profile.headers ?? {})) headers.set(name, value)
  return headers
}

function writeJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

function errorTypeForStatus(status: number, anthropic: boolean): string {
  if (status === 401) return 'authentication_error'
  if (status === 403) return 'permission_error'
  if (status === 429) return 'rate_limit_error'
  if (anthropic) {
    if (status === 404) return 'not_found_error'
    if (status === 413) return 'request_too_large'
    if (status === 529) return 'overloaded_error'
    if (status >= 500) return 'api_error'
    return 'invalid_request_error'
  }
  if (status === 404) return 'not_found_error'
  if (status >= 500) return 'server_error'
  return 'invalid_request_error'
}

function writeError(response: ServerResponse, protocol: LocalRouteProtocol | undefined, status: number, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  const type = errorTypeForStatus(status, protocol === 'anthropic-messages')
  if (protocol === 'anthropic-messages') {
    writeJson(response, status, { type: 'error', error: { type, message } })
  } else {
    writeJson(response, status, { error: { type, message } })
  }
}

/**
 * Write one chunk, honoring the socket's backpressure. Resolves once the chunk
 * was accepted or the buffer drained, and rejects when the caller disappeared
 * or the response failed — without this, a slow client lets an upstream stream
 * accumulate in this process's memory without bound.
 */
function writeChunk(response: ServerResponse, chunk: Uint8Array): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (response.write(chunk)) {
      resolve()
      return
    }
    const settle = (error?: Error): void => {
      response.off('drain', onDrain)
      response.off('error', onError)
      response.off('close', onClose)
      if (error === undefined) resolve()
      else reject(error)
    }
    const onDrain = (): void => { settle() }
    const onError = (error: Error): void => { settle(error) }
    const onClose = (): void => { settle(new Error('client disconnected before the response drained')) }
    response.once('drain', onDrain)
    response.once('error', onError)
    response.once('close', onClose)
  })
}

async function pipeResponse(
  upstream: Response,
  response: ServerResponse,
  abort: AbortController,
  idleTimeoutMs: number,
): Promise<void> {
  const headers: Record<string, string> = {}
  for (const [name, value] of upstream.headers) {
    const lower = name.toLowerCase()
    // `fetch` has already decoded the body, so a length or encoding the
    // upstream declared no longer describes the bytes written here.
    if (!OMITTED_RESPONSE_HEADERS.has(lower)) headers[name] = value
  }
  response.writeHead(upstream.status, headers)
  if (upstream.body === null) {
    response.end()
    return
  }
  const reader = upstream.body.getReader()
  let timer: ReturnType<typeof setTimeout> | undefined
  const arm = (): void => {
    if (timer !== undefined) clearTimeout(timer)
    if (!(idleTimeoutMs > 0)) return
    timer = setTimeout(() => {
      abort.abort(new Error(`local route: the upstream endpoint sent no data for ${idleTimeoutMs / 1000} s`))
    }, idleTimeoutMs)
    timer.unref?.()
  }
  try {
    for (;;) {
      arm()
      const result = await reader.read()
      if (result.done) break
      if (timer !== undefined) clearTimeout(timer)
      await writeChunk(response, result.value)
    }
    response.end()
  } catch (error) {
    // A broken upstream or a vanished caller must not read as a complete
    // answer: destroying the response makes the client see the connection
    // fail, where a plain `end()` would hand it a truncated body it takes
    // for the whole answer.
    await reader.cancel().catch(() => {})
    if (!response.destroyed) response.destroy(error instanceof Error ? error : new Error(String(error)))
    throw error
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    reader.releaseLock()
  }
}

async function readResponseText(upstream: Response, abort: AbortController, idleTimeoutMs: number): Promise<string> {
  if (upstream.body === null) return ''
  const reader = upstream.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  const arm = (): void => {
    if (timer !== undefined) clearTimeout(timer)
    if (!(idleTimeoutMs > 0)) return
    timer = setTimeout(() => {
      abort.abort(new Error(`local route: the upstream endpoint sent no data for ${idleTimeoutMs / 1000} s`))
    }, idleTimeoutMs)
    timer.unref?.()
  }
  try {
    for (;;) {
      arm()
      const result = await reader.read()
      if (result.done) break
      if (timer !== undefined) clearTimeout(timer)
      text += decoder.decode(result.value, { stream: true })
    }
    text += decoder.decode()
    return text
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    reader.releaseLock()
  }
}

function upstreamErrorMessage(text: string): string | undefined {
  const trimmed = text.trim()
  if (trimmed.length === 0) return undefined
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (isRecord(parsed)) {
      const error = parsed['error']
      if (isRecord(error) && typeof error['message'] === 'string' && error['message'].length > 0) return error['message']
      if (typeof error === 'string' && error.length > 0) return error
      if (typeof parsed['message'] === 'string' && parsed['message'].length > 0) return parsed['message']
    }
  } catch {
    // Not JSON: fall through to the bounded raw text.
  }
  return trimmed.slice(0, 2000)
}

async function sse(response: ServerResponse, event: string | undefined, data: unknown): Promise<void> {
  const frame = event !== undefined ? `event: ${event}\ndata: ` : 'data: '
  const payload = typeof data === 'string' ? data : JSON.stringify(data)
  await writeChunk(response, Buffer.from(`${frame}${payload}\n\n`))
}

async function writeSyntheticStream(
  response: ServerResponse,
  protocol: LocalRouteProtocol,
  body: Record<string, unknown>,
): Promise<void> {
  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  })
  if (protocol === 'openai-completions') {
    const choice = (Array.isArray(body['choices']) && isRecord(body['choices'][0])) ? body['choices'][0] : {}
    const message = isRecord(choice['message']) ? choice['message'] : {}
    // A streaming tool call is addressed by `index`, which the non-streaming
    // message this synthesizes from does not carry: the official OpenAI client
    // accumulates into `tool_calls[delta.index]`, so an absent index writes
    // every call to the same undefined slot and the caller receives none.
    // Emission order is the numbering, because one buffered response holds the
    // whole list.
    const rawCalls = message['tool_calls']
    const calls: unknown[] | undefined = Array.isArray(rawCalls) ? rawCalls : undefined
    const delta = calls === undefined
      ? message
      : { ...message, tool_calls: calls.map((call, index) => isRecord(call) ? { index, ...call } : call) }
    await sse(response, undefined, {
      id: body['id'], object: 'chat.completion.chunk', created: body['created'], model: body['model'],
      choices: [{ index: 0, delta, finish_reason: null }],
    })
    await sse(response, undefined, {
      id: body['id'], object: 'chat.completion.chunk', created: body['created'], model: body['model'],
      choices: [{ index: 0, delta: {}, finish_reason: choice['finish_reason'] ?? 'stop' }],
    })
    await sse(response, undefined, '[DONE]')
  } else if (protocol === 'anthropic-messages') {
    await sse(response, 'message_start', { type: 'message_start', message: { ...body, content: [], stop_reason: null, stop_sequence: null } })
    const content = Array.isArray(body['content']) ? body['content'] : []
    for (let index = 0; index < content.length; index += 1) {
      const block = content[index]
      const record = isRecord(block) ? block : { type: 'text', text: String(block) }
      if (record['type'] === 'tool_use') {
        await sse(response, 'content_block_start', {
          type: 'content_block_start', index,
          content_block: { type: 'tool_use', id: record['id'], name: record['name'], input: {} },
        })
        await sse(response, 'content_block_delta', {
          type: 'content_block_delta', index,
          delta: { type: 'input_json_delta', partial_json: JSON.stringify(record['input'] ?? {}) },
        })
      } else if (record['type'] === 'text' || record['type'] === undefined) {
        await sse(response, 'content_block_start', {
          type: 'content_block_start', index, content_block: { type: 'text', text: '' },
        })
        if (typeof record['text'] === 'string' && record['text'].length > 0) {
          await sse(response, 'content_block_delta', {
            type: 'content_block_delta', index, delta: { type: 'text_delta', text: record['text'] },
          })
        }
      } else {
        await sse(response, 'content_block_start', { type: 'content_block_start', index, content_block: { ...record } })
      }
      await sse(response, 'content_block_stop', { type: 'content_block_stop', index })
    }
    await sse(response, 'message_delta', {
      type: 'message_delta',
      delta: { stop_reason: body['stop_reason'] ?? null, stop_sequence: null },
      usage: body['usage'],
    })
    await sse(response, 'message_stop', { type: 'message_stop' })
  } else {
    const responseId = typeof body['id'] === 'string' ? body['id'] : 'resp_synthetic'
    const output = Array.isArray(body['output']) ? body['output'] : []
    let sequence = 0
    const emit = async (event: string, payload: Record<string, unknown>): Promise<void> => {
      await sse(response, event, { type: event, sequence_number: sequence, ...payload })
      sequence += 1
    }
    const inProgress = { ...body, status: 'in_progress', output: [], output_text: '' }
    await emit('response.created', { response: inProgress })
    await emit('response.in_progress', { response: inProgress })
    for (let outputIndex = 0; outputIndex < output.length; outputIndex += 1) {
      const item = isRecord(output[outputIndex]) ? output[outputIndex] : {}
      const type = item['type']
      if (type === 'message') {
        const itemId = typeof item['id'] === 'string' ? item['id'] : `msg_${responseId}_${outputIndex}`
        const itemBase = { id: itemId, type: 'message', status: 'in_progress', role: item['role'] ?? 'assistant', content: [] }
        await emit('response.output_item.added', { output_index: outputIndex, item: itemBase })
        const content = Array.isArray(item['content']) ? item['content'] : []
        for (let contentIndex = 0; contentIndex < content.length; contentIndex += 1) {
          const part = isRecord(content[contentIndex]) ? content[contentIndex] : {}
          if (part['type'] !== 'output_text' && part['type'] !== 'text') continue
          const text = typeof part['text'] === 'string' ? part['text'] : ''
          await emit('response.content_part.added', {
            item_id: itemId, output_index: outputIndex, content_index: contentIndex,
            part: { type: 'output_text', text: '', annotations: [] },
          })
          if (text.length > 0) {
            await emit('response.output_text.delta', {
              item_id: itemId, output_index: outputIndex, content_index: contentIndex, delta: text, logprobs: [],
            })
          }
          await emit('response.output_text.done', {
            item_id: itemId, output_index: outputIndex, content_index: contentIndex, text, logprobs: [],
          })
          await emit('response.content_part.done', {
            item_id: itemId, output_index: outputIndex, content_index: contentIndex,
            part: { type: 'output_text', text, annotations: Array.isArray(part['annotations']) ? part['annotations'] : [] },
          })
        }
        await emit('response.output_item.done', {
          output_index: outputIndex, item: { ...item, id: itemId, type: 'message', status: 'completed', content },
        })
      } else if (type === 'function_call') {
        const itemId = typeof item['id'] === 'string' ? item['id'] : `fc_${responseId}_${outputIndex}`
        const callId = typeof item['call_id'] === 'string' ? item['call_id'] : itemId
        const name = typeof item['name'] === 'string' ? item['name'] : ''
        const argumentsText = typeof item['arguments'] === 'string' ? item['arguments'] : JSON.stringify(item['arguments'] ?? {})
        await emit('response.output_item.added', {
          output_index: outputIndex,
          item: { id: itemId, type: 'function_call', status: 'in_progress', call_id: callId, name, arguments: '' },
        })
        if (argumentsText.length > 0) {
          await emit('response.function_call_arguments.delta', {
            item_id: itemId, output_index: outputIndex, delta: argumentsText,
          })
        }
        await emit('response.function_call_arguments.done', {
          item_id: itemId, output_index: outputIndex, name, arguments: argumentsText,
        })
        await emit('response.output_item.done', {
          output_index: outputIndex,
          item: { ...item, id: itemId, type: 'function_call', status: 'completed', call_id: callId, name, arguments: argumentsText },
        })
      } else {
        const itemId = typeof item['id'] === 'string' ? item['id'] : `item_${responseId}_${outputIndex}`
        await emit('response.output_item.added', {
          output_index: outputIndex, item: { ...item, id: itemId, status: 'in_progress' },
        })
        await emit('response.output_item.done', {
          output_index: outputIndex, item: { ...item, id: itemId, status: 'completed' },
        })
      }
    }
    await emit('response.completed', { response: { ...body, output, status: body['status'] ?? 'completed' } })
  }
  response.end()
}

async function handleProxy(
  request: IncomingMessage,
  response: ServerResponse,
  options: LocalRouteServerOptions,
  index: RouteIndex,
): Promise<void> {
  const url = new URL(request.url ?? '/', `http://${HOST}`)
  if (request.method === 'GET' && url.pathname === '/health') {
    writeJson(response, 200, {
      status: 'ok',
      host: HOST,
      routes: [...options.profiles().keys()],
      endpoints: Object.values(PROTOCOL_PATHS),
    })
    return
  }
  const inbound = protocolOfPath(url.pathname)
  if (request.method !== 'POST' || inbound === undefined) {
    writeError(response, inbound, 404, new Error(`Use POST ${Object.values(PROTOCOL_PATHS).join(', ')} or GET /health.`))
    return
  }
  let body: Record<string, unknown>
  try {
    body = await readBody(request)
  } catch (error) {
    // Drain whatever is still coming so a rejected request cannot leave
    // unread bytes that corrupt the next request on a keep-alive socket.
    request.resume()
    writeError(response, inbound, error instanceof LocalRouteRequestError ? error.status : 400, error)
    return
  }

  // The caller owns the lifetime of the upstream call: a client that hangs up
  // mid-answer must not leave a stream running to a provider that is still
  // being billed for it, and an endpoint that never answers must not pin the
  // request forever.
  const abort = new AbortController()
  let clientGone = false
  const onClientClose = (): void => {
    if (response.writableEnded) return
    clientGone = true
    abort.abort(new Error('local route: the caller disconnected before the response was sent'))
  }
  response.on('close', onClientClose)
  let headerTimer: ReturnType<typeof setTimeout> | undefined

  try {
    const route = selectRoute(index, inbound, body, request.headers)
    const apiKey = await options.resolveApiKey(route.provider, route.profile)
    const inboundStream = body['stream'] === true
    const cleanBody = { ...body }
    if (route.dropProviderField) delete cleanBody['provider']
    let outboundBody = route.inbound === route.outbound
      ? cleanBody
      : requestFromChat(route.outbound, requestToChat(inbound, cleanBody), route.model.maxTokens)
    outboundBody = { ...outboundBody, ...route.profile.bodyOverrides }
    // The local endpoint must retain the caller's response framing. Cross-protocol
    // streams are buffered and synthesized after a non-streaming upstream call.
    outboundBody['stream'] = route.inbound === route.outbound && inboundStream
      ? outboundBody['stream'] !== false
      : false
    headerTimer = setTimeout(() => {
      abort.abort(new Error(`local route: the upstream endpoint did not answer within ${UPSTREAM_HEADER_TIMEOUT_MS / 1000} s`))
    }, UPSTREAM_HEADER_TIMEOUT_MS)
    headerTimer.unref?.()
    const upstream = await fetch(endpoint(route.model.baseUrl, route.outbound), {
      method: 'POST',
      headers: upstreamHeaders(request, route, apiKey),
      body: JSON.stringify(outboundBody),
      signal: abort.signal,
    })
    // Headers arrived: the answer may now stream for as long as it likes.
    clearTimeout(headerTimer)
    headerTimer = undefined
    if (!upstream.ok) {
      if (route.inbound === route.outbound) {
        await pipeResponse(upstream, response, abort, route.profile.streamIdleTimeoutMs)
        return
      }
      const text = await readResponseText(upstream, abort, route.profile.streamIdleTimeoutMs)
      const message = upstreamErrorMessage(text) ?? `Upstream responded with HTTP ${upstream.status}.`
      writeError(response, inbound, upstream.status, new Error(message))
      return
    }
    if (route.inbound === route.outbound && outboundBody['stream'] === true) {
      await pipeResponse(upstream, response, abort, route.profile.streamIdleTimeoutMs)
      return
    }
    const text = await readResponseText(upstream, abort, route.profile.streamIdleTimeoutMs)
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      throw new Error('Upstream response must be valid JSON.')
    }
    if (!isRecord(raw)) throw new Error('Upstream response must be a JSON object.')
    const canonical = route.inbound === route.outbound ? undefined : responseToCanonical(route.outbound, raw)
    if (canonical !== undefined && canonical.model.length === 0) canonical.model = route.model.id
    const converted = canonical === undefined ? raw : canonicalToResponse(route.inbound, canonical)
    if (inboundStream) await writeSyntheticStream(response, route.inbound, converted)
    else writeJson(response, upstream.status, converted)
  } catch (error) {
    if (clientGone) {
      // Nobody is listening any more; there is no answer to write.
      if (!response.destroyed) response.destroy()
      return
    }
    if (response.headersSent || response.destroyed) {
      // The response was already committed (a stream that broke midway), so an
      // error document can no longer be sent; failing the connection is the
      // only honest signal left.
      if (!response.destroyed) response.destroy(error instanceof Error ? error : new Error(String(error)))
      return
    }
    const timedOut = abort.signal.aborted
    writeError(
      response,
      inbound,
      timedOut ? 504 : error instanceof LocalRouteRequestError ? error.status : 502,
      timedOut ? abort.signal.reason : error,
    )
  } finally {
    if (headerTimer !== undefined) clearTimeout(headerTimer)
    response.off('close', onClientClose)
  }
}

/** Owns the atomic start/stop/rebind lifecycle for one plugin instance. */
export class LocalRouteServer {
  private server: Server | undefined
  private activePort: number | undefined
  private transition: Promise<void> = Promise.resolve()
  /** Model-id index for the route set currently held by {@link options}. */
  private index: RouteIndex | undefined

  constructor(private readonly options: LocalRouteServerOptions) {}

  /**
   * The index for the current route set, rebuilt only when the set itself is
   * replaced. The route set is a stable object between configuration
   * revisions, so identity is what decides: an unchanged set costs a lookup.
   */
  private routeIndex(): RouteIndex {
    const source = this.options.profiles()
    if (this.index?.source !== source) this.index = buildRouteIndex(source)
    return this.index
  }

  /** Actual listening port; useful for diagnostics and port-zero tests. */
  get port(): number | undefined {
    return this.activePort
  }

  /** Apply desired settings in order; changing ports keeps the old listener if the new bind fails. */
  configure(config: { enabled?: boolean; port?: number } | undefined): Promise<void> {
    const enabled = config?.enabled === true
    const port = config?.port ?? DEFAULT_LOCAL_ROUTE_PORT
    const run = async (): Promise<void> => {
      if (!enabled) {
        await this.stop(true)
        return
      }
      if (this.server !== undefined && this.activePort === port) return
      const candidate = createServer((request, response) => {
        let index: RouteIndex
        try {
          // Index construction is synchronous, so a throw here would escape the
          // promise chain below and reach the process as an uncaught exception.
          index = this.routeIndex()
        } catch (error: unknown) {
          writeError(response, undefined, 500, error)
          return
        }
        void handleProxy(request, response, this.options, index).catch((error: unknown) => {
          if (!response.headersSent) writeError(response, undefined, 500, error)
          else response.destroy(error instanceof Error ? error : new Error(String(error)))
        })
      })
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error): void => { candidate.off('listening', onListening); reject(error) }
        const onListening = (): void => {
          candidate.off('error', onError)
          // A failure after listen (rare, but an unhandled 'error' event ends
          // the whole host process) is reported through logging instead.
          candidate.on('error', (error: Error) => {
            this.options.logger?.error('llm-pi-ai: local route server error', error)
          })
          resolve()
        }
        candidate.once('error', onError)
        candidate.once('listening', onListening)
        candidate.listen(port, HOST)
      })
      const address = candidate.address()
      const actualPort = typeof address === 'object' && address !== null ? address.port : port
      const previous = this.server
      this.server = candidate
      this.activePort = actualPort
      if (previous !== undefined) {
        previous.closeAllConnections()
        await new Promise<void>(resolve => previous.close(() => { resolve() }))
      }
      this.options.logger?.info(`llm-pi-ai: local route listening at http://${HOST}:${String(actualPort)}`)
    }
    this.transition = this.transition.then(run, run).catch((error: unknown) => {
      this.options.logger?.error(`llm-pi-ai: failed to apply local route on ${HOST}:${String(port)}`, error)
      throw error
    })
    return this.transition
  }

  /** Stop accepting requests and close active connections. */
  async close(): Promise<void> {
    await this.transition.catch(() => {})
    await this.stop(true)
  }

  private async stop(force = false): Promise<void> {
    const server = this.server
    if (server === undefined) return
    this.server = undefined
    this.activePort = undefined
    if (force) server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => { resolve() }))
    this.options.logger?.info('llm-pi-ai: local route stopped')
  }
}
