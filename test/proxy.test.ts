import { describe, expect, test } from 'bun:test'
import { createHandler } from '../src/proxy'
import type { Service } from '../src/service'
import { manualClock } from './manual-clock'

const TOKEN = 'local-token'
const KEY = 'provider-key'
const ASK = { model: 'm', max_tokens: 7, messages: [{ role: 'user', content: 'hello' }] }
const GEMINI: Service = { kind: 'gemini', baseUrl: 'https://gemini.example', key: KEY, wire: 'chat' }
const CHAT: Service = { kind: 'openai', baseUrl: 'http://127.0.0.1:1/v1', key: KEY, wire: 'chat' }
const MESSAGES: Service = { ...CHAT, wire: 'messages' }
const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }
const completion = (message: unknown, finish = 'stop') => Response.json({ choices: [{ message, finish_reason: finish }] })

interface Seen {
  url: string
  headers: Headers
  body: Record<string, any>
}

function rig(service: Service, answer: (seen: Seen, count: number) => Response | Promise<Response>) {
  const seen: Seen[] = []
  const clock = manualClock()
  const send = (async (url: string, init: RequestInit) => {
    const call = { url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) }
    seen.push(call)
    return answer(call, seen.length)
  }) as unknown as typeof fetch
  const handle = createHandler(service, TOKEN, { fetch: send, clock })
  const call = (body: unknown, path = 'v1/messages', headers: Record<string, string> = {}, method = 'POST') =>
    handle(
      new Request(`http://127.0.0.1/${path}`, {
        method,
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', ...headers },
        ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
      }),
    )
  return { seen, clock, call }
}

describe('the proxy', () => {
  test('answers only the local token and only the two message paths', async () => {
    const { seen, call } = rig(CHAT, () => completion({ content: 'hi' }))
    expect((await call(ASK, 'v1/messages', { authorization: 'Bearer other' })).status).toBe(401)
    expect((await call(ASK, 'v1/files')).status).toBe(404)
    expect((await call(undefined, 'v1/messages', {}, 'GET')).status).toBe(404)
    expect((await call({ model: 'm' })).status).toBe(400)
    expect((await call({ model: 'm', messages: [{ role: 'tool', content: 'x' }] })).status).toBe(400)
    expect(seen).toEqual([])
  })

  test('translates for a chat service and never sends the local token there', async () => {
    const { seen, call } = rig(CHAT, () => completion({ content: 'hi' }))
    const answer = await call(ASK, 'v1/messages?beta=true', { 'anthropic-beta': 'b', cookie: 'a=1' })
    expect(await answer.json()).toMatchObject({ type: 'message', content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn' })
    expect(seen[0]?.url).toBe('http://127.0.0.1:1/v1/chat/completions')
    expect(seen[0]?.body).toEqual({ model: 'm', max_tokens: 7, messages: [{ role: 'user', content: 'hello' }] })
    const headers = Object.fromEntries(seen[0]?.headers ?? [])
    expect(headers.authorization).toBe(`Bearer ${KEY}`)
    expect(JSON.stringify(headers)).not.toContain(TOKEN)
    expect(headers).not.toHaveProperty('anthropic-beta')
    expect(headers).not.toHaveProperty('cookie')
  })

  test('hands a Gemini tool signature back on the next request', async () => {
    const tool = { id: 'c', function: { name: 'Read', arguments: '{}' }, extra_content: { google: { thought_signature: 'signed' } } }
    const { seen, call } = rig(GEMINI, () => completion({ content: null, tool_calls: [tool] }, 'tool_calls'))
    const first = (await (await call(ASK)).json()) as { content: unknown[] }
    await call({ ...ASK, messages: [...ASK.messages, { role: 'assistant', content: first.content }] })
    expect(seen[1]?.url).toBe('https://gemini.example/v1beta/openai/chat/completions')
    expect(seen[1]?.body.messages[1].tool_calls[0].extra_content).toEqual({ google: { thought_signature: 'signed' } })
  })

  test('passes a request on unchanged to a service that speaks Claude messages', async () => {
    const { seen, call } = rig(MESSAGES, () => Response.json({ type: 'message' }))
    expect(await (await call(ASK, 'v1/messages', { 'anthropic-version': 'v' })).json()).toEqual({ type: 'message' })
    expect(seen[0]?.url).toBe('http://127.0.0.1:1/v1/messages')
    expect(seen[0]?.body).toEqual(ASK)
    expect(seen[0]?.headers.get('anthropic-version')).toBe('v')
  })

  test('estimates the token count when the service cannot count', async () => {
    const chat = rig(CHAT, () => completion({}))
    expect(await (await chat.call(ASK, 'v1/messages/count_tokens')).json()).toEqual({ input_tokens: expect.any(Number) })
    expect(chat.seen).toEqual([])
    const messages = rig(MESSAGES, () => new Response('no', { status: 404 }))
    expect(await (await messages.call(ASK, 'v1/messages/count_tokens')).json()).toEqual({ input_tokens: expect.any(Number) })
  })

  test('asks again without images when the model cannot read them and remembers it', async () => {
    const refusal = () => Response.json({ error: { message: 'image input is not supported' } }, { status: 500 })
    const { seen, call } = rig(CHAT, (request) => (JSON.stringify(request.body).includes('image_url') ? refusal() : completion({ content: 'ok' })))
    const body = { ...ASK, messages: [{ role: 'user', content: [image, { type: 'text', text: 'see' }] }] }
    expect((await call(body)).status).toBe(200)
    expect((await call(body)).status).toBe(200)
    expect(seen.length).toBe(3)
  })

  test('hides the key in errors and names a full context the way Claude Code expects', async () => {
    for (const service of [CHAT, MESSAGES]) {
      const denied = rig(service, () => Response.json({ error: { message: `bad key ${KEY}` } }, { status: 401 }))
      const answer = await denied.call(ASK)
      expect(answer.status).toBe(401)
      expect(await answer.text()).not.toContain(KEY)
      const full = rig(service, () => Response.json({ error: { message: 'x', type: 'exceed_context_size_error' } }, { status: 400 }))
      expect(await (await full.call(ASK)).json()).toMatchObject({ error: { type: 'invalid_request_error', message: 'prompt is too long: x' } })
    }
  })

  test('refuses a redirect, an unreadable answer and an unreachable service', async () => {
    expect((await rig(CHAT, () => new Response(null, { status: 302, headers: { location: 'http://other' } })).call(ASK)).status).toBe(502)
    expect((await rig(CHAT, () => Response.json({})).call(ASK)).status).toBe(502)
    expect((await rig(CHAT, () => Promise.reject(new Error('down'))).call(ASK)).status).toBe(503)
  })

  test('keeps a slow stream alive', async () => {
    const slow = rig(CHAT, () => new Promise<Response>(() => undefined))
    const pending = slow.call({ ...ASK, stream: true })
    while (slow.seen.length === 0) await Bun.sleep(1)
    slow.clock.advance(20_000)
    const reader = (await pending).body?.getReader()
    expect(new TextDecoder().decode((await reader?.read())?.value)).toBe('event: ping\ndata: {"type":"ping"}\n\n')
    await reader?.cancel()
  })
})
