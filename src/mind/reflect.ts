/** Looking back: the diary entry, and what the stretch just lived leaves behind in memory. */

import type { Memory, MemoryKind, MindItem, MindKind, SpokenLine, TurnRow } from '../store/store.ts'
import { clockOf } from '../world/clock.ts'
import type { ActResult } from '../world/seam.ts'
import { MEMORY_KINDS, MEMORY_MAX, isRecord, line, readJson } from './decision.ts'
import type { Decision } from './decision.ts'
import { whoYouAre } from './prompt.ts'
import type { Sheet } from './sheet.ts'

export type Reflection = {
  diary: string
  memories: { text: string; kind: MemoryKind }[]
  mind: { kind: MindKind; text: string }[]
  done: number[]
  /** ids of things on the mind that are still so, and so are kept */
  still: number[]
  /** ids of memories now said better or no longer true; only read at bedtime */
  replaced: number[]
}

const MIND_KINDS: MindKind[] = ['want', 'worry', 'question', 'promise']
const MAX_ITEMS = 3
const MAX_BEDTIME_MEMORIES = 5
const DIARY_MAX = 700

export function shouldReflect(i: {
  minutesSinceLast: number
  turnsSinceLast: number
  buildingFinished: boolean
  goingToSleep: boolean
  /** false for a mind that writes only at the end of its day */
  everyFewHours: boolean
}): boolean {
  if (i.goingToSleep) return i.turnsSinceLast >= 1
  if (!i.everyFewHours) return false
  if (i.buildingFinished) return true
  return i.minutesSinceLast >= 240 && i.turnsSinceLast >= 3
}

/** What a turn's moves came to; empty when the saved results cannot be read. */
export const resultsOf = (turn: TurnRow): ActResult[] => (readJson(`{"r":${turn.results}}`) as { r?: ActResult[] } | null)?.r ?? []

function describeTurn(turn: TurnRow): string {
  const decision = readJson(turn.decision) as Partial<Decision> | null
  const results = resultsOf(turn)
  const did = results.map((result) => (result.success ? result.label : `${result.label} (it did not work)`)).join(', then ')
  const happened = results.map((result) => result.message).join(' ')
  return `- ${clockOf(turn.worldMinutes).label} — you thought: ${decision?.consider || 'nothing in particular'} — you did: ${did || 'nothing'} — what happened: ${happened || 'nothing'}`
}

/** How a line reads to the one writing. */
function lineWords(l: SpokenLine, characterId: string, names: Record<string, string>): string {
  const who = l.speakerId === characterId ? 'You' : l.speaker
  const toName = l.toId === characterId ? 'you' : l.toId ? names[l.toId] : undefined
  return `- ${who} said${toName ? ` to ${toName}` : ''}: "${l.text}"`
}

export function reflectionPrompt(i: {
  sheet: Sheet
  clock: string
  turns: TurnRow[]
  /** what was done earlier in the day beyond the turns shown, and how often */
  earlier: Record<string, number>
  open: MindItem[]
  lines: SpokenLine[]
  known: Memory[]
  characterId: string
  /** id to name, for naming whom a line was said to; speakers in the lines fill any gap */
  names?: Record<string, string>
  endOfDay: boolean
}): { system: string; user: string } {
  const bedtimeReply = i.endOfDay ? ', "replaced": [ids of memories listed below that are now said better or no longer true]' : ''
  const keeping = i.endOfDay
    ? `\nKeep what the day meant and what you now know about people. Do not repeat a promise you have already noted. If a memory listed below is now said better or is no longer true, put its id in "replaced".`
    : ''
  const system = `${whoYouAre(i.sheet)}

You keep a diary. Nobody reads it but you. Write as yourself, in the first person, plainly: what happened and how it sat with you. Do not list every action. Do not explain who you are.

RESPOND WITH JSON ONLY:
{"diary": "the entry, eighty words at most", "memories": [{"text": "something worth keeping, in your own words", "kind": "person|work|fact|moment"}], "mind": [{"kind": "want|worry|question|promise", "text": "something now on your mind"}], "done": [ids of things on your mind that are settled now], "still": [ids of things on your mind that you still want kept]${bedtimeReply}}
At most ${i.endOfDay ? MAX_BEDTIME_MEMORIES : MAX_ITEMS} memories and three new things on your mind. Any of the lists may be empty. Things on your mind that you do not name in "still" are let go after five days.${keeping}`

  const earlier = Object.entries(i.earlier).map(([label, count]) => `${label} (${count})`).join(', ')
  const sections = [
    `THE TIME: ${i.clock}.`,
    `SINCE YOU LAST WROTE:\n${i.turns.map(describeTurn).join('\n')}`,
  ]
  if (earlier) sections.push(`Earlier in the day you also did: ${earlier}.`)
  if (i.open.length) sections.push(`ON YOUR MIND:\n${i.open.map((item) => `- [${item.id}] ${item.kind}: ${item.text}`).join('\n')}`)
  if (i.endOfDay && i.lines.length) {
    const names = { ...Object.fromEntries(i.lines.map((l) => [l.speakerId, l.speaker])), ...i.names }
    sections.push(`WHAT WAS SAID TODAY:\n${i.lines.map((l) => lineWords(l, i.characterId, names)).join('\n')}`)
  }
  if (i.endOfDay && i.known.length) sections.push(`WHAT YOU ALREADY KNOW:\n${i.known.map((m) => `- [${m.id}] ${m.kind}: ${m.text}`).join('\n')}`)
  sections.push(i.endOfDay ? 'The day is ending. Write about the whole day. JSON only.' : 'Write the entry for this stretch of the day. JSON only.')
  return { system, user: sections.join('\n\n') }
}

const ids = (value: unknown): number[] => (Array.isArray(value) ? value : []).filter((id): id is number => Number.isInteger(id))

/** Null when the reply has no diary text. */
export function readReflection(text: string, endOfDay: boolean): Reflection | null {
  const answer = readJson(text)
  if (!isRecord(answer) || typeof answer.diary !== 'string') return null
  const diary = answer.diary.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, DIARY_MAX)
  if (diary === '') return null

  const memories: Reflection['memories'] = []
  for (const item of Array.isArray(answer.memories) ? answer.memories : []) {
    if (!isRecord(item) || line(item.text, MEMORY_MAX) === '') continue
    const kind = MEMORY_KINDS.find((k) => k === item.kind)
    if (kind && memories.length < (endOfDay ? MAX_BEDTIME_MEMORIES : MAX_ITEMS)) memories.push({ text: line(item.text, MEMORY_MAX), kind })
  }
  const mind: Reflection['mind'] = []
  for (const item of Array.isArray(answer.mind) ? answer.mind : []) {
    if (!isRecord(item) || line(item.text) === '') continue
    const kind = MIND_KINDS.find((k) => k === item.kind)
    if (kind && mind.length < MAX_ITEMS) mind.push({ kind, text: line(item.text) })
  }
  return { diary, memories, mind, done: ids(answer.done), still: ids(answer.still), replaced: endOfDay ? ids(answer.replaced) : [] }
}
