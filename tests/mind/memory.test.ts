import { createWorld, PIP_ID } from '../../src/world/world.ts'
import { observe } from '../../src/world/seam.ts'
import Database from 'better-sqlite3'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../../src/store/store.ts'
import { recall, beliefFor, tidyMemories, touching } from '../../src/mind/memory.ts'

const DAY = 1440
const mem = (id: number, text: string, strength = 1, since = 0) =>
  ({ id, characterId: 'pip', text, kind: 'fact' as const, strength, recalled: 0, sinceMinutes: since, lastRecalledMinutes: 0, lastMatchedMinutes: 0, strengthMinutes: 0, key: null })

test('recall prefers memories that share words with what is in front of Pip', () => {
  const o = { ...observe(createWorld(1), PIP_ID), room: 'the pond, a few steps away' }
  const got = recall([mem(1, 'the sky was grey'), mem(2, 'the pond is cold'), mem(3, 'strong one', 3)], o, 2, 9999).map(r => r.memory)
  expect(got.map(m => m.id)).toEqual([2, 3])     // the relevant one first, then the newest of the rest
})
test('beliefs come from how a move turned out', () => {
  const r = { success: true, message: '', moodDelta: 0.2, minutes: 1, label: 'eating at the berry bush', heardBy: [], addressed: null, leaves: [], created: null, spoken: null }
  expect(beliefFor(r)).toEqual({ key: 'eating at the berry bush:lifts', text: 'Eating at the berry bush lifts me.' })
  expect(beliefFor({ ...r, success: false, moodDelta: -0.05 })).toBeNull()
  expect(beliefFor({ ...r, moodDelta: 0.03 })).toBeNull()
})
test('tidying strengthens what was recalled and drops the weakest beyond the cap', () => {
  const s = openStore(':memory:')
  const ids = [0, 1, 2, 3, 4].map(i => s.addMemory({ characterId: 'pip', text: `m${i}`, kind: 'fact', sinceMinutes: i }))
  s.matchMemories([ids[0]], 9900)
  tidyMemories(s, 'pip', 10000, 3)
  const left = s.memories('pip')
  expect(left.map(m => m.id)).toEqual([ids[0], ids[3], ids[4]])
  expect(left[0].strength).toBe(2)
})

// Final review C1: recall must not lock onto a few old, much-recalled memories.
test('a strongly relevant weak memory beats a strong irrelevant one', () => {
  const o = { ...observe(createWorld(1), PIP_ID), room: 'the pond, the berry bush and the hollow tree', recentEvents: [] }
  const got = recall([mem(1, 'something else entirely', 48), mem(2, 'hollow tree by the pond has berry stains')], o, 1, 9999).map(r => r.memory)
  expect(got.map(m => m.id)).toEqual([2])
})
test('new memories still surface when old ones have been recalled for weeks', () => {
  const o = { ...observe(createWorld(1), PIP_ID), room: 'nothing much', recentEvents: [] }
  const old = [1, 2, 3, 4, 5].map(i => mem(i, `old habit number ${i}`, 48, i))
  const got = recall([...old, mem(6, 'a stranger waved today', 1, 9000), mem(7, 'the fence fell over', 1, 9500)], o, 5, 9999).map(r => r.memory)
  expect(got.map(m => m.id)).toContain(6)
  expect(got.map(m => m.id)).toContain(7)
  expect(got).toHaveLength(5)
})

test('a memory about someone who is around comes to mind', () => {
  const o = { ...observe(createWorld(1), PIP_ID), people: ['Bramble, a few steps away, idle'] }
  const got = recall([mem(1, 'the sky was grey'), mem(2, 'Bramble hums when building'), mem(3, 'cold water')], o, 1, 9999).map(r => r.memory)
  expect(got.map(m => m.id)).toEqual([2])
})
test('the conversation and notes nearby bring memories to mind too', () => {
  const o = { ...observe(createWorld(1), PIP_ID), conversation: ['Mo said: "the lantern is lovely"'], notes: ['A note at the pond from Mo: "fishing tomorrow"'] }
  const got = recall([mem(1, 'the sky was grey'), mem(2, 'my lantern'), mem(3, 'fishing is boring'), mem(4, 'quiet day')], o, 3, 9999).map(r => r.memory)
  expect(got.slice(0, 2).map(m => m.id).sort()).toEqual([2, 3])   // the third place goes to the newest
})

test('a memory that just came to mind gives way, but is not shut out', () => {
  const o = { ...observe(createWorld(1), PIP_ID), room: 'the pond', recentEvents: [], people: [] }
  const rested = mem(1, 'the pond is cold', 3, 0); const tired = { ...mem(2, 'the pond is deep', 5, 0), lastRecalledMinutes: 1000 }
  expect(recall([rested, tired], o, 1, 1100).map((r) => r.memory.id)).toEqual([1])      // within six hours: a quarter
  expect(recall([rested, tired], o, 1, 1000 + 361).map((r) => r.memory.id)).toEqual([2])
  expect(recall([tired], o, 4, 1100)).toHaveLength(1)
})
test('a memory naming someone in the conversation does not rest', () => {
  const o = { ...observe(createWorld(1), PIP_ID), room: '', recentEvents: [], people: ['Mo, in arm\'s reach, idle'], conversation: ['Mo said to you: "Hello"'] }
  const mo = { ...mem(1, 'Mo hums when building', 2, 0), lastRecalledMinutes: 1000 }
  expect(recall([mo, mem(2, 'grey sky', 1, 0)], o, 1, 1001)[0].memory.id).toBe(1)
})
test('what the character itself said names nobody as speaker', () => {
  const o = { ...observe(createWorld(1), PIP_ID), room: '', recentEvents: [], people: [], conversation: ['You said to Mo: "Hello"'] }
  const mo = { ...mem(1, 'Mo hums when building', 2, 0), lastRecalledMinutes: 1000 }
  const other = mem(2, 'grey sky', 2, 0)
  expect(recall([mo, other], o, 1, 1001)[0].memory.id).toBe(2)
})
test('the shared count is returned', () => {
  const o = { ...observe(createWorld(1), PIP_ID), room: 'the pond, a cold place', recentEvents: [], people: [] }
  expect(recall([mem(1, 'the pond is cold', 1, 0)], o, 1, 9999)[0].shared).toBe(2)
})
test("the town's events no longer bring memories to mind", () => {
  const o = { ...observe(createWorld(1), PIP_ID), room: '', recentEvents: ['Erin looked at the lantern'] }
  expect(recall([mem(1, 'my lantern', 1, 0), mem(2, 'strong one', 3, 0)], o, 1, 9999)[0].memory.id).toBe(2)
})
/** A store on disk, with a second handle for writing rows the way stage 3 left them. */
const diskStore = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'seedlings-')), 't.db')
  const s = openStore(path); const raw = new Database(path)
  return { s, raw, close: () => raw.close() }
}
const add = (s: ReturnType<typeof openStore>, since: number, strength = 1) => {
  const id = s.addMemory({ characterId: 'pip', text: 'm', kind: 'fact', sinceMinutes: since })
  for (let k = 1; k < strength; k++) s.strengthen([id])
  return id
}
const strengthOf = (s: ReturnType<typeof openStore>, id: number) => s.memories('pip').find((m) => m.id === id)!.strength

test('strength grows with a true match, once for each match, and stops at five', () => {
  const now = 100 * DAY
  const s = openStore(':memory:')
  const five = add(s, 0, 5), two = add(s, 0, 2)
  s.matchMemories([five, two], now - 60)
  tidyMemories(s, 'pip', now, 100)
  expect([strengthOf(s, five), strengthOf(s, two)]).toEqual([5, 3])
  tidyMemories(s, 'pip', now + 21 * 60, 100)   // a second bedtime 21 hours later, the same match
  expect(strengthOf(s, two)).toBe(3)
})
test('a memory loses a point five days after its last match or change, wherever the bedtimes fall', () => {
  const m = 100 * DAY
  const run = (bedtimes: number[]) => {
    const s = openStore(':memory:'); const id = add(s, 0, 3); s.matchMemories([id], m)
    return bedtimes.map((day) => { tidyMemories(s, 'pip', m + day * DAY, 100); return strengthOf(s, id) })
  }
  expect(run([4, 5, 6, 9, 10])).toEqual([3, 2, 2, 2, 1])
  expect(run([4, 6, 7])).toEqual([3, 2, 2])    // the day 5 bedtime was skipped
})
test('a stage 3 memory with no match counts its days from when it began', () => {
  const now = 100 * DAY
  const s = openStore(':memory:')
  const five = add(s, now - 5 * DAY, 3), four = add(s, now - 4 * DAY, 3)
  tidyMemories(s, 'pip', now, 100)
  expect([strengthOf(s, five), strengthOf(s, four)]).toEqual([2, 3])
})
test('a strength saved above five comes down to five, matched or not', () => {
  const now = 100 * DAY
  const { s, raw, close } = diskStore()
  const matched = add(s, 0), unmatched = add(s, now - DAY)
  raw.prepare('update memories set strength = 48').run(); s.matchMemories([matched], now - 60)
  tidyMemories(s, 'pip', now, 100); close()
  expect([strengthOf(s, matched), strengthOf(s, unmatched)]).toEqual([5, 5])
})
test('beyond the cap the weakest go, then the longest unrecalled, never anything under three days old', () => {
  const now = 100 * DAY
  const s = openStore(':memory:')
  const a = add(s, now - 6 * DAY - 1, 1), b = add(s, now - 5 * DAY - 1, 1), c = add(s, now - 9 * DAY - 1, 3), d = add(s, now - 60, 1)
  s.touchMemories([b], now - DAY)
  tidyMemories(s, 'pip', now, 2)
  expect(s.memories('pip').map((m) => m.id)).toEqual([c, d])
  const t = openStore(':memory:')
  const older = add(t, now - 6 * DAY - 1, 1), newer = add(t, now - 5 * DAY - 1, 1), strong = add(t, now - 9 * DAY - 1, 3), fresh = add(t, now - 60, 1)
  t.touchMemories([older], now - DAY)    // the older one was recalled yesterday, the newer never
  tidyMemories(t, 'pip', now, 3)
  expect(t.memories('pip').map((m) => m.id)).toEqual([older, strong, fresh])
  expect(newer).toBeGreaterThan(0)
})
test('a name is matched whole, with an apostrophe, and a name with no letters of ours matches nothing', () => {
  const o = (name: string) => ({ ...observe(createWorld(1), PIP_ID), room: '', recentEvents: [], people: [], conversation: [`${name} said to you: "Hi"`] })
  const rested = (text: string) => ({ ...mem(1, text, 3, 0), lastRecalledMinutes: 1000 })
  const other = mem(2, 'grey sky', 2, 0)
  expect(recall([rested("O'Neil hums"), other], o("O'Neil"), 1, 1001)[0].memory.id).toBe(1)
  expect(recall([rested('Moss hums'), other], o('Mo'), 1, 1001)[0].memory.id).toBe(2)   // Mo is not Moss
  expect(recall([rested('anything at all'), other], o('名前'), 1, 1001)[0].memory.id).toBe(2)
  expect(recall([rested('a.b hums'), other], o('A.B'), 1, 1001)[0].memory.id).toBe(1)
})

test('memories touching the day name its people or places, most matched first, then strongest, then newest', () => {
  const day = { people: ['Pip', 'Mo'], places: ['the pond'] }
  const got = touching([mem(1, 'Pip is kind.'), mem(2, 'Mo owes me a fish.'), mem(3, 'a long wordy thing about weather and water and sky'), mem(4, 'Mo met Pip at the pond'),
    mem(5, 'pond water is cold', 3), mem(6, 'Mopey days'), mem(7, 'Pip likes it', 1, 9)], day, 20)
  expect(got.map((m) => m.id)).toEqual([4, 5, 7, 2, 1])
  expect(touching([mem(1, 'Pip is kind.'), mem(2, 'Mo owes me a fish.')], day, 1)).toHaveLength(1)
})
