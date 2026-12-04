/** One full turn of a mind: see, decide, act, record. And the reflection that writes the diary. */

import type { BudgetKeeper } from '../budget/keeper.ts'
import { noticedBy } from '../facilities/contract.ts'
import type { FacilityServices } from '../facilities/contract.ts'
import type { Config } from '../config.ts'
import { WAIT, readDecision, readJson } from '../mind/decision.ts'
import type { Decision } from '../mind/decision.ts'
import { beliefFor, chooseLines, nearSame, recall, tidyMemories, touching } from '../mind/memory.ts'
import { systemPrompt, whatISee } from '../mind/prompt.ts'
import { readReflection, reflectionPrompt, resultsOf } from '../mind/reflect.ts'
import { MINDS, effortFor, modelFor, sheetFor } from '../mind/tiers.ts'
import { ModelError } from '../model/client.ts'
import type { ModelClient, ModelReply } from '../model/client.ts'
import type { Act, World } from '../shared/types.ts'
import type { SpokenLine, Store } from '../store/store.ts'
import { clockOf } from '../world/clock.ts'
import { markRead } from '../world/talk.ts'
import { actAny, manifest, observe } from '../world/seam.ts'
import type { ActResult, Observation } from '../world/seam.ts'
import { character } from '../world/world.ts'

export type TownDeps = {
  world: World
  store: Store
  model: ModelClient
  budget: BudgetKeeper
  config: Config
  now: () => number
  /** what facilities may use */
  services: FacilityServices
  /** true once the town has been asked to stop; no further model call is then made */
  stopping?: () => boolean
}
export type TurnOutcome = {
  turnId: number
  results: ActResult[]
  wentToSleep: boolean
  finishedBuilding: boolean
  /** who heard what was said */
  heardBy: string[]
  /** who was spoken to by name, so they can answer sooner */
  addressed: string | null
  /** a character brought to life by this turn */
  created: string | null
}

const DAY_MINUTES = 1440
/** A reflection looks back over at most this many turns, so its prompt cannot grow without bound. */
const REFLECTION_TURNS = 12
/** At most this many things stay on a mind; the oldest are let go. */
const MIND_CAP = 12
const CALL_FLAG = 'last_call_at'
const reflectedFlag = (characterId: string) => `reflected:${characterId}`
/** The world minute of the last bedtime entry that was read; the next one looks at what was said since. */
const bedtimeFlag = (characterId: string) => `bedtime:${characterId}`
/** Lines a bedtime entry looks over, and memories it is shown. */
const BEDTIME_LINES = 60
const KNOWN_SHOWN = 20
/** A thing on the mind lapses this many minutes after it was last kept or said again. */
const MIND_LAPSE = 5 * DAY_MINUTES

/** The last turn a reflection has already looked at, whether or not it produced a diary entry. */
function reflectedUpTo(store: Store, characterId: string): number {
  const last = store.diary(characterId, 1)[0]
  return Math.max(last?.toTurn ?? 0, Number(store.getFlag(reflectedFlag(characterId)) ?? 0))
}

/** How many turns have happened that no reflection has looked at yet. */
export function turnsSinceReflection(store: Store, characterId: string): number {
  return store.turnsBetween(characterId, reflectedUpTo(store, characterId) + 1, store.lastTurnId(characterId)).length
}

/** A reply cut off by the token limit cannot be used, and asking again would only cut it off again. */
function refuseIfCutOff(reply: ModelReply): void {
  if (reply.finishReason !== 'length') return
  throw new ModelError('The model ran out of room before it finished answering. Raise SEEDLINGS_MAX_TOKENS.')
}

/** How many of the character's latest moves it is told about. */
const DID_SHOWN = 4
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The last few moves this character made, oldest first, queued ones included, with why any did not work. */
export function justDid(store: Store, characterId: string): string[] {
  const results = store.recentTurns(characterId, DID_SHOWN).reverse()
    .flatMap((turn) => JSON.parse(turn.results) as ActResult[])
  return results.slice(-DID_SHOWN).map((r) => r.success ? `${sentence(r.label)}: ${r.message}` : `${sentence(r.label)}, which did not work: ${r.message}`)
}

const finishedCount = (world: World) => world.buildings.filter((b) => b.workLeft === 0).length

type Performed = { result: ActResult; wentToSleep: boolean; finishedBuilding: boolean }

/** Acts one move and applies what it teaches, to the actor and to anyone the move reached. */
async function perform(deps: TownDeps, characterId: string, move: Act): Promise<Performed> {
  const { world, store } = deps
  const c = character(world, characterId)
  const wasAsleep = c.asleep
  const finishedBefore = finishedCount(world)
  const result = await actAny(world, characterId, move, deps.services)
  const belief = beliefFor(result)
  if (belief) store.bumpBelief(characterId, belief.key, belief.text, world.minutes)
  for (const left of result.leaves) store.addMemory({ ...left, sinceMinutes: world.minutes })
  // Every line said aloud is recorded here once, whether it came from a first move or a queued one.
  if (result.spoken) store.addLine({ speakerId: characterId, speaker: c.name, toId: result.spoken.toId, hearers: result.spoken.hearers, text: result.spoken.text, place: result.spoken.place, minute: world.minutes, realTs: deps.now() })
  return {
    result,
    wentToSleep: !wasAsleep && c.asleep,
    finishedBuilding: result.success && finishedCount(world) > finishedBefore,
  }
}

/** Throws ModelError when the model cannot be reached; nothing is recorded in that case. */
export async function runTurn(deps: TownDeps, characterId: string): Promise<TurnOutcome> {
  const { world, store, model, budget, config } = deps
  const c = character(world, characterId)

  const mind = MINDS[c.tier]
  const modelName = modelFor(c, config)
  const observation = observe(world, characterId)
  const recalled = recall(store.memories(characterId), observation, mind.memoriesRecalled, world.minutes)
  const system = systemPrompt(manifest(c.tier), observation, sheetFor(c))
  const did = justDid(store, characterId)
  const user = whatISee(observation, recalled.map((r) => r.memory), store.beliefs(characterId).filter((belief) => !belief.key.endsWith(':wrong')), store.openMindItems(characterId).slice(0, mind.mindShown), did)

  // Written before asking: if the database cannot be written, the model is never called,
  // so no request can go unrecorded.
  store.setFlag(CALL_FLAG, String(deps.now()))

  const replies: ModelReply[] = []
  let decision: Decision | null = null
  for (let attempt = 0; attempt < 2 && !decision; attempt++) {
    // The first reply may have used up the budget, or been charged to balance: then there is no second ask.
    if (attempt > 0 && (deps.stopping?.() || !budget.status(mind.pool).canThink)) break
    const reply = await model.complete({ model: modelName, system, user, sessionId: characterId, maxTokens: config.maxTokens, reasoningEffort: effortFor(c, config) })
    budget.record(characterId, reply.usage)
    refuseIfCutOff(reply)
    replies.push(reply)
    decision = readDecision(reply.text)
  }
  decision ??= WAIT
  // The thread has now been seen, and what facilities nearby showed; both stay new only if the model could not be asked.
  markRead(c)
  noticedBy(world, c)

  store.touchMemories(recalled.map((r) => r.memory.id), world.minutes)
  store.matchMemories(recalled.filter((r) => r.shared >= 2).map((r) => r.memory.id), world.minutes)
  const [first, ...rest] = decision.moves
  const done = await perform(deps, characterId, first)
  c.queue = done.result.success ? rest : []
  if (decision.remember) {
    store.addMemory({ characterId, text: decision.remember.text, kind: decision.remember.kind, sinceMinutes: world.minutes })
  }

  const turnId = store.addTurn({
    characterId,
    kind: 'turn',
    realTs: deps.now(),
    worldMinutes: world.minutes,
    observation: JSON.stringify({ ...observation, did }),
    systemPrompt: system,
    userPrompt: user,
    rawReply: replies.map((reply) => reply.text).join('\n---\n'),
    decision: JSON.stringify(decision),
    results: JSON.stringify([done.result]),
    model: modelName,
    allowance: replies.reduce((sum, reply) => sum + (reply.usage.allowance ?? 0), 0),
    inputTokens: replies.reduce((sum, reply) => sum + reply.usage.inputTokens, 0),
    outputTokens: replies.reduce((sum, reply) => sum + reply.usage.outputTokens, 0),
  })
  c.queueTurn = turnId
  store.saveWorld(world)
  return outcomeOf(turnId, done)
}

const outcomeOf = (turnId: number, done: Performed): TurnOutcome => ({
  turnId,
  results: [done.result],
  wentToSleep: done.wentToSleep,
  finishedBuilding: done.finishedBuilding,
  heardBy: done.result.heardBy,
  addressed: done.result.addressed,
  created: done.result.created,
})

/** Acts the next move left over from the last decision, with no model call. Null when there is none. */
export async function performQueued(deps: TownDeps, characterId: string): Promise<TurnOutcome | null> {
  const { world, store } = deps
  const c = character(world, characterId)
  const move = c.queue.shift()
  if (!move) return null

  const done = await perform(deps, characterId, move)
  if (!done.result.success) c.queue = []
  const turn = store.getTurn(c.queueTurn)
  if (turn) {
    const results = JSON.parse(turn.results) as ActResult[]
    store.setTurnResults(turn.id, JSON.stringify([...results, done.result]))
  }
  store.saveWorld(world)
  return outcomeOf(c.queueTurn, done)
}

/** Near enough to talk to: in arm's reach or a few steps away. */
const NEAR = /^[^,]+, (in arm's reach|a few steps away)/

/**
 * The people and places of the day: everyone spoken to or by, everyone who was near on a turn, and the places of the
 * lines and of what was done (what was seen on a board, in a café or on a picture is not a place). Whoever is writing is left out.
 */
function dayOf(store: Store, characterId: string, lines: SpokenLine[], names: Record<string, string>, from: number): { people: string[]; places: string[] } {
  const people = new Set<string>()
  const places = new Set<string>()
  for (const l of lines) {
    for (const id of [l.speakerId, l.toId]) if (id && id !== characterId && names[id]) people.add(names[id])
    if (l.place) places.add(l.place)
  }
  for (const turn of store.turnsSince(characterId, from)) {
    const seen = readJson(turn.observation) as Partial<Observation> | null
    for (const person of seen?.people ?? []) if (NEAR.test(person)) people.add(person.slice(0, person.indexOf(',')))
    const decision = readJson(turn.decision) as Partial<Decision> | null
    for (const move of decision?.moves ?? []) if (typeof move.params?.target === 'string') places.add(move.params.target)
  }
  const own = names[characterId]?.toLowerCase()
  return { people: [...people].filter((name) => name.toLowerCase() !== own), places: [...places] }
}

/** Writes a diary entry about the turns since the last one. Null when there is nothing new or the reply is unreadable. */
export async function runReflection(deps: TownDeps, characterId: string, endOfDay: boolean): Promise<number | null> {
  const { world, store, model, budget, config } = deps
  const c = character(world, characterId)
  const mind = MINDS[c.tier]
  const modelName = modelFor(c, config)
  if (!budget.status(mind.pool).canThink) return null
  const unseen = store.turnsBetween(characterId, reflectedUpTo(store, characterId) + 1, store.lastTurnId(characterId))
  if (unseen.length === 0) return null
  const turns = unseen.slice(-REFLECTION_TURNS)

  const open = store.openMindItems(characterId)
  const lastBedtime = Number(store.getFlag(bedtimeFlag(characterId)) ?? NaN)
  const dayFrom = Number.isNaN(lastBedtime) ? world.minutes - DAY_MINUTES : lastBedtime
  const names = Object.fromEntries(world.characters.map((other) => [other.id, other.name]))
  const allLines = endOfDay ? store.linesOf(characterId, dayFrom) : []
  const lines = chooseLines(allLines, characterId, BEDTIME_LINES)
  // What the day held beyond the twelve turns shown, counted even if an earlier entry already saw it.
  const earlier: Record<string, number> = {}
  const shownIds = new Set(turns.map((turn) => turn.id))
  if (endOfDay) {
    for (const turn of store.turnsSince(characterId, dayFrom).filter((turn) => !shownIds.has(turn.id))) {
      for (const result of resultsOf(turn)) if (result.success) earlier[result.label] = (earlier[result.label] ?? 0) + 1
    }
  }
  const known = endOfDay ? touching(store.memories(characterId), dayOf(store, characterId, allLines, names, dayFrom), KNOWN_SHOWN) : []
  store.setFlag(CALL_FLAG, String(deps.now()))
  const prompt = reflectionPrompt({ sheet: sheetFor(c), clock: clockOf(world.minutes).label, turns, earlier, open, lines, known, characterId, names, endOfDay })
  const reply = await model.complete({ model: modelName, system: prompt.system, user: prompt.user, sessionId: characterId, maxTokens: config.maxTokens, reasoningEffort: effortFor(c, config) })
  budget.record(characterId, reply.usage)
  refuseIfCutOff(reply)
  const reflection = readReflection(reply.text, endOfDay)
  store.addTurn({
    characterId,
    kind: 'reflection',
    realTs: deps.now(),
    worldMinutes: world.minutes,
    observation: '{}',
    systemPrompt: prompt.system,
    userPrompt: prompt.user,
    rawReply: reply.text,
    decision: JSON.stringify(reflection),
    results: '[]',
    model: modelName,
    allowance: reply.usage.allowance ?? 0,
    inputTokens: reply.usage.inputTokens,
    outputTokens: reply.usage.outputTokens,
  })
  // These turns have been looked at, even if the reply could not be read: they are not asked about again.
  store.setFlag(reflectedFlag(characterId), String(turns[turns.length - 1].id))
  if (!reflection) return null

  const diaryId = store.addDiary({
    characterId,
    worldMinutes: world.minutes,
    text: reflection.diary,
    fromTurn: turns[0].id,
    toTurn: turns[turns.length - 1].id,
  })
  for (const memory of reflection.memories) store.addMemory({ characterId, ...memory, sinceMinutes: world.minutes })
  if (endOfDay) store.dropMemories(reflection.replaced.filter((id) => known.some((memory) => memory.id === id)))

  const shown = (ids: number[]) => ids.filter((id) => open.some((item) => item.id === id))
  const done = shown(reflection.done)
  store.closeMindItems(done)
  for (const id of shown(reflection.still).filter((id) => !done.includes(id))) {
    store.keepMindItem(id, open.find((item) => item.id === id)!.text, world.minutes)
  }
  for (const item of reflection.mind) {
    const same = store.openMindItems(characterId).find((old) => nearSame(old.text, item.text))
    if (same) store.keepMindItem(same.id, item.text, world.minutes)
    else store.addMindItem({ characterId, ...item, sinceMinutes: world.minutes })
  }
  const lapsed = store.openMindItems(characterId).filter((item) => item.keptMinutes != null && item.keptMinutes <= world.minutes - MIND_LAPSE)
  store.closeMindItems(lapsed.map((item) => item.id))
  store.closeMindItems(store.openMindItems(characterId).slice(MIND_CAP).map((item) => item.id))

  if (endOfDay) {
    store.setFlag(bedtimeFlag(characterId), String(world.minutes))
    tidyMemories(store, characterId, world.minutes, mind.memoryCap)
    store.fadeBeliefs(characterId, world.minutes - DAY_MINUTES)
  }
  return diaryId
}
