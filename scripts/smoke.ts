/**
 * A real model call to see that the key works and what a request costs; then, if there is a town on disk,
 * what its own newest prompts cost on each tier, and how many calls a day that lets each tier make.
 * Run with: npm run smoke (Pip's model for the first call) or npm run smoke -- inhabitant (the inhabitants' model).
 * Nothing it spends is written to the town's ledger, and the town's database is only read.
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

/** The newest turn each tier recorded, read without any chance of writing. */
export function newestTurns(dbPath: string): Partial<Record<Character['tier'], Recorded>> {
  const db = new Database(dbPath, { readonly: true, fileMustExist: true })
  try {
    const sql = (where: string) => `select systemPrompt, userPrompt from turns where kind = 'turn' and ${where} order by id desc limit 1`
    return {
      origin: db.prepare(sql('characterId = ?')).get(PIP_ID) as Recorded | undefined,
      inhabitant: db.prepare(sql('characterId != ?')).get(PIP_ID) as Recorded | undefined,
    }
  } finally {
    db.close()
  }
}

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
  console.log('\nReplaying the newest recorded turn of each tier. Nothing here is written to the ledger.')
  for (const tier of TIERS) {
    const turn = recorded[tier]
    const name = tier === 'origin' ? 'Pip' : 'Inhabitants'
    if (!turn) { console.log(`\n${name}: no recorded turn to replay.`); continue }
    const character = { tier } as Character
    const model = modelFor(character, config)
    const effort = effortFor(character, config)
    const allowances: number[] = []
    const outputs: number[] = []
    let cutOff = false
    for (let i = 0; i < CALLS_PER_TIER; i++) {
      const reply = await client.complete({ model, system: turn.systemPrompt, user: turn.userPrompt, sessionId: 'smoke', maxTokens: config.maxTokens, reasoningEffort: effort })
      if (reply.usage.allowance !== null) allowances.push(reply.usage.allowance)
      outputs.push(reply.usage.outputTokens)
      if (reply.finishReason === 'length') cutOff = true
      if (reply.usage.billingSource === 'balance') {
        console.log('\nWARNING: this request was charged to your balance. Turn Extra Usage off on the Go page before running the town.')
        return
      }
    }
    const allowance = mean(allowances)
    const share = tier === 'origin' ? 1 - config.inhabitantShare : config.inhabitantShare
    const callsADay = allowance ? (config.monthlyAllowance / 30 * share) / allowance : null
    console.log(`\n${name}`)
    console.log(`  model: ${model}, effort: ${effort || '(not sent)'}`)
    console.log(`  mean allowance: ${allowance === null ? 'not reported' : allowance.toFixed(4)}, mean output tokens: ${Math.round(mean(outputs) ?? 0)}`)
    if (cutOff) console.log('  WARNING: at least one reply was cut off by the token limit. Raise SEEDLINGS_MAX_TOKENS.')
    console.log(`  calls a day this allows: ${callsADay === null ? 'unknown' : Math.floor(callsADay)}`)
    if (tier === 'origin' && callsADay !== null && callsADay < PIP_FEWEST_CALLS) console.log('  Set SEEDLINGS_PIP_EFFORT=low.')
  }
}

if (import.meta.main) {
  const config = loadConfig(process.env)
  const client = openAiClient({ baseUrl: config.baseUrl, apiKey: config.apiKey, userAgent: config.userAgent, jsonMode: config.jsonMode })
  await check(client, config, process.argv[2] === 'inhabitant' ? 'inhabitant' : 'origin')
  if (existsSync(config.dbPath)) await replay(client, config, newestTurns(config.dbPath))
  else console.log('\nNo town at', config.dbPath, 'so only the one call was made.')
}
