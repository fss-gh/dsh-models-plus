/**
 * Behavioural checks for applying body overrides to DSH-native pi-ai calls.
 *
 * Usage: node --experimental-transform-types scripts/smoke-native-request.mjs
 */
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import {
  NATIVE_ROUTE_HEADER,
  installNativeBodyOverrides,
  prepareNativeRequest,
} from '../src/native-request.ts'

const HOST = '127.0.0.1'
const realFetch = globalThis.fetch

const profile = (provider, bodyOverrides, extra = {}) => ({ provider, bodyOverrides, ...extra })

function fakeFetch(calls) {
  return async (input, init) => {
    calls.push({ input, init })
    return new Response('ok')
  }
}

async function test(name, fn) {
  try {
    await fn()
    console.log(`PASS  ${name}`)
  } catch (error) {
    console.log(`FAIL  ${name}: ${error.message}`)
    process.exitCode = 1
  } finally {
    globalThis.fetch = realFetch
  }
}

await test('only routes with non-empty bodyOverrides are tagged', async () => {
  const headers = new Headers({ 'x-custom': 'yes' })
  const tagged = prepareNativeRequest('alpha', profile('alpha', { temperature: 0.4 }), headers)
  assert.equal(tagged.get(NATIVE_ROUTE_HEADER), encodeURIComponent('alpha'))
  assert.equal(tagged.get('x-custom'), 'yes')

  const untagged = new Headers()
  prepareNativeRequest('alpha', profile('alpha', {}), untagged)
  assert.equal(untagged.has(NATIVE_ROUTE_HEADER), false)
  prepareNativeRequest('alpha', undefined, untagged)
  assert.equal(untagged.has(NATIVE_ROUTE_HEADER), false)
})

await test('native customization switch off removes profile headers and skips body override tagging', async () => {
  const headers = new Headers({ 'x-custom': 'yes', 'x-keep': 'yes' })
  prepareNativeRequest('alpha', profile('alpha', { temperature: 0.4 }, {
    headers: { 'x-custom': 'yes' },
    nativeCustomization: false,
  }), headers)
  assert.equal(headers.has('x-custom'), false)
  assert.equal(headers.get('x-keep'), 'yes')
  assert.equal(headers.has(NATIVE_ROUTE_HEADER), false)

  const otherValue = new Headers({ 'x-custom': 'from-elsewhere' })
  prepareNativeRequest('alpha', {
    provider: 'alpha',
    headers: { 'x-custom': 'yes' },
    nativeCustomization: false,
  }, otherValue)
  assert.equal(otherValue.get('x-custom'), 'from-elsewhere')
})

await test('marked POST JSON gets top-level overrides and the tag is removed', async () => {
  const calls = []
  globalThis.fetch = fakeFetch(calls)
  const restore = installNativeBodyOverrides(() => new Map([
    ['alpha', profile('alpha', { temperature: 0.42, extra: { replaced: true } })],
  ]))
  const originalBody = {
    model: 'alpha-model', messages: [{ role: 'user', content: 'hi' }],
    temperature: 1, extra: { replaced: false }, stream: true,
  }
  await globalThis.fetch('https://upstream.test/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-custom': 'yes',
      [NATIVE_ROUTE_HEADER]: encodeURIComponent('alpha'),
    },
    body: JSON.stringify(originalBody),
  })
  const sent = calls.at(-1)
  const sentHeaders = new Headers(sent.init.headers)
  assert.equal(sentHeaders.has(NATIVE_ROUTE_HEADER), false)
  assert.equal(sentHeaders.get('x-custom'), 'yes')
  assert.deepEqual(JSON.parse(sent.init.body), {
    ...originalBody,
    temperature: 0.42,
    extra: { replaced: true },
  })
  restore()
})

await test('requests without the internal tag pass through untouched', async () => {
  const calls = []
  globalThis.fetch = fakeFetch(calls)
  const restore = installNativeBodyOverrides(() => new Map([
    ['alpha', profile('alpha', { temperature: 0.42 })],
  ]))
  const init = { method: 'POST', headers: { 'x-custom': 'yes' }, body: '{"temperature":1}' }
  await globalThis.fetch('https://upstream.test/v1/chat/completions', init)
  assert.equal(calls.at(-1).init, init)
  restore()
})

await test('marked requests without applicable overrides strip the tag and pass bodies through', async () => {
  const calls = []
  globalThis.fetch = fakeFetch(calls)
  const restore = installNativeBodyOverrides(() => new Map([
    ['beta', profile('beta', {})],
  ]))
  await globalThis.fetch('https://upstream.test/v1/chat/completions', {
    method: 'POST',
    headers: { [NATIVE_ROUTE_HEADER]: encodeURIComponent('beta') },
    body: '{"temperature":1}',
  })
  let sent = calls.at(-1).init
  assert.equal(new Headers(sent.headers).has(NATIVE_ROUTE_HEADER), false)
  assert.equal(sent.body, '{"temperature":1}')

  await globalThis.fetch('https://upstream.test/v1/chat/completions', {
    method: 'POST',
    headers: { [NATIVE_ROUTE_HEADER]: 'unknown-route' },
    body: 'plain-text',
  })
  sent = calls.at(-1).init
  assert.equal(new Headers(sent.headers).has(NATIVE_ROUTE_HEADER), false)
  assert.equal(sent.body, 'plain-text')
  restore()
})

await test('a replaced route set takes effect on the next marked request', async () => {
  const calls = []
  globalThis.fetch = fakeFetch(calls)
  const routes = new Map([['alpha', profile('alpha', { temperature: 0.2 })]])
  const restore = installNativeBodyOverrides(() => routes)
  const send = () => globalThis.fetch('https://upstream.test/v1/chat/completions', {
    method: 'POST',
    headers: { [NATIVE_ROUTE_HEADER]: encodeURIComponent('alpha') },
    body: JSON.stringify({ temperature: 1 }),
  })
  await send()
  assert.equal(JSON.parse(calls.at(-1).init.body).temperature, 0.2)
  routes.set('alpha', profile('alpha', { temperature: 0.8 }))
  await send()
  assert.equal(JSON.parse(calls.at(-1).init.body).temperature, 0.8)
  restore()
})

await test('switching a route off after tagging disables its body overrides', async () => {
  const calls = []
  globalThis.fetch = fakeFetch(calls)
  const routes = new Map([['alpha', profile('alpha', { temperature: 0.2 })]])
  const restore = installNativeBodyOverrides(() => routes)
  const send = () => globalThis.fetch('https://upstream.test/v1/chat/completions', {
    method: 'POST',
    headers: { [NATIVE_ROUTE_HEADER]: encodeURIComponent('alpha') },
    body: JSON.stringify({ temperature: 1 }),
  })
  await send()
  assert.equal(JSON.parse(calls.at(-1).init.body).temperature, 0.2)
  routes.set('alpha', profile('alpha', { temperature: 0.8 }, { nativeCustomization: false }))
  await send()
  const sent = calls.at(-1).init
  assert.equal(new Headers(sent.headers).has(NATIVE_ROUTE_HEADER), false)
  assert.equal(sent.body, JSON.stringify({ temperature: 1 }))
  restore()
})

await test('disposal restores the previous fetch without clobbering a later wrapper', async () => {
  const first = fakeFetch([])
  const later = fakeFetch([])
  globalThis.fetch = first
  const restore = installNativeBodyOverrides(() => new Map())
  assert.notEqual(globalThis.fetch, first)
  restore()
  assert.equal(globalThis.fetch, first)

  const restore2 = installNativeBodyOverrides(() => new Map())
  globalThis.fetch = later
  restore2()
  assert.equal(globalThis.fetch, later)
})

await test('real pi-ai OpenAI-compatible call receives overrides and no internal tag', async () => {
  const seen = []
  const upstream = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks).toString('utf8')
    seen.push({ headers: req.headers, body: JSON.parse(raw) })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"id":"chatcmpl-s","object":"chat.completion.chunk","created":1,"model":"gpt-test","choices":[{"index":0,"delta":{"role":"assistant","content":"hi"},"finish_reason":null}]}\n\n')
    res.write('data: {"id":"chatcmpl-s","object":"chat.completion.chunk","created":1,"model":"gpt-test","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n')
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => upstream.listen(0, HOST, resolve))
  const baseUrl = `http://${HOST}:${upstream.address().port}/v1`
  const routes = new Map([['alpha', profile('alpha', { temperature: 0.42, custom_flag: true })]])
  const restore = installNativeBodyOverrides(() => routes)
  try {
    const api = openAICompletionsApi()
    const model = {
      id: 'gpt-test', name: 'gpt-test', api: 'openai-completions', provider: 'p', baseUrl,
      maxTokens: 128, contextWindow: 8192, input: ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    }
    const headers = prepareNativeRequest('alpha', routes.get('alpha'), new Headers({ 'x-test': 'yes' }))
    const stream = api.streamSimple(
      model,
      { messages: [{ role: 'user', content: 'hi', timestamp: Date.now() }] },
      { apiKey: 'test-key', headers: Object.fromEntries(headers), maxRetries: 0 },
    )
    for await (const event of stream) {
      if (event.type === 'error') throw new Error(event.error?.errorMessage ?? 'pi-ai stream failed')
    }
    assert.equal(seen.length, 1)
    assert.equal(seen[0].headers[NATIVE_ROUTE_HEADER], undefined)
    assert.equal(seen[0].headers['x-test'], 'yes')
    assert.equal(seen[0].body.temperature, 0.42)
    assert.equal(seen[0].body.custom_flag, true)
    assert.equal(seen[0].body.model, 'gpt-test')
    assert.ok(Array.isArray(seen[0].body.messages))
  } finally {
    restore()
    upstream.closeAllConnections()
    await new Promise(resolve => upstream.close(resolve))
  }
})

await test('real pi-ai Anthropic call receives overrides and no internal tag', async () => {
  const seen = []
  const upstream = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks).toString('utf8')
    seen.push({ headers: req.headers, body: JSON.parse(raw) })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","model":"claude-test","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":5,"output_tokens":0}}}\n\n')
    res.write('event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n')
    res.write('event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hi"}}\n\n')
    res.write('event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n')
    res.write('event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":1}}\n\n')
    res.end('event: message_stop\ndata: {"type":"message_stop"}\n\n')
  })
  await new Promise(resolve => upstream.listen(0, HOST, resolve))
  const baseUrl = `http://${HOST}:${upstream.address().port}`
  const routes = new Map([['alpha', profile('alpha', { temperature: 0.42, custom_flag: true })]])
  const restore = installNativeBodyOverrides(() => routes)
  try {
    const api = anthropicMessagesApi()
    const model = {
      id: 'claude-test', name: 'claude-test', api: 'anthropic-messages', provider: 'p', baseUrl,
      maxTokens: 128, contextWindow: 8192, input: ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    }
    const headers = prepareNativeRequest('alpha', routes.get('alpha'), new Headers({ 'x-test': 'yes' }))
    const stream = api.streamSimple(
      model,
      { messages: [{ role: 'user', content: 'hi', timestamp: Date.now() }] },
      { apiKey: 'test-key', headers: Object.fromEntries(headers), maxTokens: 128, maxRetries: 0 },
    )
    for await (const event of stream) {
      if (event.type === 'error') throw new Error(event.error?.errorMessage ?? 'pi-ai stream failed')
    }
    assert.equal(seen.length, 1)
    assert.equal(seen[0].headers[NATIVE_ROUTE_HEADER], undefined)
    assert.equal(seen[0].headers['x-test'], 'yes')
    assert.equal(seen[0].body.temperature, 0.42)
    assert.equal(seen[0].body.custom_flag, true)
    assert.equal(seen[0].body.model, 'claude-test')
    assert.ok(Array.isArray(seen[0].body.messages))
  } finally {
    restore()
    upstream.closeAllConnections()
    await new Promise(resolve => upstream.close(resolve))
  }
})
