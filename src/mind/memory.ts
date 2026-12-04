/** What comes to mind, what gets learned, and what fades. */

import type { Memory, SpokenLine, Store } from '../store/store.ts'
import type { ActResult, Observation } from '../world/seam.ts'

const MOOD_THRESHOLD = 0.05
/** Of the memories recalled, this many places always go to the most recent ones. */
const RECENT_PLACES = 2

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? [])

/** Two texts are near the same when they share at least 0.6 of their words; with no such words, only when equal. */
export function nearSame(a: string, b: string): boolean {
  const left = words(a)
  const right = words(b)
  const all = new Set([...left, ...right])
  if (all.size === 0) return a.trim().toLowerCase() === b.trim().toLowerCase()
  let shared = 0
  for (const word of left) if (right.has(word)) shared++
  return shared / all.size >= 0.6
}

/**
 * The lines a bedtime entry looks over: those to or by the one writing come first, then the newest of the rest,
 * so a crowded square cannot push out what was said to them. Returned oldest first.
 */
export function chooseLines(lines: SpokenLine[], characterId: string, max: number): SpokenLine[] {
  const indexed = lines.map((line, index) => ({ line, index, mine: line.speakerId === characterId || line.toId === characterId }))
  const newest = (a: { line: SpokenLine; index: number }, b: { line: SpokenLine; index: number }) => b.line.minute - a.line.minute || b.index - a.index
  const own = indexed.filter((entry) => entry.mine).sort(newest)
  const others = indexed.filter((entry) => !entry.mine).sort(newest)
  return [...own, ...others].slice(0, max).sort((a, b) => a.line.minute - b.line.minute || a.index - b.index).map((entry) => entry.line)
}

/** The memories of one's own that touch the people and places of the day: those matching most of them first, then the strongest, then the newest. */
export function touching(memories: Memory[], day: { people: string[]; places: string[] }, max: number): Memory[] {
  const scored = memories.map((memory) => {
    const text = memory.text.toLowerCase()
    const people = day.people.filter((name) => namesAnyone(memory.text, [name])).length
    const places = day.places.filter((place) => hasWord(text, place.toLowerCase()) || [...words(place)].some((word) => hasWord(text, word))).length
    return { memory, matched: people + places }
  })
  return scored.filter((entry) => entry.matched > 0)
    .sort((a, b) => b.matched - a.matched || b.memory.strength - a.memory.strength || newestFirst(a.memory, b.memory))
    .slice(0, max).map((entry) => entry.memory)
}

const newestFirst = (a: Memory, b: Memory) => b.sinceMinutes - a.sinceMinutes || b.id - a.id

/** A memory that came to mind within this many minutes counts for a quarter, so the same few do not return every turn. */
const REST_MINUTES = 360
const DAY = 1440
const FADE_MINUTES = 5 * DAY
const PROTECTED_MINUTES = 3 * DAY

/** Who spoke to me in the conversation. "You said …" is me, and names nobody. */
function speakers(conversation: string[]): string[] {
  const names = conversation.map((line) => /^(.+?) said\b/.exec(line)?.[1]).filter((name): name is string => !!name && name !== 'You')
  return [...new Set(names)]
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const hasWord = (lower: string, needle: string) => needle !== '' && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(needle)}(?![\\p{L}\\p{N}])`, 'u').test(lower)

/** Whole name, or a word of it with at least three letters, as a whole word in the memory. */
function namesAnyone(text: string, names: string[]): boolean {
  const lower = text.toLowerCase()
  return names.some((name) => {
    const whole = name.toLowerCase()
    return hasWord(lower, whole) || whole.split(/\s+/).some((part) => part.length >= 3 && hasWord(lower, part))
  })
}

/**
 * Picks the memories most likely to matter here, and how many words each shares with the scene.
 * Sharing words counts for most; strength counts on a log scale up to five, so a memory recalled for weeks
 * cannot crowd out everything else; a memory that came to mind in the last six hours gives way unless it
 * names someone who is talking to me; and two places always go to the newest, so new ones get a chance to take hold.
 */
export function recall(memories: Memory[], o: Observation, n: number, now: number): { memory: Memory; shared: number }[] {
  const scene = words([o.room, o.body, ...o.people, ...o.conversation, ...o.notes, ...o.here].join(' '))
  const talking = speakers(o.conversation)
  const scored = memories.map((memory) => {
    let shared = 0
    for (const word of words(memory.text)) if (scene.has(word)) shared++
    const rested = memory.lastRecalledMinutes > 0 && now - memory.lastRecalledMinutes <= REST_MINUTES && !namesAnyone(memory.text, talking)
    const score = (1 + 2 * shared) * (1 + Math.log2(Math.min(5, Math.max(1, memory.strength)))) * (rested ? 0.25 : 1)
    return { memory, shared, score }
  })
  scored.sort((a, b) => b.score - a.score || newestFirst(a.memory, b.memory))

  const reserved = Math.min(RECENT_PLACES, Math.floor(n / 2))
  const picked = scored.slice(0, n - reserved)
  const taken = new Set(picked.map((entry) => entry.memory))
  const recent = scored.filter((entry) => !taken.has(entry.memory)).sort((a, b) => newestFirst(a.memory, b.memory))
  return [...picked, ...recent.slice(0, n - picked.length)].map(({ memory, shared }) => ({ memory, shared }))
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** A belief is learned from how a move turned out. Nothing is learned from a refusal or an unremarkable result. */
export function beliefFor(result: ActResult): { key: string; text: string } | null {
  const label = capital(result.label)
  if (!result.success) return null
  if (result.moodDelta >= MOOD_THRESHOLD) return { key: `${result.label}:lifts`, text: `${label} lifts me.` }
  if (result.moodDelta <= -MOOD_THRESHOLD) return { key: `${result.label}:winds`, text: `${label} winds me up.` }
  return null
}

/**
 * At bedtime, a memory that truly matched since its strength last changed, within the last day, grows stronger (once
 * for each match); any other memory loses a point when five days have passed since the latest of its last match, its
 * beginning and its last change. Counting from the last change rather than from a calendar day means a missed or
 * drifting bedtime neither skips nor doubles a loss. Strength saved above five by stage 3 is brought down to five first.
 * Beyond the cap the weakest go, then the longest unrecalled, and nothing under three days old is touched.
 */
export function tidyMemories(store: Store, characterId: string, now: number, cap: number): void {
  store.clampStrength(characterId)
  const grow: number[] = []
  const fade: number[] = []
  for (const memory of store.memories(characterId)) {
    if (memory.lastMatchedMinutes > now - DAY && memory.lastMatchedMinutes > memory.strengthMinutes) grow.push(memory.id)
    else if (now - Math.max(memory.lastMatchedMinutes, memory.sinceMinutes, memory.strengthMinutes) >= FADE_MINUTES) fade.push(memory.id)
  }
  store.strengthen(grow)
  store.weaken(fade)
  store.stampStrength([...grow, ...fade], now)
  const all = store.memories(characterId)
  const excess = all.length - cap
  if (excess <= 0) return
  const droppable = all.filter((memory) => memory.sinceMinutes <= now - PROTECTED_MINUTES)
  droppable.sort((a, b) => a.strength - b.strength || a.lastRecalledMinutes - b.lastRecalledMinutes || a.sinceMinutes - b.sinceMinutes)
  store.dropMemories(droppable.slice(0, excess).map((memory) => memory.id))
}
