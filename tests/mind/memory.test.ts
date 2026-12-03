import { createWorld, PIP_ID } from '../../src/world/world.ts'
import { observe } from '../../src/world/seam.ts'
import { openStore } from '../../src/store/store.ts'
import { recall, beliefFor, tidyMemories } from '../../src/mind/memory.ts'

const DAY = 1440
const mem = (id: number, text: string, strength = 1, since = 0) =>
  ({ id, characterId: 'pip', text, kind: 'fact' as const, strength, recalled: 0, sinceMinutes: since, lastRecalledMinutes: 0, lastMatchedMinutes: 0, key: null })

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
const tidy = (rows: { strength: number; since: number; matched?: number }[], now: number, cap = 100) => {
  const s = openStore(':memory:')
  const ids = rows.map((r, i) => {
    const id = s.addMemory({ characterId: 'pip', text: `m${i}`, kind: 'fact', sinceMinutes: r.since })
    for (let k = 1; k < r.strength; k++) s.strengthen([id])
    if (r.matched !== undefined) s.matchMemories([id], r.matched)
    return id
  })
  tidyMemories(s, 'pip', now, cap)
  return { s, ids, strengths: s.memories('pip').map((m) => m.strength) }
}
test('strength grows with a true match and stops at five, and is lost after five days without one', () => {
  const now = 100 * DAY
  expect(tidy([{ strength: 5, since: 0, matched: now - 60 }, { strength: 2, since: 0, matched: now - 60 }], now).strengths).toEqual([5, 3])
  expect(tidy([{ strength: 3, since: 0, matched: now - 5 * DAY }], now).strengths).toEqual([2])
  expect(tidy([{ strength: 3, since: 0, matched: now - 6 * DAY }], now).strengths).toEqual([3])
  expect(tidy([{ strength: 3, since: 0, matched: now - 10 * DAY }], now).strengths).toEqual([2])
  const big = openStore(':memory:'); const id = big.addMemory({ characterId: 'pip', text: 'x', kind: 'fact', sinceMinutes: 0 })
  for (let i = 0; i < 47; i++) big.strengthen([id])   // saved above five by stage 3
  big.touchMemories([id], 0)
  big.matchMemories([id], now - 60); tidyMemories(big, 'pip', now, 10)
  expect(big.memories('pip')[0].strength).toBe(5)
})
test('a stage 3 memory with no match counts its days from when it began', () => {
  const now = 100 * DAY
  expect(tidy([{ strength: 3, since: now - 5 * DAY }], now).strengths).toEqual([2])
  expect(tidy([{ strength: 3, since: now - 4 * DAY }], now).strengths).toEqual([3])
})
test('beyond the cap the weakest go, then the longest unrecalled, never anything under three days old', () => {
  const now = 100 * DAY
  const s = openStore(':memory:')
  const add = (since: number, strength: number) => {
    const id = s.addMemory({ characterId: 'pip', text: 'm', kind: 'fact', sinceMinutes: since })
    for (let k = 1; k < strength; k++) s.strengthen([id])
    return id
  }
  const a = add(now - 6 * DAY - 1, 1), b = add(now - 5 * DAY - 1, 1), c = add(now - 9 * DAY - 1, 3), d = add(now - 60, 1)
  s.touchMemories([b], now - DAY)
  s.matchMemories([a, b, c], now - 20 * DAY - 1)   // matched long ago: no strength change but weakening is not on a fifth day
  tidyMemories(s, 'pip', now, 2)
  expect(s.memories('pip').map((m) => m.id)).toEqual([c, d])
})
