/**
 * A real model call to see that the key works and what a request costs; then, if there is a town on disk,
 * what its own newest prompts cost on each tier, and how many calls a day that lets each tier make.
 * Run with: npm run smoke (Pip's model for the first call) or npm run smoke -- inhabitant (the inhabitants' model).
 * Nothing it spends is added to the town's ledger. The town's database is opened read-only, which can
 * still leave SQLite's side files next to it.
 */

import { existsSync } from 'node:fs'
import Database from 'better-sqlite3'
import { loadConfig } from '../src/config.ts'
import type { Config } from '../src/config.ts'
import { openAiClient } from '../src/model/client.ts'
import type { ModelClient, ModelReply } from '../src/model/client.ts'
import { modelFor, effortFor } from '../src/mind/tiers.ts'
import { PIP_ID } from '../src/world/world.ts'
import type { Character } from '../src/shared/types.ts'

const CALLS_PER_TIER = 5
/** Below this many calls a day, Pip is thinking too slowly to be worth the effort it is set to. */
const PIP_FEWEST_CALLS = 120
const TIERS: Character['tier'][] = ['origin', 'inhabitant']

const mean = (values: number[]) => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length)

type Recorded = { systemPrompt: string; userPrompt: string }

/** The newest turn each tier recorded. Null when the file has no usable turns table. */
export function newestTurns(dbPath: string): Partial<Record<Character['tier'], Recorded>> | null {
  let db: Database.Database | null = null
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true })
    const sql = (where: string) => `select systemPrompt, userPrompt from turns where kind = 'turn' and ${where} order by id desc limit 1`
    return {
      origin: db.prepare(sql('characterId = ?')).get(PIP_ID) as Recorded | undefined,
      inhabitant: db.prepare(sql('characterId != ?')).get(PIP_ID) as Recorded | undefined,
    }
  } catch {
    return null
  } finally {
    db?.close()
  }
}

const BALANCE_WARNING = '\nWARNING: this request was charged to your balance. Turn Extra Usage off on the Go page before running the town.'

export async function check(client: ModelClient, config: Config, tier: Character['tier']): Promise<ModelReply> {
  const character = { tier } as Character
  const model = modelFor(character, config)
  const reply = await client.complete({
    model,
    system: 'Reply with JSON only.',
    user: '{"say":"hi"} — repeat this back.',
    sessionId: 'smoke',
    maxTokens: config.maxTokens,
    reasoningEffort: effortFor(character, config),
  })
  console.log('model:', model)
  console.log('reply:', reply.text)
  console.log('usage:', reply.usage)
  if (reply.finishReason === 'length') {
    console.log('\nWARNING: the reply was cut off by the token limit. Raise SEEDLINGS_MAX_TOKENS.')
  }
  if (reply.usage.billingSource === 'balance') {
    console.log('\nWARNING: this request was charged to your balance. Turn Extra Usage off on the Go page before running the town.')
  }
  return reply
}

export async function replay(client: ModelClient, config: Config, recorded: Partial<Record<Character['tier'], Recorded>>): Promise<void> {
  console.log('\nReplaying the newest recorded turn of each tier. These are real requests; nothing here is added to the ledger.')
  for (const tier of TIERS) {
    const turn = recorded[tier]
    const name = tier === 'origin' ? 'Pip' : 'Inhabitants'
    if (!turn) { console.log(`
${name}: no recorded turn to replay.`); continue }
    const character = { tier } as Character
    const model = modelFor(character, config)
    const effort = effortFor(character, config)
    const allowances: number[] = []
    const outputs: number[] = []
    let cutOff = false
    let charged = false
    let failure = ''
    for (let i = 0; i < CALLS_PER_TIER && !charged; i++) {
      try {
        const reply = await client.complete({ model, system: turn.systemPrompt, user: turn.userPrompt, sessionId: 'smoke', maxTokens: config.maxTokens, reasoningEffort: effort })
        if (reply.usage.allowance !== null) allowances.push(reply.usage.allowance)
        outputs.push(reply.usage.outputTokens)
        if (reply.finishReason === 'length') cutOff = true
        if (reply.usage.billingSource === 'balance') charged = true
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error)
        break
      }
    }
    const allowance = mean(allowances)
    const share = tier === 'origin' ? 1 - config.inhabitantShare : config.inhabitantShare
    const callsADay = allowance ? (config.monthlyAllowance / 30 * share) / allowance : null
    console.log(`
${name}`)
    console.log(`  model: ${model}, effort: ${effort || '(not sent)'}`)
    if (failure) console.log(`  A call failed after ${outputs.length} of ${CALLS_PER_TIER}: ${failure}`)
    if (outputs.length === 0) { if (charged) console.log(BALANCE_WARNING); continue }
    console.log(`  mean allowance: ${allowance === null ? 'not reported' : allowance.toFixed(4)}, mean output tokens: ${Math.round(mean(outputs) ?? 0)} (over ${outputs.length} calls)`)
    if (cutOff) console.log('  WARNING: at least one reply was cut off by the token limit. Raise SEEDLINGS_MAX_TOKENS.')
    console.log(`  calls a day this allows: ${callsADay === null ? 'unknown' : Math.floor(callsADay)}`)
    if (tier === 'origin' && callsADay !== null && callsADay < PIP_FEWEST_CALLS) console.log('  Set SEEDLINGS_PIP_EFFORT=low.')
    if (charged) { console.log(BALANCE_WARNING); return }
  }
}

if (import.meta.main) {
  const config = loadConfig(process.env)
  const client = openAiClient({ baseUrl: config.baseUrl, apiKey: config.apiKey, userAgent: config.userAgent, jsonMode: config.jsonMode })
  const first = await check(client, config, process.argv[2] === 'inhabitant' ? 'inhabitant' : 'origin')
  if (first.usage.billingSource === 'balance') console.log('\nNot replaying anything: that would be charged to your balance too.')
  else if (!existsSync(config.dbPath)) console.log('\nNo town at', config.dbPath, 'so only the one call was made.')
  else {
    const recorded = newestTurns(config.dbPath)
    if (recorded) await replay(client, config, recorded)
    else console.log('\nThe file at', config.dbPath, 'has no usable record of turns, so only the one call was made.')
  }
}
