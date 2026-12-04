import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { condense, findVoiceTalk, isRawSpeech, isVoiceTalk, removeFound, stillRunning } from '../../src/town/settle.ts'
import { createScheduler } from '../../src/town/scheduler.ts'
import { startTown } from '../../src/main.ts'
import { loadConfig } from '../../src/config.ts'
import { openStore } from '../../src/store/store.ts'
import { ModelError } from '../../src/model/client.ts'
import { scriptedClient, wanderingClient } from '../../src/model/scripted.ts'
import { PIP_ID, addEvent } from '../../src/world/world.ts'
import { settle } from '../../scripts/settle.ts'
import { addInhabitant } from '../world/helpers.ts'
import { deps } from './helpers.ts'

const talk = ['Voice keeps failing; notes land better.', 'My voice slipped again in the rain', 'Voice gone three days.', 'My spoken words keep slipping, cut off mid-sentence', 'Pell\'s voice is failing, check on him.']
const fine = ['The pond is cold.', 'Erin cooks at dawn', 'Promised Wren a walk']
const failingNote = 'Crew — my words went astray again, so read this: stew is on.'

/** Pip and Pell, with beliefs, memories, things on their minds and notes, some of them talk of a failing voice. */
function town(replies: Parameters<typeof deps>[0] = []) {
  const d = deps(replies)
  const pell = addInhabitant(d.world, 'Pell Whistle', { x: 3, y: 3 })
  d.store.bumpBelief(PIP_ID, 'saying something out loud:wrong', 'Saying something out loud keeps going wrong.', 0)
  d.store.bumpBelief(pell.id, 'eating:wrong', 'Eating keeps going wrong.', 0)
  d.store.bumpBelief(PIP_ID, 'eating at The Warm Hearth:lifts', 'Eating at The Warm Hearth lifts me.', 0)
  const memory = (characterId: string, text: string) => d.store.addMemory({ characterId, text, kind: 'moment', sinceMinutes: 400 })
  const ids = { voice: memory(PIP_ID, talk[0]), slipped: memory(PIP_ID, talk[1]), pond: memory(PIP_ID, fine[0]), erin: memory(PIP_ID, fine[1]), gone: memory(pell.id, talk[2]) }
  memory(PIP_ID, 'Pell Whistle said to me: "My voice is gone again."')
  d.store.addMindItem({ characterId: PIP_ID, kind: 'worry', text: talk[3], sinceMinutes: 400 })
  d.store.addMindItem({ characterId: pell.id, kind: 'promise', text: talk[4], sinceMinutes: 400 })
  d.store.addMindItem({ characterId: PIP_ID, kind: 'promise', text: fine[2], sinceMinutes: 400 })
  d.world.notes.push({ id: 'n90', at: { x: 3, y: 3 }, place: 'the pond', by: 'Pell Whistle', text: failingNote, minute: 400 })
  d.world.notes.push({ id: 'n91', at: { x: 3, y: 3 }, place: 'the pond', by: 'Pell Whistle', text: 'Stew at dawn, bowls by the pot.', minute: 400 })
  return { ...d, pell, ids }
}

const counts = (t: ReturnType<typeof town>) => [PIP_ID, t.pell.id].map((id) => [t.store.beliefs(id).length, t.store.memories(id).length, t.store.openMindItems(id).length]).concat([[t.world.notes.length]])

test('what would be removed: every going-wrong belief, and talk of a failing voice', () => {
  const t = town()
  const found = findVoiceTalk(t.store, t.world)
  const texts = found.map((f) => f.text)
  expect(texts).toEqual(expect.arrayContaining([...talk, failingNote]))
  for (const text of fine) expect(texts).not.toContain(text)
  expect(texts).not.toContain('Eating at The Warm Hearth lifts me.')
  // Raw speech is condensed, not listed.
  expect(texts.some((text) => text.includes('said to me'))).toBe(false)
  const beliefKeys = found.filter((f) => f.what === 'belief').map((f) => f.id.slice(`b:${f.characterId}:`.length))
  expect(beliefKeys).toEqual(['saying something out loud:wrong', 'eating:wrong'])
  expect(found.find((f) => f.text === talk[0])).toEqual({ id: `m${t.ids.voice}`, characterId: PIP_ID, what: 'memory', text: talk[0] })
  expect(found.find((f) => f.text === talk[4])).toMatchObject({ characterId: t.pell.id, what: 'on the mind' })
  expect(found.find((f) => f.text === talk[4])!.id).toMatch(/^i\d+$/)
  expect(found.find((f) => f.text === failingNote)).toEqual({ id: 'n90', characterId: t.pell.id, what: 'note', text: failingNote })
  expect(found.find((f) => f.what === 'belief')!.id).toBe('b:pip:saying something out loud:wrong')
})

test('looking changes nothing, and what is kept stays', () => {
  const t = town()
  const before = counts(t)
  const found = findVoiceTalk(t.store, t.world)
  expect(counts(t)).toEqual(before)

  removeFound(t.store, t.world, found, [`m${t.ids.slipped}`])
  expect(t.store.memories(PIP_ID).map((m) => m.id)).toEqual(expect.arrayContaining([t.ids.slipped, t.ids.pond, t.ids.erin]))
  expect(t.store.memories(PIP_ID).map((m) => m.id)).not.toContain(t.ids.voice)
  expect(t.store.memories(t.pell.id)).toEqual([])
  expect(t.store.beliefs(PIP_ID).map((b) => b.key)).toEqual(['eating at The Warm Hearth:lifts'])
  expect(t.store.beliefs(t.pell.id)).toEqual([])
  expect(t.store.openMindItems(PIP_ID).map((i) => i.text)).toEqual([fine[2]])
  expect(t.store.openMindItems(t.pell.id)).toEqual([])
  expect(t.world.notes.map((n) => n.id)).toEqual(['n91'])
  expect(t.store.loadWorld()!.notes.map((n) => n.id)).toEqual(['n91'])
})

/** Pip and Pell with nothing saved yet. */
function plain(replies: Parameters<typeof deps>[0] = []) {
  const d = deps(replies)
  return { ...d, pell: addInhabitant(d.world, 'Pell Whistle', { x: 3, y: 3 }) }
}
const rawLines = (d: ReturnType<typeof plain>, characterId: string, n: number) =>
  Array.from({ length: n }, (_, i) => d.store.addMemory({ characterId, text: `Old Wren said: "Line ${i + 1} about the ridge."`, kind: 'person', sinceMinutes: 400 + i }))
const twelve = JSON.stringify({ memories: Array.from({ length: 12 }, (_, i) => ({ text: `Wren keeps the ridge, ${i + 1}.`, kind: i % 2 ? 'person' : 'fact' })) })

test('raw speech becomes at most ten lasting memories, and the rest are untouched', async () => {
  const t = plain([twelve])
  t.world.minutes = 9000
  t.store.addMemory({ characterId: PIP_ID, text: 'The pond is cold.', kind: 'fact', sinceMinutes: 400 })
  t.store.addMemory({ characterId: PIP_ID, text: 'Erin cooks at dawn', kind: 'person', sinceMinutes: 400 })
  const own = t.store.memories(PIP_ID)
  rawLines(t, PIP_ID, 14)
  expect(await condense(t, PIP_ID)).toEqual({ raw: 14, kept: 10, left: 0 })

  const after = t.store.memories(PIP_ID)
  expect(after.filter((m) => isRawSpeech(m.text))).toEqual([])
  expect(after.filter((m) => own.some((o) => o.id === m.id))).toEqual(own)
  const added = after.filter((m) => !own.some((o) => o.id === m.id))
  expect(added.map((m) => m.text)).toEqual(Array.from({ length: 10 }, (_, i) => `Wren keeps the ridge, ${i + 1}.`))
  expect(added.every((m) => m.sinceMinutes === 9000)).toBe(true)
  expect(t.store.spentBetween(0, t.now() + 1, { only: PIP_ID })).toBeCloseTo(0.01)

  const prompt = t.model.requests[0]
  expect(prompt.system).toContain('You are Pip')
  expect(prompt.system).toContain('Leave out any talk of a failing voice')
  expect(prompt.user).toContain('Old Wren said: "Line 14 about the ridge."')
  expect(prompt.model).toBe(t.config.pipModel)
  expect(prompt.reasoningEffort).toBe(t.config.pipEffort)
})

test('only the newest 150 raw lines are shown and dropped, on the tier\'s own model', async () => {
  const t = plain([twelve])
  rawLines(t, t.pell.id, 160)
  expect(await condense(t, t.pell.id)).toEqual({ raw: 150, kept: 10, left: 10 })
  const left = t.store.memories(t.pell.id).filter((m) => isRawSpeech(m.text)).map((m) => m.text)
  expect(left).toEqual(Array.from({ length: 10 }, (_, i) => `Old Wren said: "Line ${i + 1} about the ridge."`))
  const prompt = t.model.requests[0]
  expect(prompt.user).toContain('Line 160 about')
  expect(prompt.user).toContain('Line 11 about')
  expect(prompt.user).not.toContain('Line 10 about')
  expect(prompt.model).toBe(t.config.inhabitantModel)
  expect(prompt.reasoningEffort).toBe(t.config.inhabitantEffort)
})

test('a character with no raw speech needs no call', async () => {
  const t = plain([twelve])
  t.store.addMemory({ characterId: t.pell.id, text: 'The pond is cold.', kind: 'fact', sinceMinutes: 400 })
  expect(await condense(t, t.pell.id)).toEqual({ raw: 0, kept: 0, left: 0 })
  expect(t.model.requests).toEqual([])
})

test('a failed or unreadable call leaves the memories as they are, and running again finishes', async () => {
  const t = plain([new ModelError('The model answered 503: busy'), 'not json at all', '{"memories": []}', twelve])
  rawLines(t, PIP_ID, 3)
  const before = t.store.memories(PIP_ID)
  expect(await condense(t, PIP_ID)).toEqual({ failed: expect.stringContaining('503') })
  expect(t.store.memories(PIP_ID)).toEqual(before)
  expect(await condense(t, PIP_ID)).toEqual({ failed: expect.any(String) })
  expect(t.store.memories(PIP_ID)).toEqual(before)
  // An answer that keeps nothing would lose every line, so it counts as a failure too.
  expect(await condense(t, PIP_ID)).toEqual({ failed: expect.any(String) })
  expect(t.store.memories(PIP_ID)).toEqual(before)
  expect(await condense(t, PIP_ID)).toEqual({ raw: 3, kept: 10, left: 0 })
  expect(t.store.memories(PIP_ID).filter((m) => isRawSpeech(m.text))).toEqual([])
})

test('once a call is charged to the balance, no more calls are made', async () => {
  const t = plain()
  let calls = 0
  const model = { complete: async () => { calls++; return { text: twelve, usage: { allowance: 0.01, inputTokens: 1, outputTokens: 1, billingSource: 'balance' } } } }
  rawLines(t, PIP_ID, 3)
  rawLines(t, t.pell.id, 3)
  expect(await condense({ ...t, model }, PIP_ID)).toEqual({ raw: 3, kept: 10, left: 0 })
  const before = t.store.memories(t.pell.id)
  expect(await condense({ ...t, model }, t.pell.id)).toEqual({ failed: expect.stringContaining('balance') })
  expect(calls).toBe(1)
  expect(t.store.memories(t.pell.id)).toEqual(before)
})

test('the stand-in model answers the condensing readably', async () => {
  const t = plain()
  rawLines(t, PIP_ID, 3)
  const result = await condense({ ...t, model: wanderingClient() }, PIP_ID)
  expect(result).toMatchObject({ raw: 3 })
  expect((result as { kept: number }).kept).toBeGreaterThan(0)
  expect(t.store.memories(PIP_ID).some((m) => m.text.includes('Old Wren'))).toBe(true)
})

test('diaries and turns are the same before and after', async () => {
  const t = town([twelve, twelve])
  rawLines(t, PIP_ID, 5)
  rawLines(t, t.pell.id, 5)
  const turn = { realTs: 1, worldMinutes: 400, observation: '{}', systemPrompt: 's', userPrompt: 'My voice keeps failing', rawReply: 'r', decision: '{}', results: '[]', model: 'm', allowance: 0.01, inputTokens: 10, outputTokens: 5 }
  const turnIds = [t.store.addTurn({ ...turn, characterId: PIP_ID, kind: 'turn' }), t.store.addTurn({ ...turn, characterId: t.pell.id, kind: 'reflection' })]
  t.store.addDiary({ characterId: PIP_ID, worldMinutes: 400, text: 'My voice failed me today.', fromTurn: 1, toTurn: 1 })
  t.store.addDiary({ characterId: t.pell.id, worldMinutes: 400, text: 'Voice gone; stew on.', fromTurn: 2, toTurn: 2 })
  const record = () => JSON.stringify([turnIds.map((id) => t.store.getTurn(id)), t.store.diary(PIP_ID, 10), t.store.diary(t.pell.id, 10)])
  const before = record()
  removeFound(t.store, t.world, findVoiceTalk(t.store, t.world), [])
  await condense(t, PIP_ID)
  await condense(t, t.pell.id)
  expect(record()).toBe(before)
})

test('it will not run while the town is running', async () => {
  const t = town()
  expect(stillRunning(t.store, t.now())).toBe(false)
  await createScheduler(t).step(1000)
  expect(t.store.getFlag('heartbeat')).toBe(String(t.now()))
  expect(stillRunning(t.store, t.now() + 60_000)).toBe(true)
  expect(stillRunning(t.store, t.now() + 11 * 60_000)).toBe(false)
  // A heartbeat far ahead of the clock is stale, not a town running in the future.
  expect(stillRunning(t.store, t.now() - 60_000)).toBe(true)
  expect(stillRunning(t.store, t.now() - 11 * 60_000)).toBe(false)
})

/** A town file with Pip, Pell, two stage 3 refusal events and 160 raw lines for Pip. */
function savedTown(): { dbPath: string; env: Record<string, string> } {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'seedlings-')), 'town.db')
  const store = openStore(dbPath)
  const t = plain()
  addEvent(t.world, 'Old Wren tried saying something out loud and it did not work')
  addEvent(t.world, 'Pip went to sleep')
  addEvent(t.world, 'Pip tried saying something out loud and it did not work')
  store.saveWorld(t.world)
  for (let i = 1; i <= 160; i++) store.addMemory({ characterId: PIP_ID, text: `Pell Whistle said: "Line ${i}."`, kind: 'person', sinceMinutes: i })
  store.close()
  return { dbPath, env: { SEEDLINGS_DB: dbPath, SEEDLINGS_FAKE_MODEL: '1', SEEDLINGS_PASSWORD: 'x' } }
}
const listener = () => {
  const said: string[] = []
  return { said, say: (text: string) => { said.push(text) } }
}

test('the dry run counts the stage 3 refusal events, and --apply removes them', async () => {
  const { dbPath, env } = savedTown()
  const { said, say } = listener()
  expect(await settle([], env, say, say)).toBe(0)
  expect(said.join('\n')).toContain('Stage 3 refusal events in the saved world: 2')
  const look = openStore(dbPath)
  expect(look.loadWorld()!.events).toHaveLength(3)
  look.close()
  expect(await settle(['--apply'], env, say, say)).toBe(0)
  const after = openStore(dbPath)
  expect(after.loadWorld()!.events.map((e) => e.text)).toEqual(['Pip went to sleep'])
  after.close()
})

test('raw lines beyond the newest 150 are left for running --apply again', async () => {
  const { dbPath, env } = savedTown()
  const { said, say } = listener()
  expect(await settle(['--apply'], env, say, say)).toBe(0)
  expect(said.find((text) => text.startsWith('Pip:'))).toMatch(/150 raw lines became \d+ memor(y|ies); 10 raw lines remain: run again without --apply to read the list, then run --apply again, giving the same --keep, to finish them/)
  said.length = 0
  expect(await settle(['--apply'], env, say, say)).toBe(0)
  expect(said.find((text) => text.startsWith('Pip:'))).toMatch(/10 raw lines became/)
  const store = openStore(dbPath)
  expect(store.memories(PIP_ID).filter((m) => isRawSpeech(m.text))).toEqual([])
  store.close()
})

test('a town that stops clears its heartbeat', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'seedlings-')), 'town.db')
  const running = await startTown({ ...loadConfig({ SEEDLINGS_PASSWORD: 'secret', SEEDLINGS_FAKE_MODEL: '1' }), port: 0, dbPath, tickMs: 20 })
  await new Promise((r) => setTimeout(r, 200))
  const look = openStore(dbPath)
  expect(stillRunning(look, Date.now())).toBe(true)
  await running.stop()
  expect(stillRunning(look, Date.now())).toBe(false)
  look.close()
})

test('a backup is a whole copy of the town, and a belief can be dropped', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'seedlings-'))
  const store = openStore(join(dir, 'town.db'))
  const t = town()
  store.saveWorld(t.world)
  store.bumpBelief(PIP_ID, 'eating:wrong', 'Eating keeps going wrong.', 0)
  store.bumpBelief(PIP_ID, 'eating:lifts', 'Eating lifts me.', 0)
  await store.backup(join(dir, 'town.db.bak'))
  store.dropBelief(PIP_ID, 'eating:wrong')
  expect(store.beliefs(PIP_ID).map((b) => b.key)).toEqual(['eating:lifts'])
  const copy = openStore(join(dir, 'town.db.bak'))
  expect(copy.beliefs(PIP_ID).map((b) => b.key)).toEqual(['eating:lifts', 'eating:wrong'])
  expect(copy.loadWorld()).toEqual(t.world)
  copy.close()
  store.close()
})

test('the words for voice talk, as tuned on the saved town', () => {
  const caught = ['Leave notes when words go wrong', 'My words went astray tonight, so ink again.', "Crew — I can't answer in words yet, so read this.",
    'Pell trades at the cart and speaks by hands.', 'Promise kept with hands, not words.', 'Even voiceless, the stew was up.', 'In case my voice cuts out again: spine first.']
  const passed = ['I owed her plain words, not ledger talk.', 'Coin and ledger spoken plain.', 'Wren has gone quiet on me.', 'No speeches from me, just stew.',
    'The roof broke in the storm; we spoke at dawn about the words on the sign and more besides.', 'Pell and Pip worked the roof by my written words.']
  for (const text of caught) expect([text, isVoiceTalk(text)]).toEqual([text, true])
  for (const text of passed) expect([text, isVoiceTalk(text)]).toEqual([text, false])
})

test('raw speech is a line someone said, as stage 3 kept it', () => {
  expect(isRawSpeech('Old Wren said: "The ridge holds."')).toBe(true)
  expect(isRawSpeech('Pip said to me: "Walk it with me?"')).toBe(true)
  expect(isRawSpeech('Marta wants a roster; I said eat first, lists after.')).toBe(false)
})
