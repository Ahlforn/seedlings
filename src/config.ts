/** Settings, read once from the environment. */

export type Config = {
  port: number
  dbPath: string
  password: string
  baseUrl: string
  apiKey: string
  pipModel: string
  inhabitantModel: string
  userAgent: string
  jsonMode: boolean
  /** Room for one reply. For a model that reasons first, the reasoning counts against this too. */
  maxTokens: number
  /** Sent as reasoning_effort to models that reason before answering, for Pip and for inhabitants. Empty sends none. */
  pipEffort: string
  inhabitantEffort: string
  /** the inhabitants' part of each day's share once there are any, between 0 and 1 */
  inhabitantShare: number
  /** sent to Wikipedia with the café's requests, as Wikimedia asks of automated clients; empty sends none */
  wikiContact: string
  daysPerRealDay: number
  tickMs: number
  seed: number
  monthlyAllowance: number
  periodStartDay: number
  fakeModel: boolean
}

type Env = Record<string, string | undefined>

function required(env: Env, name: string): string {
  const value = env[name]
  if (!value) throw new Error(`Missing setting: ${name}`)
  return value
}

function number(env: Env, name: string, fallback: number): number {
  const raw = env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isFinite(value)) throw new Error(`Setting ${name} must be a number, got "${raw}"`)
  return value
}

function positive(env: Env, name: string, fallback: number): number {
  const value = number(env, name, fallback)
  if (value <= 0) throw new Error(`Setting ${name} must be greater than 0, got "${env[name]}"`)
  return value
}

function wholeBetween(env: Env, name: string, fallback: number, min: number, max: number): number {
  const value = number(env, name, fallback)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Setting ${name} must be a whole number from ${min} to ${max}, got "${env[name]}"`)
  }
  return value
}

const EFFORTS = ['', 'low', 'medium', 'high', 'max']

/** The first of these settings that is set at all, even to empty, since an empty effort means none is sent. */
function effort(env: Env, fallback: string, ...names: string[]): string {
  const name = names.find((n) => env[n] !== undefined)
  if (!name) return fallback
  const value = (env[name] ?? '').trim().toLowerCase()
  if (!EFFORTS.includes(value)) {
    throw new Error(`Setting ${name} must be low, medium, high, max, or empty, got "${env[name]}"`)
  }
  return value
}

function fraction(env: Env, name: string, fallback: number): number {
  const value = number(env, name, fallback)
  if (value <= 0 || value >= 1) throw new Error(`Setting ${name} must be between 0 and 1, got "${env[name]}"`)
  return value
}

export function loadConfig(env: Env): Config {
  const fakeModel = env.SEEDLINGS_FAKE_MODEL === '1'
  return {
    port: wholeBetween(env, 'PORT', 8787, 0, 65535),
    // A fake town never shares a database with the real one unless told to.
    dbPath: env.SEEDLINGS_DB || (fakeModel ? './data/fake.db' : './data/seedlings.db'),
    password: required(env, 'SEEDLINGS_PASSWORD'),
    baseUrl: env.SEEDLINGS_BASE_URL || 'https://opencode.ai/inference/go/openai/v1',
    apiKey: fakeModel ? (env.SEEDLINGS_API_KEY ?? '') : required(env, 'SEEDLINGS_API_KEY'),
    pipModel: env.SEEDLINGS_PIP_MODEL || 'glm-5.3',
    inhabitantModel: env.SEEDLINGS_INHABITANT_MODEL || 'glm-5.3',
    userAgent: 'seedlings-town/0.1',
    jsonMode: (env.SEEDLINGS_JSON_MODE ?? '1') !== '0',
    maxTokens: wholeBetween(env, 'SEEDLINGS_MAX_TOKENS', 16000, 1, 100_000),
    // The older setting speaks for inhabitants only; Pip's effort has its own.
    pipEffort: effort(env, 'high', 'SEEDLINGS_PIP_EFFORT'),
    inhabitantEffort: effort(env, 'low', 'SEEDLINGS_INHABITANT_EFFORT', 'SEEDLINGS_REASONING_EFFORT'),
    inhabitantShare: fraction(env, 'SEEDLINGS_INHABITANT_SHARE', 0.75),
    wikiContact: (env.SEEDLINGS_WIKI_CONTACT ?? '').trim(),
    daysPerRealDay: positive(env, 'SEEDLINGS_DAYS_PER_REAL_DAY', 4),
    tickMs: positive(env, 'SEEDLINGS_TICK_MS', 5000),
    seed: number(env, 'SEEDLINGS_SEED', 1),
    monthlyAllowance: positive(env, 'SEEDLINGS_MONTHLY_ALLOWANCE', 60),
    periodStartDay: wholeBetween(env, 'SEEDLINGS_PERIOD_START_DAY', 1, 1, 31),
    fakeModel,
  }
}
