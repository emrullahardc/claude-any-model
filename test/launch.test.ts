import { describe, expect, test } from 'bun:test'
import { normaliseBaseUrl } from '../src/address'
import { childEnv, sessionEnv, sessionSettings } from '../src/launch'
import { ServiceError, detectWire, listModels } from '../src/service'

const answering = (answer: (url: string) => Response): typeof fetch => ((url: string) => Promise.resolve(answer(url))) as unknown as typeof fetch
const proxy = { url: 'http://127.0.0.1:5', token: 't' }

describe('the Claude Code session', () => {
  test('runs every model name on the chosen model and keeps the provider key out', () => {
    const env = sessionEnv(proxy, { id: 'm', context: 40_000 })
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe('m')
    expect(env.CLAUDE_CODE_MAX_OUTPUT_TOKENS).toBe('10000')
    const child = childEnv({ PATH: '/bin', GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o', ANTHROPIC_API_KEY: 'a', CLAUDE_CODE_USE_BEDROCK: '1' }, env)
    expect(child).toEqual({ PATH: '/bin', ...env })
  })

  test('always asks for permission and overrides what the user settings put in the environment', () => {
    const settings = sessionSettings(sessionEnv(proxy, { id: 'm', context: 40_000 }))
    expect(settings.permissions).toEqual({ defaultMode: 'default', disableAutoMode: 'disable' })
    expect(settings.env).toMatchObject({ ANTHROPIC_API_KEY: '', ANTHROPIC_BASE_URL: proxy.url })
  })
})

describe('the service', () => {
  test('is reached over https, or over http only on a local network', () => {
    expect(normaliseBaseUrl('http://100.64.0.1:8090/v1/')).toBe('http://100.64.0.1:8090/v1')
    expect(normaliseBaseUrl('https://api.example.com/v1')).toBe('https://api.example.com/v1')
    for (const bad of ['http://api.example.com/v1', 'http://8.8.8.8/v1', 'https://u:p@example.com', 'https://example.com/?key=1', 'x']) {
      expect(normaliseBaseUrl(bad)).toBeUndefined()
    }
  })

  test('lists models with the context each kind of service reports', async () => {
    const rows = [{ id: 'a', meta: { n_ctx: 5 } }, { id: 'b', max_model_len: 6 }, { id: 'c' }]
    const openai = answering(() => Response.json({ data: rows }))
    expect(await listModels({ kind: 'openai', baseUrl: 'http://x' }, openai)).toMatchObject([{ id: 'a', context: 5 }, { id: 'b', context: 6 }, { id: 'c' }])
    const methods = { supportedGenerationMethods: ['generateContent'], inputTokenLimit: 9 }
    const models = ['gemini-3', 'gemini-3-tts', 'gemma'].map((id) => ({ name: `models/${id}`, ...methods }))
    expect(
      await listModels(
        { kind: 'gemini', baseUrl: 'http://x', key: 'k' },
        answering(() => Response.json({ models })),
      ),
    ).toMatchObject([{ id: 'gemini-3', context: 9 }])
  })

  test('a rejected key is told apart from a service that cannot be read', async () => {
    const list = (response: () => Response) => listModels({ kind: 'gemini', baseUrl: 'http://x', key: 'k' }, answering(response))
    expect(list(() => Response.json({ error: { details: [{ reason: 'API_KEY_INVALID' }] } }, { status: 400 }))).rejects.toThrow('rejected the key')
    expect(list(() => new Response('x', { status: 500 }))).rejects.toThrow('status 500')
  })

  test('the format is found by asking', async () => {
    const wants = (path: string) =>
      answering((url) => (url.endsWith(path) ? Response.json({ error: { message: 'bad' } }, { status: 400 }) : new Response('', { status: 404 })))
    expect(await detectWire('http://x/v1', undefined, wants('/messages'))).toBe('messages')
    expect(await detectWire('http://x/v1', undefined, wants('/chat/completions'))).toBe('chat')
    expect(detectWire('http://x/v1', undefined, wants('/none'))).rejects.toBeInstanceOf(ServiceError)
  })
})
