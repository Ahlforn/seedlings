/**
 * Settling a town saved by stage 3, once: finding what refused moves left behind (beliefs that something keeps
 * going wrong, and talk of a failing voice), removing it, and condensing the speech every hearer kept word for
 * word into a few lasting memories. Only scripts/settle.ts uses this; the town never does.
 */

import { MEMORY_KINDS, MEMORY_MAX, isRecord, line, readJson } from '../mind/decision.ts'
import { whoYouAre } from '../mind/prompt.ts'
import { effortFor, modelFor, sheetFor } from '../mind/tiers.ts'
import type { ModelReply } from '../model/client.ts'
import type { MemoryKind, Sheet, World } from '../shared/types.ts'
import type { Memory, Store } from '../store/store.ts'
import { character } from '../world/world.ts'
import { HEARTBEAT_FLAG } from './scheduler.ts'
import type { TownDeps } from './turn.ts'

/** One thing that would be removed. The id is what --keep names to spare it. */
export type Found = { id: string; characterId: string; what: 'belief' | 'memory' | 'on the mind' | 'note'; text: string }
export type SettleDeps = Pick<TownDeps, 'store' | 'world' | 'model' | 'budget' | 'config' | 'now'>

/** The newest raw lines a character's condensing is shown, so that its prompt has a bound. */
const RAW_SHOWN = 150
const KEPT_MAX = 10
/** A town that stepped this recently may still be running. */
const RUNNING_MS = 10 * 60_000

/** A line heard and kept word for word, as stage 3 copied speech into every hearer's memory. */
export const isRawSpeech = (text: string) => /^.+ said( to me)?: "/.test(text)

// Any mention of a voice counts. A few only mention one ("I want his voice, not his shrug"), so the list is read
// and those are spared by id. Other words for speech count only near a word for failing.
const VOICE = /\bvoice(s|less)?\b/i
const SPEECH = String.raw`(?:speak\w*|spoke|spoken|speech|words?|out loud|aloud)`
const FAILING = String.raw`(?:fail\w*|slip\w*|cut (?:off|out)|cuts out|break(?:s|ing)?|broke|broken|astray|go(?:es)? wrong|went wrong|can't|cannot)`
/** a, then b at most three words on, in the same sentence */
const near = (a: string, b: string) => new RegExp(String.raw`\b${a}(?:[^\w.;!?—]+\w+){0,3}?[^\w.;!?—]+${b}\b`, 'i')
// Hands stand in for a voice in the saved town: "speaks by hands", "hands over words", "kept with hands, not words".
const HANDS = [/\b(speaks?|talks?) (by|with) (\w+ )?hands\b/i, /\bhands,? (over|not|instead of) words\b/i]
const VOICE_TALK = [VOICE, near(SPEECH, FAILING), near(FAILING, SPEECH), ...HANDS]

export const isVoiceTalk = (text: string) => VOICE_TALK.some((words) => words.test(text))

/** Everything that would be removed, each character's in turn, then the notes on the ground. Changes nothing. */
export function findVoiceTalk(store: Store, world: World): Found[] {
  const found: Found[] = []
  for (const c of world.characters) {
    for (const belief of store.beliefs(c.id)) {
      if (belief.key.endsWith(':wrong')) found.push({ id: `b:${c.id}:${belief.key}`, characterId: c.id, what: 'belief', text: belief.text })
    }
    // Raw speech is not listed: it is condensed, and the condensing leaves voice talk out.
    for (const memory of store.memories(c.id)) {
      if (!isRawSpeech(memory.text) && isVoiceTalk(memory.text)) found.push({ id: `m${memory.id}`, characterId: c.id, what: 'memory', text: memory.text })
    }
    for (const item of store.openMindItems(c.id)) {
      if (isVoiceTalk(item.text)) found.push({ id: `i${item.id}`, characterId: c.id, what: 'on the mind', text: item.text })
    }
  }
  // A note names its writer; one who has since gone is listed under the name.
  for (const note of world.notes) {
    const by = world.characters.find((c) => c.name === note.by)?.id ?? note.by
    if (isVoiceTalk(note.text)) found.push({ id: note.id, characterId: by, what: 'note', text: note.text })
  }
  return found
}

/** Removes what was found, except what is kept, all at once. Things on the mind are let go rather than deleted. */
export function removeFound(store: Store, world: World, found: Found[], keep: string[]): void {
  const gone = found.filter((f) => !keep.includes(f.id))
  const notes = new Set(gone.filter((f) => f.what === 'note').map((f) => f.id))
  const left = world.notes.filter((note) => !notes.has(note.id))
  const number = (f: Found) => Number(f.id.slice(1))
  store.together(() => {
    for (const f of gone.filter((f) => f.what === 'belief')) store.dropBelief(f.characterId, f.id.slice(`b:${f.characterId}:`.length))
    store.dropMemories(gone.filter((f) => f.what === 'memory').map(number))
    store.closeMindItems(gone.filter((f) => f.what === 'on the mind').map(number))
    store.saveWorld({ ...world, notes: left })
  })
  world.notes = left
}

function condensePrompt(sheet: Sheet, heard: Memory[]): { system: string; user: string } {
  const system = `${whoYouAre(sheet)}

These are things you heard people say, kept word for word. Nobody keeps every word. Write at most ten things worth keeping about the people and the place, in your own words: who they are, what they care about, what passed between you. Leave out any talk of a failing voice.

RESPOND WITH JSON ONLY:
{"memories": [{"text": "something worth keeping, in your own words", "kind": "person|work|fact|moment"}]}`
  return { system, user: `WHAT YOU HEARD:\n${heard.map((memory) => `- ${memory.text}`).join('\n')}\n\nWhat is worth keeping? JSON only.` }
}

function readCondensed(text: string): { text: string; kind: MemoryKind }[] {
  const answer = readJson(text)
  if (!isRecord(answer) || !Array.isArray(answer.memories)) return []
  const memories: { text: string; kind: MemoryKind }[] = []
  for (const item of answer.memories) {
    if (!isRecord(item) || line(item.text, MEMORY_MAX) === '') continue
    if (memories.length < KEPT_MAX) memories.push({ text: line(item.text, MEMORY_MAX), kind: MEMORY_KINDS.find((k) => k === item.kind) ?? 'moment' })
  }
  return memories
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Turns a character's newest raw speech, up to 150 lines, into at most ten lasting memories with one call, on the
 * character's own tier. The new ones are added and the lines shown dropped together, and only when the answer could
 * be read: otherwise the memories are left as they are and it can be run again. An answer that keeps nothing counts
 * as unreadable, since it would lose every line. Older lines are left for the next run. Once a call has been charged
 * to the balance, nothing more is asked.
 */
export async function condense(deps: SettleDeps, characterId: string): Promise<{ raw: number; kept: number; left: number } | { failed: string }> {
  const { store, world, model, budget, config } = deps
  const c = character(world, characterId)
  const raw = store.memories(characterId).filter((memory) => isRawSpeech(memory.text))
  if (raw.length === 0) return { raw: 0, kept: 0, left: 0 }
  if (budget.status().reason === 'charged_to_balance') {
    return { failed: 'Not asked: a call was charged to your balance, so no more calls are made. Turn Extra Usage off on the Go page and clear the halt as the README says, then run again without --apply to read the list, and --apply again with the same --keep.' }
  }

  const shown = raw.slice(-RAW_SHOWN)
  const prompt = condensePrompt(sheetFor(c), shown)
  let reply: ModelReply
  try {
    reply = await model.complete({ model: modelFor(c, config), system: prompt.system, user: prompt.user, sessionId: characterId, maxTokens: config.maxTokens, reasoningEffort: effortFor(c, config) })
  } catch (error) {
    return { failed: message(error) }
  }
  budget.record(characterId, reply.usage)
  if (reply.finishReason === 'length') return { failed: 'The model ran out of room before it finished answering. Raise SEEDLINGS_MAX_TOKENS.' }
  const memories = readCondensed(reply.text)
  if (memories.length === 0) return { failed: 'The answer held no memory that could be read.' }

  store.together(() => {
    for (const memory of memories) store.addMemory({ characterId, ...memory, sinceMinutes: world.minutes })
    store.dropMemories(shown.map((memory) => memory.id))
  })
  return { raw: shown.length, kept: memories.length, left: raw.length - shown.length }
}

/** True while the town has stepped in the last ten minutes. A heartbeat more than ten minutes ahead of now is stale too. */
export function stillRunning(store: Store, now: number): boolean {
  const beat = store.getFlag(HEARTBEAT_FLAG)
  return beat !== null && Math.abs(now - Number(beat)) < RUNNING_MS
}
