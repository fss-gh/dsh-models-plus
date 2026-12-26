/**
 * Behavioural smoke test for the local-route proxy, run against a stubbed
 * upstream endpoint.
 *
 * Covers route selection and ambiguity, protocol conversion in both directions,
 * stream synthesis, caller-hangup propagation, error mapping, per-route header
 * and body overrides, and route-set replacement. It imports the real source
 * rather than a copy, so it fails when the proxy's observable behaviour changes.
 *
 * Usage: pnpm smoke
 *   Node's type stripping is enabled through --experimental-transform-types,
 *   which the parameter-property constructor in local-route.ts requires.
 */
import { createServer } from 'node:http'
import { connect } from 'node:net'
import assert from 'node:assert/strict'
import { LocalRouteServer } from '../src/local-route.ts'
import { resolveProfiles } from '../src/config.ts'
import { Config as LocalRouteConfigSchema } from '../src/index.ts'

const HOST = '127.0.0.1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DEFAULT_BEHAVIOR = 'openai-json'

let behavior = DEFAULT_BEHAVIOR
const seen = []

async function respond(res) {
  if (behavior === 'never') return
  if (behavior === 'error') {
    res.writeHead(500, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'upstream boom' } }))
    return
  }
  if (behavior === 'openai-sse') {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"id":"chatcmpl-s","choices":[{"delta":{"content":"chunk"}}]}\n\n')
    res.end('data: [DONE]\n\n')
    return
  }
  if (behavior === 'anthropic-json') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-test',
      content: [{ type: 'text', text: 'hello from anthropic' }],
      stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 3 },
    }))
    return
  }
  if (behavior === 'openai-responses-json') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      id: 'resp_1', object: 'response', status: 'completed', model: 'gpt-test',
      output: [{
        id: 'msg_1', type: 'message', status: 'completed', role: 'assistant',
        content: [{ type: 'output_text', text: 'hello from responses', annotations: [] }],
      }],
      usage: { input_tokens: 9, output_tokens: 4, total_tokens: 13 },
    }))
    return
  }
  if (behavior === 'openai-tool-json') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      id: 'chatcmpl-tool', object: 'chat.completion', model: 'gpt-test',
      choices: [{
        index: 0,
        message: {
          role: 'assistant', content: null,
          tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'lookup', arguments: '{"q":"x"}' } }],
        },
        finish_reason: 'tool_calls',
      }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    }))
    return
  }
  if (behavior === 'anthropic-error') {
    res.writeHead(400, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'bad request from anthropic' } }))
    return
  }
  if (behavior === 'stall-body') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.write('{"id":"partial"')
    return
  }
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify({
    id: 'chatcmpl-1', object: 'chat.completion', model: 'gpt-test',
    choices: [{ index: 0, message: { role: 'assistant', content: 'hello from upstream' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 11, completion_tokens: 7 },
  }))
}

const upstream = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks).toString('utf8')
  const record = { url: req.url, headers: req.headers, body: raw === '' ? null : JSON.parse(raw), closed: false }
  seen.push(record)
  const markClosed = () => { record.closed = true }
  req.on('close', markClosed)
  res.on('close', markClosed)
  await respond(res)
})
await new Promise(r => upstream.listen(0, HOST, r))
const upstreamRoot = `http://${HOST}:${upstream.address().port}`
const baseUrl = `${upstreamRoot}/v1`

const model = (id, api, modelBaseUrl = baseUrl) => ({
  id, name: id, api, provider: 'p', baseUrl: modelBaseUrl, maxTokens: 4096, contextWindow: 32768,
  input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
})
const profile = (provider, models, extra = {}) => ({
  provider, displayName: provider, streamIdleTimeoutMs: 1000, retryPolicy: {},
  configuredMaxTokens: new Map(), piProvider: { getModels: () => models }, ...extra,
})

const openai = profile('alpha', [
  model('shared-model', 'openai-completions'),
  model('alpha-only', 'openai-completions'),
  model('zhipu-chat', 'openai-completions', `${upstreamRoot}/api/coding/paas/v4`),
  model('zhipu-responses', 'openai-responses', `${upstreamRoot}/api/coding/paas/v4`),
  model('responses-model', 'openai-responses'),
])
const anthropic = profile('beta', [
  model('shared-model', 'anthropic-messages'),
  model('claude-only', 'anthropic-messages'),
  model('anthropic-root', 'anthropic-messages', `${upstreamRoot}/anthropic`),
  model('anthropic-v1', 'anthropic-messages', `${upstreamRoot}/anthropic/v1`),
])
const pinned = profile('gamma', [model('pinned-model', 'openai-completions')], { inboundApi: 'anthropic-messages' })
const custom = profile('delta', [model('custom-model', 'openai-completions')], {
  headers: { 'x-custom': 'yes' },
  bodyOverrides: { temperature: 0.42 },
})

let routes = new Map([['alpha', openai], ['beta', anthropic], ['gamma', pinned], ['delta', custom]])

const server = new LocalRouteServer({
  profiles: () => routes,
  resolveApiKey: async provider => `key-for-${provider}`,
  logger: { info: () => {}, error: () => {} },
})
await server.configure({ enabled: true, port: 0 })
const port = server.port

async function call(path, body, headers = {}) {
  const res = await fetch(`http://${HOST}:${port}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let json
  try { json = JSON.parse(text) } catch { json = undefined }
  return { status: res.status, text, json }
}

/** One raw HTTP/1.1 exchange, optionally hanging up mid-answer. */
function rawExchange(path, body, { hangupAfterMs } = {}) {
  return new Promise(resolve => {
    const payload = JSON.stringify(body)
    let received = ''
    let hungUp = false
    const socket = connect(port, HOST, () => {
      socket.write(
        `POST ${path} HTTP/1.1\r\nHost: ${HOST}\r\nConnection: close\r\nContent-Type: application/json\r\n`
        + `Content-Length: ${Buffer.byteLength(payload)}\r\n\r\n${payload}`,
      )
    })
    if (hangupAfterMs !== undefined) {
      setTimeout(() => { hungUp = true; socket.destroy() }, hangupAfterMs)
    }
    socket.on('data', chunk => { received += chunk.toString('utf8') })
    socket.on('error', () => {})
    socket.on('close', () => resolve({ hungUp, received }))
  })
}

// A hung check must name itself instead of wedging the run.
const watchdog = setTimeout(() => { console.log('WATCHDOG: run exceeded 90s'); process.exit(2) }, 90_000)
watchdog.unref()

const results = []
async function test(name, fn) {
  try {
    await Promise.race([fn(), sleep(10_000).then(() => { throw new Error('timed out after 10s') })])
    results.push({ name, ok: true })
    console.log(`PASS  ${name}`)
  } catch (error) {
    results.push({ name, ok: false })
    console.log(`FAIL  ${name}: ${error.message}`)
  } finally {
    behavior = DEFAULT_BEHAVIOR
  }
}

await test('local-route config fields carry the volatile marker', async () => {
  assert.equal(LocalRouteConfigSchema.dict.enabled.meta.volatile, true)
  assert.equal(LocalRouteConfigSchema.dict.port.meta.volatile, true)
})

await test('resolved local-route config exposes writable volatile references', async () => {
  const VOLATILE_WRITE = Symbol.for('cosmokit.volatile.write')
  const resolved = LocalRouteConfigSchema({ enabled: false, port: 8317 })
  assert.equal(typeof resolved.enabled.get, 'function')
  assert.equal(typeof resolved.port.get, 'function')
  assert.equal(VOLATILE_WRITE in resolved.enabled, true)
  assert.equal(resolved.enabled.get(), false)
  assert.equal(resolved.port.get(), 8317)

  const reference = resolved.enabled
  const next = LocalRouteConfigSchema({ enabled: true, port: 8318 })
  reference[VOLATILE_WRITE](next.enabled.get())
  assert.equal(resolved.enabled, reference)
  assert.equal(reference.get(), true)
})

await test('GET /health lists routes and endpoints', async () => {
  const res = await fetch(`http://${HOST}:${port}/health`)
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.deepEqual(body.routes.sort(), ['alpha', 'beta', 'delta', 'gamma'])
  assert.equal(body.endpoints.length, 3)
})

await test('unknown model is refused with 404', async () => {
  const res = await call('/v1/chat/completions', { model: 'nope' })
  assert.equal(res.status, 404)
  assert.match(res.json.error.message, /No local route exposes model "nope"/)
})

await test('empty model is refused with 400', async () => {
  assert.equal((await call('/v1/chat/completions', { model: '' })).status, 400)
})

await test('a model on two routes is ambiguous without the selector header', async () => {
  const res = await call('/v1/chat/completions', { model: 'shared-model' })
  assert.equal(res.status, 400)
  assert.match(res.json.error.message, /ambiguous/)
  assert.match(res.json.error.message, /x-dsh-provider/)
})

await test('selector header picks the named route and forwards its credential', async () => {
  behavior = 'anthropic-json'
  const res = await call('/v1/chat/completions', { model: 'shared-model', messages: [] }, { 'x-dsh-provider': 'beta' })
  assert.equal(res.status, 200)
  const record = seen[seen.length - 1]
  // beta serves that model over the anthropic protocol, so the request is
  // converted on the way out and the answer on the way back.
  assert.equal(record.url, '/v1/messages')
  assert.equal(record.headers['x-api-key'], 'key-for-beta')
  assert.equal(record.headers.authorization, undefined)
  assert.equal(res.json.choices[0].message.content, 'hello from anthropic')
})

await test('openai-in/openai-out passes the body through and returns the upstream JSON', async () => {
  const res = await call('/v1/chat/completions', { model: 'alpha-only', messages: [{ role: 'user', content: 'hi' }], temperature: 0.1 })
  assert.equal(res.status, 200)
  assert.equal(res.json.choices[0].message.content, 'hello from upstream')
  const record = seen[seen.length - 1]
  assert.equal(record.headers.authorization, 'Bearer key-for-alpha')
  assert.equal(record.body.model, 'alpha-only')
  assert.equal(record.body.temperature, 0.1)
  assert.equal(record.body.stream, false)
})

await test('a route pinned to one inbound protocol refuses the others', async () => {
  assert.equal((await call('/v1/chat/completions', { model: 'pinned-model' })).status, 404)
})

await test('anthropic-in/openai-out converts the request and the response', async () => {
  const res = await call('/v1/messages', {
    model: 'alpha-only',
    system: 'be brief',
    max_tokens: 64,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    tools: [{ name: 'lookup', description: 'd', input_schema: { type: 'object' } }],
  })
  assert.equal(res.status, 200)
  assert.equal(res.json.type, 'message')
  assert.equal(res.json.content[0].text, 'hello from upstream')
  assert.equal(res.json.stop_reason, 'end_turn')
  assert.equal(res.json.usage.input_tokens, 11)
  const record = seen[seen.length - 1]
  assert.equal(record.body.messages[0].role, 'system')
  assert.equal(record.body.messages[0].content, 'be brief')
  assert.equal(record.body.messages[1].role, 'user')
  assert.match(JSON.stringify(record.body.messages[1].content), /hi/)
  assert.equal(record.body.max_tokens, 64)
  assert.equal(record.body.tools[0].function.name, 'lookup')
  assert.equal(record.headers['anthropic-version'], undefined)
})

await test('openai-in/anthropic-out converts the request and the response', async () => {
  behavior = 'anthropic-json'
  const res = await call('/v1/chat/completions', { model: 'claude-only', messages: [{ role: 'user', content: 'hi' }] })
  assert.equal(res.status, 200)
  assert.equal(res.json.choices[0].message.content, 'hello from anthropic')
  assert.equal(res.json.usage.prompt_tokens, 5)
  const record = seen[seen.length - 1]
  assert.equal(record.url, '/v1/messages')
  assert.equal(record.headers['x-api-key'], 'key-for-beta')
  assert.equal(record.headers['anthropic-version'], '2023-06-01')
  assert.equal(record.body.max_tokens, 4096)
  assert.match(JSON.stringify(record.body.messages), /hi/)
})

await test('cross-protocol stream is synthesised from a buffered answer', async () => {
  const res = await call('/v1/messages', {
    model: 'alpha-only', stream: true, max_tokens: 32,
    messages: [{ role: 'user', content: 'hi' }],
  })
  assert.equal(res.status, 200)
  assert.match(res.text, /event: message_start/)
  assert.match(res.text, /hello from upstream/)
  assert.match(res.text, /event: message_stop/)
  assert.equal(seen[seen.length - 1].body.stream, false)
})

await test('same-protocol stream is piped through untouched', async () => {
  behavior = 'openai-sse'
  const res = await call('/v1/chat/completions', { model: 'alpha-only', stream: true, messages: [{ role: 'user', content: 'hi' }] })
  assert.equal(res.status, 200)
  assert.match(res.text, /chatcmpl-s/)
  assert.match(res.text, /\[DONE\]/)
  assert.equal(seen[seen.length - 1].body.stream, true)
})

await test('upstream failure is forwarded with its status and body', async () => {
  behavior = 'error'
  const res = await call('/v1/chat/completions', { model: 'alpha-only', messages: [] })
  assert.equal(res.status, 500)
  assert.match(res.text, /upstream boom/)
})

await test('per-route headers and body overrides reach the upstream', async () => {
  const res = await call('/v1/chat/completions', { model: 'custom-model', messages: [] }, { 'x-dsh-provider': 'delta' })
  assert.equal(res.status, 200)
  const record = seen[seen.length - 1]
  assert.equal(record.headers['x-custom'], 'yes')
  assert.equal(record.body.temperature, 0.42)
  assert.equal(record.headers['x-dsh-provider'], undefined)
})

await test('a replaced route set is picked up without a rebind', async () => {
  const previous = routes
  routes = new Map([['alpha', profile('alpha', [model('replacement-model', 'openai-completions')])]])
  assert.equal((await call('/v1/chat/completions', { model: 'replacement-model', messages: [] })).status, 200)
  assert.equal((await call('/v1/chat/completions', { model: 'alpha-only' })).status, 404)
  routes = previous
})

await test('a caller hangup tears the upstream request down', async () => {
  behavior = 'never'
  rawExchange('/v1/chat/completions', { model: 'alpha-only', messages: [] }, { hangupAfterMs: 250 })
  const record = await (async () => {
    for (let i = 0; i < 60; i++) {
      const last = seen[seen.length - 1]
      if (last !== undefined && last.closed) return last
      await sleep(50)
    }
    return seen[seen.length - 1]
  })()
  assert.notEqual(record, undefined, 'the upstream should have received the request')
  assert.equal(record.closed, true, 'the upstream connection should be closed after the caller hangs up')
})

await test('the server keeps serving after an aborted request', async () => {
  const response = await rawExchange('/v1/chat/completions', { model: 'alpha-only', messages: [] })
  assert.match(response.received, /HTTP\/1\.1 200/)
  assert.match(response.received, /hello from upstream/)
})

await test('OpenAI-compatible versioned base URLs keep their version path', async () => {
  const chat = await call('/v1/chat/completions', { model: 'zhipu-chat', messages: [] })
  assert.equal(chat.status, 200)
  assert.equal(seen.at(-1).url, '/api/coding/paas/v4/chat/completions')
  behavior = 'openai-responses-json'
  const responses = await call('/v1/responses', { model: 'zhipu-responses', input: 'hi' })
  assert.equal(responses.status, 200)
  assert.equal(seen.at(-1).url, '/api/coding/paas/v4/responses')
})

await test('Anthropic base URLs join /v1/messages without duplicating /v1', async () => {
  behavior = 'anthropic-json'
  const root = await call('/v1/messages', { model: 'anthropic-root', max_tokens: 16, messages: [{ role: 'user', content: 'hi' }] })
  assert.equal(root.status, 200)
  assert.equal(seen.at(-1).url, '/anthropic/v1/messages')
  const v1 = await call('/v1/messages', { model: 'anthropic-v1', max_tokens: 16, messages: [{ role: 'user', content: 'hi' }] })
  assert.equal(v1.status, 200)
  assert.equal(seen.at(-1).url, '/anthropic/v1/messages')
})

await test('Responses output text is extracted for Chat and Anthropic callers', async () => {
  behavior = 'openai-responses-json'
  const chat = await call('/v1/chat/completions', { model: 'responses-model', messages: [{ role: 'user', content: 'hi' }] })
  assert.equal(chat.status, 200)
  assert.equal(chat.json.choices[0].message.content, 'hello from responses')
  assert.equal(chat.json.usage.prompt_tokens, 9)
  const anthropic = await call('/v1/messages', { model: 'responses-model', max_tokens: 32, messages: [{ role: 'user', content: 'hi' }] })
  assert.equal(anthropic.status, 200)
  assert.equal(anthropic.json.content[0].text, 'hello from responses')
})

await test('caller credentials are not forwarded across protocols', async () => {
  const anthropic = await call(
    '/v1/messages',
    { model: 'alpha-only', max_tokens: 16, messages: [{ role: 'user', content: 'hi' }] },
    { authorization: 'Bearer client-key', 'x-api-key': 'client-x-key' },
  )
  assert.equal(anthropic.status, 200)
  const toChat = seen.at(-1)
  assert.equal(toChat.headers.authorization, 'Bearer key-for-alpha')
  assert.equal(toChat.headers['x-api-key'], undefined)
  behavior = 'anthropic-json'
  const chat = await call(
    '/v1/chat/completions',
    { model: 'claude-only', messages: [{ role: 'user', content: 'hi' }] },
    { authorization: 'Bearer client-key', 'x-api-key': 'client-x-key' },
  )
  assert.equal(chat.status, 200)
  const toAnthropic = seen.at(-1)
  assert.equal(toAnthropic.headers['x-api-key'], 'key-for-beta')
  assert.equal(toAnthropic.headers.authorization, undefined)
})

await test('string provider selector is stripped while routing preference objects pass through', async () => {
  const object = await call('/v1/chat/completions', {
    model: 'alpha-only', messages: [], provider: { order: ['x'], allow_fallbacks: false },
  })
  assert.equal(object.status, 200)
  assert.deepEqual(seen.at(-1).body.provider, { order: ['x'], allow_fallbacks: false })
  const selector = await call('/v1/chat/completions', { model: 'alpha-only', messages: [], provider: 'alpha' })
  assert.equal(selector.status, 200)
  assert.equal('provider' in seen.at(-1).body, false)
})

await test('tool_choice is translated between protocols', async () => {
  const anthropic = await call('/v1/messages', {
    model: 'alpha-only', max_tokens: 64, messages: [{ role: 'user', content: 'hi' }],
    tools: [{ name: 'lookup', description: 'd', input_schema: { type: 'object' } }],
    tool_choice: { type: 'tool', name: 'lookup' },
  })
  assert.equal(anthropic.status, 200)
  assert.deepEqual(seen.at(-1).body.tool_choice, { type: 'function', function: { name: 'lookup' } })

  behavior = 'anthropic-json'
  const chatRequired = await call('/v1/chat/completions', {
    model: 'claude-only', messages: [{ role: 'user', content: 'hi' }],
    tools: [{ type: 'function', function: { name: 'lookup', parameters: { type: 'object' } } }],
    tool_choice: 'required',
  })
  assert.equal(chatRequired.status, 200)
  assert.deepEqual(seen.at(-1).body.tool_choice, { type: 'any' })
  const chatNamed = await call('/v1/chat/completions', {
    model: 'claude-only', messages: [{ role: 'user', content: 'hi' }],
    tools: [{ type: 'function', function: { name: 'lookup', parameters: { type: 'object' } } }],
    tool_choice: { type: 'function', function: { name: 'lookup' } },
  })
  assert.equal(chatNamed.status, 200)
  assert.deepEqual(seen.at(-1).body.tool_choice, { type: 'tool', name: 'lookup' })

  behavior = 'openai-json'
  const responses = await call('/v1/responses', {
    model: 'alpha-only', input: 'hi',
    tools: [{ type: 'function', name: 'lookup', parameters: { type: 'object' } }],
    tool_choice: { type: 'function', name: 'lookup' },
  })
  assert.equal(responses.status, 200)
  const upstream = seen.at(-1).body
  assert.deepEqual(upstream.tool_choice, { type: 'function', function: { name: 'lookup' } })
  assert.equal(upstream.tools[0].function.name, 'lookup')
})

await test('Anthropic thinking blocks are not forwarded and tool results map to tool messages', async () => {
  const result = await call('/v1/messages', {
    model: 'alpha-only', max_tokens: 64,
    messages: [
      { role: 'user', content: 'hi' },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'secret' },
          { type: 'text', text: 'visible' },
          { type: 'tool_use', id: 'toolu_1', name: 'lookup', input: { q: 1 } },
        ],
      },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: 'result-text' }] }] },
    ],
  })
  assert.equal(result.status, 200)
  const body = seen.at(-1).body
  const serialized = JSON.stringify(body)
  assert.equal(serialized.includes('thinking'), false)
  assert.equal(serialized.includes('secret'), false)
  assert.equal(body.system, undefined)
  const assistant = body.messages.find(message => message.role === 'assistant')
  assert.equal(assistant.content, 'visible')
  assert.equal(assistant.tool_calls[0].id, 'toolu_1')
  const tool = body.messages.find(message => message.role === 'tool')
  assert.equal(tool.tool_call_id, 'toolu_1')
  assert.equal(tool.content, 'result-text')
})

await test('consecutive tool results are grouped into one Anthropic user message', async () => {
  behavior = 'anthropic-json'
  const result = await call('/v1/chat/completions', {
    model: 'claude-only',
    messages: [
      { role: 'user', content: 'hi' },
      {
        role: 'assistant', content: null,
        tool_calls: [
          { id: 'call_1', type: 'function', function: { name: 'lookup', arguments: '{"q":1}' } },
          { id: 'call_2', type: 'function', function: { name: 'lookup', arguments: '{"q":2}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'call_1', content: 'a' },
      { role: 'tool', tool_call_id: 'call_2', content: 'b' },
    ],
  })
  assert.equal(result.status, 200)
  const messages = seen.at(-1).body.messages
  const last = messages[messages.length - 1]
  assert.equal(last.role, 'user')
  assert.ok(Array.isArray(last.content))
  const results = last.content.filter(block => block.type === 'tool_result')
  assert.equal(results.length, 2)
  assert.deepEqual(results.map(block => block.tool_use_id), ['call_1', 'call_2'])
})

await test('synthetic Anthropic stream emits tool_use input deltas', async () => {
  behavior = 'openai-tool-json'
  const response = await call('/v1/messages', {
    model: 'alpha-only', max_tokens: 64, messages: [{ role: 'user', content: 'hi' }], stream: true,
  })
  assert.equal(response.status, 200)
  assert.match(response.text, /event: content_block_start/)
  assert.ok(response.text.includes('"type":"tool_use"'))
  assert.ok(response.text.includes('event: content_block_delta'))
  assert.ok(response.text.includes('"type":"input_json_delta"'))
  assert.ok(response.text.includes('partial_json'))
  assert.ok(response.text.includes('lookup'))
  assert.ok(response.text.includes('event: message_stop'))
})

await test('synthetic Responses stream emits output items and text deltas', async () => {
  behavior = 'openai-tool-json'
  const tool = await call('/v1/responses', { model: 'alpha-only', input: 'hi', stream: true })
  assert.equal(tool.status, 200)
  assert.ok(tool.text.includes('response.output_item.added'))
  assert.ok(tool.text.includes('function_call'))
  assert.ok(tool.text.includes('response.function_call_arguments.delta'))
  assert.ok(tool.text.includes('"type":"response.completed"'))
  behavior = 'openai-json'
  const text = await call('/v1/responses', { model: 'alpha-only', input: 'hi', stream: true })
  assert.equal(text.status, 200)
  assert.ok(text.text.includes('response.output_text.delta'))
  assert.ok(text.text.includes('hello from upstream'))
  assert.ok(text.text.includes('response.completed'))
})

await test('upstream errors are converted into the caller protocol', async () => {
  behavior = 'error'
  const anthropic = await call('/v1/messages', { model: 'alpha-only', max_tokens: 16, messages: [{ role: 'user', content: 'hi' }] })
  assert.equal(anthropic.status, 500)
  assert.equal(anthropic.json.type, 'error')
  assert.equal(anthropic.json.error.type, 'api_error')
  assert.equal(anthropic.json.error.message, 'upstream boom')
  behavior = 'anthropic-error'
  const chat = await call('/v1/chat/completions', { model: 'claude-only', messages: [{ role: 'user', content: 'hi' }] })
  assert.equal(chat.status, 400)
  assert.equal(chat.json.error.type, 'invalid_request_error')
  assert.equal(chat.json.error.message, 'bad request from anthropic')
  assert.equal(chat.json.type, undefined)
})

await test('a stalled upstream body times out with 504', async () => {
  behavior = 'stall-body'
  const response = await call('/v1/messages', {
    model: 'alpha-only', max_tokens: 16, messages: [{ role: 'user', content: 'hi' }],
  })
  assert.equal(response.status, 504)
  assert.ok(response.json.error.message.includes('local route'))
})

await test('an oversized request body is rejected with 413', async () => {
  const response = await rawExchange('/v1/chat/completions', {
    model: 'alpha-only', messages: [], padding: 'x'.repeat(10 * 1024 * 1024 + 10),
  })
  assert.match(response.received, /HTTP\/1\.1 413/)
  assert.match(response.received, /exceeds/)
})

await test('a stalled same-protocol stream is torn down by the idle timeout', async () => {
  behavior = 'stall-body'
  const response = await rawExchange('/v1/chat/completions', { model: 'alpha-only', stream: true, messages: [] })
  assert.match(response.received, /HTTP\/1\.1 200/)
  const record = seen.at(-1)
  for (let i = 0; i < 40 && !record.closed; i++) await sleep(50)
  assert.equal(record.closed, true)
})

await test('configuration rejects invalid headers and non-object bodyOverrides', async () => {
  assert.throws(() => resolveProfiles({
    p: { api: 'openai-completions', baseURL: 'http://127.0.0.1:1/v1', models: [{ id: 'm' }], headers: { 'Bad Name': 'x' } },
  }), /headers/)
  assert.throws(() => resolveProfiles({
    p: { api: 'openai-completions', baseURL: 'http://127.0.0.1:1/v1', models: [{ id: 'm' }], headers: { 'x-ok': 1 } },
  }), /headers/)
  assert.throws(() => resolveProfiles({
    p: { api: 'openai-completions', baseURL: 'http://127.0.0.1:1/v1', models: [{ id: 'm' }], bodyOverrides: [] },
  }), /bodyOverrides/)
  assert.throws(() => resolveProfiles({
    p: { api: 'openai-completions', baseURL: 'http://127.0.0.1:1/v1', models: [{ id: 'm' }], nativeCustomization: 'off' },
  }), /nativeCustomization/)
})

await test('disabling stops the listener', async () => {
  await server.configure({ enabled: false, port: 0 })
  await assert.rejects(fetch(`http://${HOST}:${port}/health`))
})

await server.close()
upstream.closeAllConnections()
await new Promise(r => upstream.close(r))

const failed = results.filter(r => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) process.exitCode = 1
