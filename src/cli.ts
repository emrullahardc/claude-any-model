#!/usr/bin/env bun
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { normaliseBaseUrl } from './address'
import { KEY_VARIABLES, childEnv, sessionEnv, sessionSettings } from './launch'
import { startProxy } from './proxy'
import { GEMINI_BASE, OPENAI_BASE, ServiceError, detectWire, listModels } from './service'
import type { Model, Service } from './service'

const USAGE = `usage: claude-any <gemini|openai> [options] [-- claude arguments]

  --model <id>       the model to run; may be left out when the service has only one
  --base-url <url>   address of an OpenAI compatible service, up to and including /v1
  --context <n>      context size in tokens, when the service does not report it
  --list             list the models of the service and exit

The key is read from GEMINI_API_KEY or OPENAI_API_KEY.`

class UsageError extends Error {}

function readArguments(argv: string[]) {
  const split = argv.indexOf('--')
  const own = split === -1 ? argv : argv.slice(0, split)
  const claude = split === -1 ? [] : argv.slice(split + 1)
  let read
  try {
    read = parseArgs({
      args: own,
      allowPositionals: true,
      options: {
        model: { type: 'string' },
        'base-url': { type: 'string' },
        context: { type: 'string' },
        list: { type: 'boolean' },
      },
    })
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : String(e))
  }
  const { values, positionals } = read
  const kind = positionals[0]
  if ((kind !== 'gemini' && kind !== 'openai') || positionals.length !== 1) throw new UsageError('name one service: gemini or openai')
  if (kind === 'gemini' && values['base-url'] !== undefined) throw new UsageError('--base-url is only for openai')
  if (claude.some((arg) => arg === '--settings' || arg.startsWith('--settings=')))
    throw new UsageError('--settings is set by claude-any and cannot be passed on')
  const context = values.context === undefined ? undefined : Number(values.context)
  if (context !== undefined && (!Number.isInteger(context) || context < 1000)) throw new UsageError('--context must be a whole number of at least 1000')
  return { kind, claude, context, model: values.model, list: values.list === true, baseUrl: values['base-url'] } as const
}

function readService(kind: Service['kind'], address: string | undefined): Omit<Service, 'wire'> {
  const key = process.env[KEY_VARIABLES[kind]]?.trim() || undefined
  if (key === undefined && (kind === 'gemini' || address === undefined)) throw new UsageError(`${KEY_VARIABLES[kind]} is not set`)
  if (kind === 'gemini') return { kind, baseUrl: GEMINI_BASE, key }
  const baseUrl = normaliseBaseUrl(address ?? OPENAI_BASE)
  if (baseUrl === undefined) throw new UsageError('--base-url must be https, or http on a local network address')
  return { kind, baseUrl, key }
}

function chooseModel(models: Model[], wanted: string | undefined, context: number | undefined): Model & { context: number } {
  const found = wanted === undefined && models.length === 1 ? models[0] : models.find((model) => model.id === wanted)
  if (found === undefined)
    throw new UsageError(wanted === undefined ? 'choose a model with --model; see --list' : `the service has no model named ${wanted}; see --list`)
  const size = context ?? found.context
  if (size === undefined) throw new UsageError('the service does not report the context size of this model; give it with --context')
  return { ...found, context: size }
}

async function run(argv: string[]): Promise<number> {
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    console.log(USAGE)
    return 0
  }
  const args = readArguments(argv)
  const service = readService(args.kind, args.baseUrl)
  const models = await listModels(service)
  if (args.list) {
    for (const { id, context } of models) console.log(context === undefined ? id : `${id}\t${String(context)}`)
    return 0
  }
  const model = chooseModel(models, args.model, args.context)
  const wire = service.kind === 'gemini' ? 'chat' : await detectWire(service.baseUrl, service.key)
  const proxy = startProxy({ ...service, wire })
  const folder = mkdtempSync(join(tmpdir(), 'claude-any-'))
  try {
    const env = sessionEnv(proxy, model)
    const settings = join(folder, 'settings.json')
    writeFileSync(settings, JSON.stringify(sessionSettings(env)), { mode: 0o600 })
    const child = Bun.spawn(['claude', '--settings', settings, ...args.claude], {
      env: childEnv(process.env, env),
      stdio: ['inherit', 'inherit', 'inherit'],
    })
    process.on('SIGINT', () => undefined)
    for (const signal of ['SIGTERM', 'SIGHUP'] as const) process.on(signal, () => child.kill(signal))
    return await child.exited
  } finally {
    proxy.stop()
    rmSync(folder, { recursive: true, force: true })
  }
}

try {
  process.exit(await run(process.argv.slice(2)))
} catch (e) {
  if (!(e instanceof UsageError) && !(e instanceof ServiceError)) throw e
  console.error(`claude-any: ${e.message}`)
  process.exit(e instanceof UsageError ? 2 : 1)
}
