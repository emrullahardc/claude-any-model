import { readCapped } from './body'
import { isRecord } from './translate/signatures'

export type Wire = 'messages' | 'chat'

export interface Service {
  kind: 'gemini' | 'openai'
  baseUrl: string
  key?: string | undefined
  wire: Wire
}

export interface Model {
  id: string
  context?: number | undefined
  output?: number | undefined
}

export class ServiceError extends Error {
  override readonly name = 'ServiceError'
}

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com'
export const OPENAI_BASE = 'https://api.openai.com/v1'
const TIMEOUT_MS = 15_000
const PROBE_MAX_BYTES = 64 * 1024
const LIST_MAX_BYTES = 8 * 1024 * 1024
const NOT_CHAT = /tts|image|audio|embedding|live|robotics|computer-use/
const REJECTED = new Set([401, 403])
const ABSENT = new Set([404, 405, 501])
const UNAVAILABLE = new Set([429, 502, 503, 504])
const KEY_REJECTED = 'the service rejected the key'
const UNREACHABLE = 'the service could not be reached'

const positive = (value: unknown): number | undefined => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined)

function bearer(key: string | undefined): Record<string, string> {
  return key === undefined ? {} : { authorization: `Bearer ${key}` }
}

async function jsonOf(response: Response, max: number): Promise<Record<string, unknown> | undefined> {
  const bytes = await readCapped(response, max)
  if (bytes === undefined) return undefined
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function geminiModel(row: unknown): Model[] {
  if (!isRecord(row) || typeof row.name !== 'string') return []
  const id = row.name.replace(/^models\//, '')
  const methods = row.supportedGenerationMethods
  if (!Array.isArray(methods) || !methods.includes('generateContent') || !id.startsWith('gemini-') || NOT_CHAT.test(id)) return []
  return [{ id, context: positive(row.inputTokenLimit), output: positive(row.outputTokenLimit) }]
}

function openAiModel(row: unknown): Model[] {
  if (!isRecord(row) || typeof row.id !== 'string') return []
  const meta = isRecord(row.meta) ? row.meta : {}
  return [{ id: row.id, context: positive(row.context_length) ?? positive(row.max_model_len) ?? positive(meta.n_ctx) }]
}

export async function listModels(service: Omit<Service, 'wire'>, send: typeof fetch = fetch): Promise<Model[]> {
  const gemini = service.kind === 'gemini'
  const url = gemini ? `${service.baseUrl}/v1beta/models?pageSize=1000` : `${service.baseUrl}/models`
  const headers = gemini ? { 'x-goog-api-key': service.key ?? '' } : bearer(service.key)
  const response = await send(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => undefined)
  if (response === undefined) throw new ServiceError(UNREACHABLE)
  const body = await jsonOf(response, LIST_MAX_BYTES)
  if (REJECTED.has(response.status) || JSON.stringify(body)?.includes('API_KEY_INVALID')) throw new ServiceError(KEY_REJECTED)
  if (!response.ok || body === undefined) throw new ServiceError(`the model list could not be read (status ${String(response.status)})`)
  const rows = gemini ? body.models : body.data
  const models = Array.isArray(rows) ? (rows as unknown[]).flatMap(gemini ? geminiModel : openAiModel) : []
  if (models.length === 0) throw new ServiceError('the service lists no usable model')
  return models
}

type Answered = 'spoken' | 'absent' | 'denied'

async function ask(wire: Wire, url: string, key: string | undefined, send: typeof fetch): Promise<Answered> {
  const headers = { 'content-type': 'application/json', ...bearer(key) }
  const response = await send(url, { method: 'POST', headers, body: '{}', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => undefined)
  if (response === undefined || UNAVAILABLE.has(response.status) || (response.status >= 300 && response.status < 400)) throw new ServiceError(UNREACHABLE)
  const body = await jsonOf(response, PROBE_MAX_BYTES)
  if (REJECTED.has(response.status)) return 'denied'
  if (ABSENT.has(response.status) || body === undefined) return 'absent'
  if (!response.ok) return typeof body.error === 'string' ? 'absent' : 'spoken'
  const answered = wire === 'messages' ? body.type === 'message' || body.type === 'error' : Array.isArray(body.choices) || isRecord(body.error)
  return answered ? 'spoken' : 'absent'
}

export async function detectWire(baseUrl: string, key: string | undefined, send: typeof fetch = fetch): Promise<Wire> {
  const messages = await ask('messages', `${baseUrl}/messages`, key, send)
  if (messages === 'spoken') return 'messages'
  const chat = await ask('chat', `${baseUrl}/chat/completions`, key, send)
  if (chat === 'spoken') return 'chat'
  throw new ServiceError(chat === 'denied' || messages === 'denied' ? KEY_REJECTED : 'the service speaks neither Claude messages nor OpenAI chat completions')
}
