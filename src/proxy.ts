import { randomBytes, timingSafeEqual } from 'node:crypto'
import { MODEL_BODY_MAX_BYTES, readBody, readCapped } from './body'
import { realClock } from './clock'
import type { Clock } from './clock'
import { TextOnlyModels, imageRefusal, withoutImages } from './images'
import { keepAlive } from './keepalive'
import type { Service } from './service'
import { TranslateError, estimateTokens, toChatRequest } from './translate/request'
import { ERROR_BODY_MAX_BYTES, isTooLong, maskKey, toErrorBody, toMessage } from './translate/response'
import type { AnswerOptions } from './translate/response'
import { SignatureStore, isRecord } from './translate/signatures'
import { toMessageStream } from './translate/stream'

const KEEPALIVE_AFTER_MS = 20_000
const KEEPALIVE_EVERY_MS = 15_000
const MESSAGES_PATH = '/v1/messages'
const COUNT_PATH = '/v1/messages/count_tokens'
const OPENAI_HOST = 'api.openai.com'
const FORWARDED = new Set(['content-type', 'accept', 'user-agent'])
const NOT_FORWARDED_BACK = ['connection', 'keep-alive', 'transfer-encoding', 'content-length', 'content-encoding', 'set-cookie']
const BAD_GATEWAY = 502

export interface ProxyOptions {
  fetch?: typeof fetch
  clock?: Clock
  token?: string
}

export interface Proxy {
  url: string
  token: string
  stop(): void
}

interface Outgoing {
  url: string
  body: unknown
  settle(upstream: Response): Promise<Response>
}

function failure(status: number, type: string, message: string): Response {
  return Response.json({ type: 'error', error: { type, message } }, { status })
}

function answerHeaders(upstream: Response): Headers {
  const headers = new Headers(upstream.headers)
  for (const name of NOT_FORWARDED_BACK) headers.delete(name)
  return headers
}

function reshaped(upstream: Response, text: string, key: string | undefined): Response {
  const { status, body } = toErrorBody(upstream.status, text, key)
  const headers = answerHeaders(upstream)
  headers.delete('content-type')
  return Response.json(body, { status, headers })
}

async function textOf(response: Response, max: number): Promise<string | undefined> {
  const bytes = await readCapped(response, max)
  return bytes === undefined ? undefined : new TextDecoder().decode(bytes)
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function createHandler(service: Service, token: string, options: ProxyOptions = {}): (request: Request) => Promise<Response> {
  const send = options.fetch ?? fetch
  const clock = options.clock ?? realClock
  const signatures = new SignatureStore()
  const textOnly = new TextOnlyModels()
  const { kind, baseUrl, key, wire } = service
  const expected = Buffer.from(`Bearer ${token}`)

  function allowed(request: Request): boolean {
    const given = Buffer.from(request.headers.get('authorization') ?? '')
    return given.length === expected.length && timingSafeEqual(given, expected)
  }

  function upstreamHeaders(request: Request): Headers {
    const headers = new Headers({ 'accept-encoding': 'identity' })
    for (const [name, value] of request.headers) {
      if (FORWARDED.has(name) || (wire === 'messages' && name.startsWith('anthropic-'))) headers.set(name, value)
    }
    headers.set('content-type', 'application/json')
    if (key !== undefined) headers.set('authorization', `Bearer ${key}`)
    return headers
  }

  async function passOn(upstream: Response, path: string, body: unknown): Promise<Response> {
    const { status } = upstream
    if (upstream.ok) return new Response(upstream.body, { status, headers: answerHeaders(upstream) })
    const text = (await textOf(upstream, ERROR_BODY_MAX_BYTES)) ?? ''
    if (path === COUNT_PATH && (status === 404 || status === 405)) return Response.json({ input_tokens: estimateTokens(body) })
    if (text === '' || isTooLong(status, text)) return reshaped(upstream, text, key)
    return new Response(maskKey(text, key), { status, headers: answerHeaders(upstream) })
  }

  async function translateBack(upstream: Response, answer: AnswerOptions, stream: boolean): Promise<Response> {
    if (!upstream.ok) return reshaped(upstream, (await textOf(upstream, ERROR_BODY_MAX_BYTES)) ?? '', key)
    if (stream && upstream.body !== null) {
      return new Response(toMessageStream(upstream.body, answer), { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } })
    }
    const text = await textOf(upstream, MODEL_BODY_MAX_BYTES)
    if (text === undefined) return failure(BAD_GATEWAY, 'api_error', 'the model service sent more data than can be held')
    try {
      return Response.json(toMessage(parsed(text), answer))
    } catch (e) {
      if (!(e instanceof TranslateError)) throw e
      return failure(BAD_GATEWAY, 'api_error', e.message)
    }
  }

  function outgoing(path: string, body: Record<string, unknown>): Outgoing {
    if (wire === 'messages') return { url: `${baseUrl}${path.slice('/v1'.length)}`, body, settle: (upstream) => passOn(upstream, path, body) }
    const stored = kind === 'gemini' ? { signatures } : {}
    const tokenField = new URL(baseUrl).hostname === OPENAI_HOST ? 'max_completion_tokens' : 'max_tokens'
    const answer: AnswerOptions = { ...stored, model: String(body.model), key, newId: () => randomBytes(12).toString('hex') }
    return {
      url: kind === 'gemini' ? `${baseUrl}/v1beta/openai/chat/completions` : `${baseUrl}/chat/completions`,
      body: toChatRequest(body, { ...stored, tokenField }),
      settle: (upstream) => translateBack(upstream, answer, body.stream === true),
    }
  }

  async function forward(request: Request, path: string, body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
    const headers = upstreamHeaders(request)
    const model = String(body.model)
    const post = (out: Outgoing): Promise<Response> => send(out.url, { method: 'POST', headers, body: JSON.stringify(out.body), signal, redirect: 'manual' })
    const settle = async (out: Outgoing, upstream: Response): Promise<Response> => {
      if (upstream.status < 300 || upstream.status > 399) return out.settle(upstream)
      await upstream.body?.cancel()
      return failure(BAD_GATEWAY, 'api_error', 'the model service answered with a redirect')
    }
    const bare = withoutImages(body)
    if (bare === undefined) {
      const out = outgoing(path, body)
      return settle(out, await post(out))
    }
    if (!textOnly.has(baseUrl, model)) {
      const out = outgoing(path, body)
      const { refused, upstream } = await imageRefusal(await post(out))
      if (!refused) return settle(out, upstream)
      textOnly.add(baseUrl, model)
    }
    const out = outgoing(path, bare)
    return settle(out, await post(out))
  }

  async function answered(work: () => Promise<Response>): Promise<Response> {
    try {
      return await work()
    } catch (e) {
      if (!(e instanceof TranslateError)) return failure(503, 'api_error', 'the model service could not be reached')
      return failure(400, 'invalid_request_error', e.message)
    }
  }

  return async (request) => {
    const path = new URL(request.url).pathname
    if (!allowed(request)) return failure(401, 'authentication_error', 'unauthorized')
    if (request.method !== 'POST' || (path !== MESSAGES_PATH && path !== COUNT_PATH)) return failure(404, 'not_found_error', 'not found')
    const bytes = await readBody(request, MODEL_BODY_MAX_BYTES)
    if (bytes === undefined) return failure(413, 'request_too_large', 'request too large')
    const body = parsed(new TextDecoder().decode(bytes))
    if (!isRecord(body) || typeof body.model !== 'string' || !Array.isArray(body.messages))
      return failure(400, 'invalid_request_error', 'the request is not a Messages request')
    if (path === COUNT_PATH && wire === 'chat') return Response.json({ input_tokens: estimateTokens(body) })
    const own = new AbortController()
    const signal = AbortSignal.any([request.signal, own.signal])
    const start = (): Promise<Response> => answered(() => forward(request, path, body, signal))
    if (body.stream !== true) return start()
    return keepAlive(start, {
      afterMs: KEEPALIVE_AFTER_MS,
      everyMs: KEEPALIVE_EVERY_MS,
      clock,
      abort: () => {
        own.abort()
      },
    })
  }
}

export function startProxy(service: Service, options: ProxyOptions = {}): Proxy {
  const token = options.token ?? randomBytes(32).toString('hex')
  const handle = createHandler(service, token, options)
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request, bound) {
      bound.timeout(request, 0)
      return handle(request)
    },
  })
  return {
    url: `http://127.0.0.1:${String(server.port)}`,
    token,
    stop: () => {
      void server.stop(true)
    },
  }
}
