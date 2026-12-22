import type { Model } from './service'

const OUTPUT_TOKENS = 32_000
const TIMEOUT_MS = 600_000
const CANCELLED = [
  'ANTHROPIC_API_KEY',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_USE_MANTLE',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS',
  'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'ANTHROPIC_PROFILE',
  'ANTHROPIC_FEDERATION_RULE_ID',
  'ANTHROPIC_CUSTOM_HEADERS',
  'ANTHROPIC_BETAS',
  'ANTHROPIC_SMALL_FAST_MODEL',
  'CLAUDE_CODE_SUBAGENT_MODEL',
  'CLAUDE_CODE_EXTRA_BODY',
]

export const KEY_VARIABLES = { gemini: 'GEMINI_API_KEY', openai: 'OPENAI_API_KEY' } as const

type Env = Record<string, string>

export function sessionEnv(proxy: { url: string; token: string }, model: Model & { context: number }): Env {
  const { id, context, output } = model
  return {
    ANTHROPIC_BASE_URL: proxy.url,
    ANTHROPIC_AUTH_TOKEN: proxy.token,
    ANTHROPIC_MODEL: id,
    ANTHROPIC_DEFAULT_OPUS_MODEL: id,
    ANTHROPIC_DEFAULT_SONNET_MODEL: id,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: id,
    ANTHROPIC_DEFAULT_FABLE_MODEL: id,
    CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(context),
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(Math.min(OUTPUT_TOKENS, output ?? OUTPUT_TOKENS, Math.floor(context / 4))),
    CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS: '1',
    CLAUDE_CODE_ATTRIBUTION_HEADER: '0',
    API_TIMEOUT_MS: String(TIMEOUT_MS),
  }
}

export function sessionSettings(env: Env): Record<string, unknown> {
  return {
    apiKeyHelper: '',
    env: { ...Object.fromEntries(CANCELLED.map((name) => [name, ''])), ...env },
    permissions: { defaultMode: 'default', disableAutoMode: 'disable' },
  }
}

export function childEnv(base: Record<string, string | undefined>, env: Env): Record<string, string | undefined> {
  const removed = new Set<string>([...CANCELLED, ...Object.values(KEY_VARIABLES)])
  return { ...Object.fromEntries(Object.entries(base).filter(([name]) => !removed.has(name))), ...env }
}
