import { observe } from '../../src/world/seam.ts'
import { advance, character, PIP_ID } from '../../src/world/world.ts'
import { runTurn, runReflection, performQueued } from '../../src/town/turn.ts'
import { ModelError } from '../../src/model/client.ts'
import { deps } from './helpers.ts'
import { applyEvent } from '../../src/town/events.ts'
import { scriptedClient } from '../../src/model/scripted.ts'

const eat = '{"consider":"peckish","do":[{"action":"eat","params":{"target":"the berry bush"}}],"because":"food","remember":{"text":"the berries are sour","kind":"fact"}}'

test('a turn acts, records everything, remembers and spends', async () => {
  const d = deps([eat]); character(d.world, PIP_ID).body.hunger = 0.7
  const out = await runTurn(d, PIP_ID)
  expect(out.results[0].success).toBe(true)
  const row = d.store.getTurn(out.turnId)!
  expect(row.rawReply).toBe(eat); expect(row.systemPrompt).toContain('You are Pip')
  expect(JSON.parse(row.results)[0].success).toBe(true); expect(row.allowance).toBeCloseTo(0.01)
  expect(d.store.memories(PIP_ID)[0].text).toBe('the berries are sour')
  expect(d.store.beliefs(PIP_ID)[0].text).toContain('lifts me')
  expect(d.store.spentBetween(0, d.now() + 1)).toBeCloseTo(0.01)
  expect(d.store.loadWorld()!.characters[0].body.hunger).toBeCloseTo(0.05)
})
test('one thought can hold several moves; the later ones happen without thinking again', async () => {
  const d = deps(['{"do":[{"action":"look_at","params":{"target":"the pond"}},{"action":"speak","params":{"text":"cold"}},{"action":"fly","params":{}}]}'])
  const first = await runTurn(d, PIP_ID)
  expect(first.results).toHaveLength(1); expect(character(d.world, PIP_ID).queue).toHaveLength(2)
  advance(d.world, first.results[0].minutes)
  expect((await performQueued(d, PIP_ID))!.results[0].success).toBe(true)        // speak
  expect(character(d.world, PIP_ID).said).toBe('cold')
  advance(d.world, 2)
  expect((await performQueued(d, PIP_ID))!.results[0].success).toBe(false)       // fly is refused and empties the queue
  expect(character(d.world, PIP_ID).queue).toEqual([])
  expect(await performQueued(d, PIP_ID)).toBeNull()
  expect(JSON.parse(d.store.getTurn(first.turnId)!.results)).toHaveLength(3)
  expect(d.model.requests).toHaveLength(1)
})
test('an unreadable reply is asked for once more, then Pip waits', async () => {
  const d = deps(['nonsense', 'still nonsense'])
  const out = await runTurn(d, PIP_ID)
  expect(d.model.requests).toHaveLength(2)
  expect(JSON.parse(d.store.getTurn(out.turnId)!.decision).moves[0].action).toBe('wait')
  expect(d.store.spentBetween(0, d.now() + 1)).toBeCloseTo(0.02)       // both replies cost allowance
})
// Review Focus 2
test('a move that is not on offer is refused, recorded, and does not crash', async () => {
  const d = deps(['{"do":[{"action":"fly","params":{}}]}'])
  const out = await runTurn(d, PIP_ID)
  expect(out.results[0].success).toBe(false)
  expect(d.store.getTurn(out.turnId)).not.toBeNull()
  expect(d.store.beliefs(PIP_ID)).toEqual([])
})
test('saved beliefs that something keeps going wrong are not shown', async () => {
  const d = deps(['{"do":[{"action":"wait","params":{}}]}']); d.store.bumpBelief(PIP_ID, 'saying something out loud:wrong', 'Saying something out loud keeps going wrong.', 0)
  await runTurn(d, PIP_ID)
  expect(d.model.requests[0].user).not.toContain('keeps going wrong')
})
test('only a memory sharing two words with the scene counts as matched', async () => {
  const d = deps([waitReply]); d.world.minutes = 5000
  const o = observe(d.world, PIP_ID)
  const near = d.store.addMemory({ characterId: PIP_ID, text: `${o.room} ${o.here.join(' ')}`.slice(0, 200), kind: 'fact', sinceMinutes: 0 })
  const far = d.store.addMemory({ characterId: PIP_ID, text: 'zzzz qqqq', kind: 'fact', sinceMinutes: 1 })
  await runTurn(d, PIP_ID)
  const got = d.store.memories(PIP_ID)
  expect(got.find((m) => m.id === far)!).toMatchObject({ recalled: 1, lastMatchedMinutes: 0 })
  expect(got.find((m) => m.id === near)!.lastMatchedMinutes).toBe(5000)
})
test('end of day fades a belief that nothing touched, and drops one with nothing left', async () => {
  const sleep = '{"consider":"tired","do":[{"action":"sleep","params":{"target":"the hollow tree"}}],"because":"."}'
  const d = deps([sleep, '{"diary":"A quiet day.","memories":[],"mind":[],"done":[]}']); character(d.world, PIP_ID).body.tiredness = 0.8
  d.store.bumpBelief(PIP_ID, 'a:lifts', 'A lifts me.', -5000); d.store.bumpBelief(PIP_ID, 'a:lifts', 'A lifts me.', -5000); d.store.bumpBelief(PIP_ID, 'b:lifts', 'B lifts me.', -5000)
  await runTurn(d, PIP_ID)
  expect(await runReflection(d, PIP_ID, true)).not.toBeNull()
  expect(d.store.beliefs(PIP_ID).map((b) => [b.key, b.evidence])).toEqual([['a:lifts', 1]])
})
test('a model failure records nothing and spends nothing', async () => {
  const d = deps([new ModelError('down')])
  await expect(runTurn(d, PIP_ID)).rejects.toBeInstanceOf(ModelError)
  expect(d.store.lastTurnId(PIP_ID)).toBe(0); expect(d.store.spentBetween(0, d.now() + 1)).toBe(0)
})
test('a reflection writes a diary entry that points at its turns', async () => {
  const d = deps([eat, '{"diary":"Ate berries. Sour.","memories":[],"mind":[{"kind":"want","text":"sweeter berries"}],"done":[]}'])
  const t = await runTurn(d, PIP_ID)
  const id = await runReflection(d, PIP_ID, false)
  expect(d.store.diaryEntry(id!)).toMatchObject({ text: 'Ate berries. Sour.', fromTurn: t.turnId, toTurn: t.turnId })
  expect(d.store.openMindItems(PIP_ID)[0].text).toBe('sweeter berries')
  expect(await runReflection(d, PIP_ID, false)).toBeNull()             // nothing new; no model call
  expect(d.model.requests).toHaveLength(2)
})

// ---- Final review fixes ----
const charged = (text: string) => ({ requests: 0, async complete() { this.requests++
  return { text, usage: { allowance: 0.01, inputTokens: 1, outputTokens: 1, billingSource: 'balance' } } } })
const strangerSheet = JSON.stringify({ name: 'Bram', kind: 'a tired traveller', who: 'Bram used to bake bread.', traits: 'quiet, patient', cares_about: 'warm bread', fears: 'being turned away', colour: 'brown', mark: 'scarf' })
const waitReply = '{"consider":"hm","do":[{"action":"wait","params":{}}],"because":"."}'

test('I1: a reply charged to balance is not followed by a second ask', async () => {
  const d = deps([]); const model = charged('nonsense')
  const out = await runTurn({ ...d, model }, PIP_ID)
  expect(model.requests).toBe(1)
  expect(JSON.parse(d.store.getTurn(out.turnId)!.decision).moves[0].action).toBe('wait')
})
test('I1: no reflection is asked for when the budget says no', async () => {
  const d = deps([eat, 'unused']); await runTurn(d, PIP_ID)
  d.store.setFlag('halt', 'charged_to_balance')
  expect(await runReflection(d, PIP_ID, false)).toBeNull()
  expect(d.model.requests).toHaveLength(1)
})
test('I2: an unreadable reflection is not asked about the same turns again', async () => {
  const d = deps([eat, 'nonsense', 'unused']); await runTurn(d, PIP_ID)
  expect(await runReflection(d, PIP_ID, false)).toBeNull()
  expect(await runReflection(d, PIP_ID, false)).toBeNull()
  expect(d.model.requests).toHaveLength(2)
})
test('I2: a reflection looks back over at most twelve turns', async () => {
  const d = deps([...Array(15).fill(waitReply), '{"diary":"Busy.","memories":[],"mind":[],"done":[]}'])
  const ids: number[] = []
  for (let i = 0; i < 15; i++) ids.push((await runTurn(d, PIP_ID)).turnId)
  const id = await runReflection(d, PIP_ID, false)
  expect(d.model.requests.at(-1)!.user.match(/you thought:/g)).toHaveLength(12)
  expect(d.store.diaryEntry(id!)).toMatchObject({ fromTurn: ids[3], toTurn: ids[14] })
})
test('I2: the things on Pip\'s mind are kept to twelve, newest kept', async () => {
  const d = deps([])
  for (let round = 0; round < 6; round++) {
    const mind = [0, 1, 2].map(i => ({ kind: 'want', text: 'abcdefghijklmnopqr'[round * 3 + i].repeat(5) }))   // no two read as nearly the same
    const model = { async complete(req: { system: string }) {
      const text = req.system.includes('You keep a diary') ? JSON.stringify({ diary: 'x', memories: [], mind, done: [] }) : waitReply
      return { text, usage: { allowance: 0, inputTokens: 0, outputTokens: 0, billingSource: 'go' } } } }
    await runTurn({ ...d, model }, PIP_ID); await runReflection({ ...d, model }, PIP_ID, false)
  }
  const open = d.store.openMindItems(PIP_ID)
  expect(open).toHaveLength(12)
  expect(open[0].text).toBe('rrrrr'); expect(open.some(i => i.text === 'aaaaa')).toBe(false)
})
test('I4: nothing is asked of the model when the database cannot be written', async () => {
  const d = deps([waitReply])
  const broken = { ...d.store, setFlag() { throw new Error('disk full') }, addSpend() { throw new Error('disk full') },
    addTurn() { throw new Error('disk full') }, saveWorld() { throw new Error('disk full') } }
  await expect(runTurn({ ...d, store: broken }, PIP_ID)).rejects.toThrow('disk full')
  expect(d.model.requests).toHaveLength(0)
})

// ---- First live run ----
const cutOff = () => ({ requests: [] as { maxTokens: number }[], async complete(req: { maxTokens: number }) { this.requests.push(req)
  return { text: '{"', finishReason: 'length', usage: { allowance: 0.0032, inputTokens: 1043, outputTokens: 400, billingSource: 'go' } } } })

test('a reply cut off by the token limit is paid for, reported, and not asked for again', async () => {
  const d = deps([]); const model = cutOff()
  await expect(runTurn({ ...d, model }, PIP_ID)).rejects.toThrow('SEEDLINGS_MAX_TOKENS')
  expect(model.requests).toHaveLength(1)
  expect(d.store.spentBetween(0, d.now() + 1)).toBeCloseTo(0.0032)
})
test('a diary reply cut off by the token limit is paid for and reported', async () => {
  const d = deps([eat]); await runTurn(d, PIP_ID)
  await expect(runReflection({ ...d, model: cutOff() }, PIP_ID, false)).rejects.toThrow('SEEDLINGS_MAX_TOKENS')
  expect(d.store.spentBetween(0, d.now() + 1)).toBeCloseTo(0.0132)
})
test('the model is given the configured room to think and answer', async () => {
  const d = deps([eat]); await runTurn({ ...d, config: { ...d.config, maxTokens: 1234 } }, PIP_ID)
  expect(d.model.requests[0].maxTokens).toBe(1234)
})

test('Pip, inhabitants and a stranger sheet each ask for their own effort', async () => {
  const d = deps([eat, '{"diary":"x","memories":[],"mind":[],"done":[]}', waitReply, strangerSheet])
  const withEffort = { ...d, config: { ...d.config, pipEffort: 'high', inhabitantEffort: 'low' } }
  const mo = addInhabitant(d.world, 'Mo', character(d.world, PIP_ID).at); mo.sheet = { name: 'Mo', you: 'a moth', core: 'Shy.', traits: ['shy'], values: ['quiet'], fears: ['noise'] }
  await runTurn(withEffort, PIP_ID); await runReflection(withEffort, PIP_ID, false)
  await runTurn(withEffort, mo.id)
  d.world.populationLimit = 5
  await applyEvent(withEffort, { kind: 'stranger', premise: 'someone' })
  expect(d.model.requests.map(r => r.reasoningEffort)).toEqual(['high', 'high', 'low', 'low'])
})

// ---- Stage 2: any character ----
import { addInhabitant } from '../world/helpers.ts'

const moth = { name: 'Mo', you: 'a moth', core: 'Shy.', traits: ['shy'], values: ['quiet'], fears: ['noise'] }

test('an inhabitant thinks with its own sheet and the small model, and reads what is new once', async () => {
  const d = deps([waitReply]); const mo = addInhabitant(d.world, 'Mo', character(d.world, PIP_ID).at); mo.sheet = moth
  mo.talk = [{ from: 'Pip', mine: false, to: 'Mo', toYou: true, text: 'Hi', minute: d.world.minutes, fresh: true }]
  const out = await runTurn(d, mo.id)
  const req = d.model.requests[0]
  expect(req.model).toBe('glm-5.3-flash'); expect(req.sessionId).toBe(mo.id)
  expect(req.system).toContain('You are Mo, a moth'); expect(req.system).not.toContain('start_building')
  expect(req.system).toContain('Pip, a seedling, built everything else here')
  expect(req.user).toContain('THE CONVERSATION:\n- Pip said to you: "Hi" (new)')
  expect(mo.talk).toHaveLength(1); expect(mo.talk[0].fresh).toBe(false)
  expect(d.store.getTurn(out.turnId)!.model).toBe('glm-5.3-flash')
  expect(d.store.spentBetween(0, d.now() + 1, { except: PIP_ID })).toBeCloseTo(0.01)
})
test('what Pip says is heard by whoever is near, and leaves no memory', async () => {
  const say = '{"consider":"hi","do":[{"action":"speak","params":{"to":"Mo","text":"Welcome"}}],"because":"."}'
  const d = deps([say]); const mo = addInhabitant(d.world, 'Mo', character(d.world, PIP_ID).at)
  const out = await runTurn(d, PIP_ID)
  expect(out.heardBy).toEqual([mo.id]); expect(out.created).toBeNull()
  expect(mo.talk.map((l) => l.text)).toEqual(['Welcome']); expect(d.store.memories(mo.id)).toEqual([])
})
test('a queued move that speaks is heard too', async () => {
  const two = '{"consider":"hi","do":[{"action":"wait","params":{}},{"action":"speak","params":{"text":"Morning"}}],"because":"."}'
  const d = deps([two]); const mo = addInhabitant(d.world, 'Mo', character(d.world, PIP_ID).at)
  await runTurn(d, PIP_ID); advance(d.world, 20)
  const out = (await performQueued(d, PIP_ID))!
  expect(out.heardBy).toEqual([mo.id])
  expect(mo.talk.map((l) => l.text)).toEqual(['Morning'])
})
test('every line is recorded once with who heard it, from first and queued moves alike', async () => {
  const two = '{"do":[{"action":"look_at","params":{"target":"the pond"}},{"action":"speak","params":{"text":"cold"}}]}'
  const d = deps([two]); const pip = character(d.world, PIP_ID); const mo = addInhabitant(d.world, 'Mo', { x: 11, y: 15 })
  const first = await runTurn(d, PIP_ID); advance(d.world, first.results[0].minutes)
  expect(d.store.linesOf(PIP_ID, 0)).toEqual([])                                  // the first move was not speech
  await performQueued(d, PIP_ID)
  expect(d.store.linesOf(mo.id, 0)).toMatchObject([{ speakerId: PIP_ID, speaker: 'Pip', toId: null, hearers: [mo.id], text: 'cold', place: expect.any(String), minute: d.world.minutes }])
  expect(d.store.linesOf(PIP_ID, 0)).toHaveLength(1); expect(d.store.linesOf('nobody', 0)).toEqual([])
  // and a first move that speaks is recorded the same way
  const d2 = deps(['{"do":[{"action":"speak","params":{"to":"Mo","text":"hello"}}]}']); const mo2 = addInhabitant(d2.world, 'Mo', character(d2.world, PIP_ID).at)
  await runTurn(d2, PIP_ID)
  expect(d2.store.linesOf(mo2.id, 0)).toMatchObject([{ toId: mo2.id, hearers: [mo2.id], text: 'hello' }]); expect(pip.talk).toHaveLength(1)
})
test('lines are marked read only when the model could be asked', async () => {
  const d = deps([new ModelError('down'), waitReply]); const mo = addInhabitant(d.world, 'Mo', { x: 1, y: 1 })
  mo.talk = [{ from: 'Pip', mine: false, to: null, toYou: false, text: 'Hi', minute: 0, fresh: true }]
  await expect(runTurn(d, mo.id)).rejects.toThrow('down')
  expect(mo.talk[0].fresh).toBe(true)
  await runTurn(d, mo.id)
  expect(mo.talk[0].fresh).toBe(false)
})
test('an inhabitant reflection uses its sheet and tidies to the smaller cap', async () => {
  const sleep = '{"consider":"tired","do":[{"action":"sleep","params":{"target":"the hollow tree"}}],"because":"."}'
  const d = deps([sleep, '{"diary":"A quiet day.","memories":[],"mind":[],"done":[]}'])
  const mo = addInhabitant(d.world, 'Mo', { x: 1, y: 1 }); mo.sheet = moth; mo.body.tiredness = 0.8
  for (let i = 0; i < 70; i++) d.store.addMemory({ characterId: mo.id, text: `thing ${i}`, kind: 'fact', sinceMinutes: i - 10000 })
  await runTurn(d, mo.id)
  expect(await runReflection(d, mo.id, true)).not.toBeNull()
  expect(d.model.requests[1].model).toBe('glm-5.3-flash'); expect(d.model.requests[1].system).toContain('You are Mo, a moth')
  expect(d.store.memories(mo.id)).toHaveLength(60)
  expect(d.store.memories(PIP_ID)).toHaveLength(0)
})
test('creating someone leaves a memory in Pip and in the newcomer', async () => {
  const make = JSON.stringify({ consider: 'company', do: [{ action: 'create_inhabitant', params: { name: 'Mo', kind: 'a moth', who: 'Shy.', traits: 'shy',
    cares_about: 'quiet', fears: 'noise', colour: 'blue', mark: 'ears', home: 'Burrow' } }], because: '.' })
  const d = deps([make]); d.world.populationLimit = 1
  d.world.buildings.push({ id: 'b1', name: 'Burrow', purpose: 'home', about: '', at: { x: 2, y: 2 }, workLeft: 0, workTotal: 3, startedDay: 1, facility: null, builtBy: 'origin', closed: false, repairLeft: 0,
    recipe: { footprint: 1, floors: 1, wall: 'cream', roof: 'flat', roofColour: 'red', door: true, windows: 0, sign: '', extras: [] } })
  const out = await runTurn(d, PIP_ID)
  expect(out.created).not.toBeNull()
  expect(d.store.memories(PIP_ID).map((m) => m.text)).toContain('I made Mo. They live at Burrow.')
  expect(d.store.memories(out.created!).map((m) => m.kind)).toEqual(['moment'])
})

// ---- Stage 3: facility moves in turns ----
import { FACILITIES } from '../../src/facilities/index.ts'
import { placeFacility } from '../../src/world/owner.ts'
import { candidateSites } from '../../src/world/sites.ts'
import { BENCH } from '../facilities/bench.ts'
describe('facility moves in turns', () => {
  beforeAll(() => { FACILITIES.push(BENCH) })
  afterAll(() => { FACILITIES.splice(FACILITIES.indexOf(BENCH), 1) })
  test('a queued facility move is performed and awaited', async () => {
    const two = '{"consider":"rest","do":[{"action":"move_to","params":{"target":"Bench"}},{"action":"sit","params":{}}],"because":"."}'
    const d = deps([two]); d.world.minutes = 10 * 60
    placeFacility(d.world, 'bench', candidateSites(d.world)[0].name)
    const out = await runTurn(d, PIP_ID)
    expect(out.results[0].success).toBe(true)
    advance(d.world, out.results[0].minutes + 1)
    const queued = (await performQueued(d, PIP_ID))!
    expect(queued.results[0]).toMatchObject({ success: true, message: 'You sit on the bench.' })
  })
})

test('the next turn says what was just done and why it did not work', async () => {
  const d = deps(['{"do":[{"action":"look_at","params":{"target":"the moon"}}]}', '{"do":[{"action":"wait","params":{}}]}'])
  await runTurn(d, PIP_ID); await runTurn(d, PIP_ID)
  expect(d.model.requests[1].user).toContain('WHAT YOU JUST DID:\n- Looking closely at something, which did not work: For target you gave "the moon".')
  expect(JSON.parse(d.store.recentTurns(PIP_ID, 1)[0].observation).did).toHaveLength(1)
})
test('only the last four moves are shown, oldest first, queued ones included', async () => {
  const three = '{"do":[{"action":"wait","params":{}},{"action":"speak","params":{"text":"one"}},{"action":"speak","params":{"text":"two"}}]}'
  const d = deps([three, '{"do":[{"action":"look_at","params":{"target":"the moon"}}]}', '{"do":[{"action":"wait","params":{}}]}', '{"do":[{"action":"wait","params":{}}]}'])
  advance(d.world, (await runTurn(d, PIP_ID)).results[0].minutes); advance(d.world, (await performQueued(d, PIP_ID))!.results[0].minutes); await performQueued(d, PIP_ID); advance(d.world, 2)
  await runTurn(d, PIP_ID); advance(d.world, 15); await runTurn(d, PIP_ID); advance(d.world, 15); await runTurn(d, PIP_ID)
  const did = JSON.parse(d.store.recentTurns(PIP_ID, 1)[0].observation).did as string[]
  expect(did).toHaveLength(4)
  expect(did[0]).toContain('"one"')
  expect(did[1]).toContain('"two"')
  expect(did[2]).toContain('which did not work')
  expect(did[3]).toMatch(/^Staying still: /)
})

// ---- Stage 4, task 6: bedtime condenses the day ----
const sleepMove = '{"consider":"tired","do":[{"action":"sleep","params":{"target":"the hollow tree"}}],"because":"."}'
const line = (over = {}) => ({ speakerId: PIP_ID, speaker: 'Pip', toId: null, hearers: [], text: 'hm', place: 'the pond', minute: 5, realTs: 0, ...over })
const bedtime = (o: object) => JSON.stringify({ diary: 'A day.', memories: [], mind: [], done: [], still: [], replaced: [], ...o })

test('bedtime adds lasting memories and drops the ones they replace', async () => {
  const d = deps([waitReply, '']); character(d.world, PIP_ID).body.tiredness = 0.8
  const a = d.store.addMemory({ characterId: PIP_ID, text: 'The pond is cold.', kind: 'fact', sinceMinutes: 0 })
  d.store.addMemory({ characterId: PIP_ID, text: 'grey', kind: 'fact', sinceMinutes: 0 })
  d.store.addLine(line({ text: 'The pond is cold today' }))
  const model = scriptedClient([waitReply, bedtime({ replaced: [a], memories: [{ text: 'The pond freezes at night.', kind: 'fact' }] })])
  await runTurn({ ...d, model }, PIP_ID)
  await runReflection({ ...d, model }, PIP_ID, true)
  expect(model.requests[1].user).toContain(`[${a}] fact: The pond is cold.`)
  expect(model.requests[1].user).toContain('You said: "The pond is cold today"')
  expect(d.store.memories(PIP_ID).map((m) => m.text).sort()).toEqual(['The pond freezes at night.', 'grey'])
})
test('bedtime drops what was said to be no longer true even when nothing new is added', async () => {
  const d = deps([]); const a = d.store.addMemory({ characterId: PIP_ID, text: 'The pond is warm.', kind: 'fact', sinceMinutes: 0 })
  d.store.addLine(line({ text: 'the pond froze' }))
  const model = scriptedClient([waitReply, bedtime({ replaced: [a] })])
  await runTurn({ ...d, model }, PIP_ID); await runReflection({ ...d, model }, PIP_ID, true)
  expect(d.store.memories(PIP_ID)).toEqual([])
})
// Review Focus 3
test('ids that were not shown change nothing', async () => {
  const d = deps([]); const mo = addInhabitant(d.world, 'Mo', character(d.world, PIP_ID).at); mo.sheet = moth
  const moMemory = d.store.addMemory({ characterId: mo.id, text: 'the pond is cold', kind: 'fact', sinceMinutes: 0 })
  const moMind = d.store.addMindItem({ characterId: mo.id, kind: 'want', text: 'a roof', sinceMinutes: 0 })
  d.store.addLine(line({ text: 'the pond' }))
  const grey = d.store.addMemory({ characterId: PIP_ID, text: 'grey and weather and sky', kind: 'fact', sinceMinutes: 0 })   // Pip's own, but not touching the day
  const model = scriptedClient([waitReply, bedtime({ replaced: [moMemory, grey, 99999, 'x'], done: [moMind, 99999, 'x'], still: [moMind, 99999, 'x'] })])
  await runTurn({ ...d, model }, PIP_ID); await runReflection({ ...d, model }, PIP_ID, true)
  expect(d.store.memories(mo.id)).toHaveLength(1); expect(d.store.openMindItems(mo.id)).toHaveLength(1)
  expect(d.store.memories(PIP_ID).map((m) => m.id)).toEqual([grey])
})
const entry = async (d: ReturnType<typeof deps>, minute: number, reply: string) => {
  d.world.minutes = minute
  const model = scriptedClient([waitReply, reply])
  await runTurn({ ...d, model }, PIP_ID); await runReflection({ ...d, model }, PIP_ID, false)
}
test('a thing on the mind lapses after five days unless kept or said again', async () => {
  const d = deps([]); const kept = d.store.addMindItem({ characterId: PIP_ID, kind: 'want', text: 'a roof', sinceMinutes: 0 })
  const lost = d.store.addMindItem({ characterId: PIP_ID, kind: 'worry', text: 'rain', sinceMinutes: 0 })
  await entry(d, 4 * 1440, bedtime({ still: [kept] }))
  expect(d.store.openMindItems(PIP_ID).map((i) => i.id).sort()).toEqual([kept, lost])
  await entry(d, 5 * 1440, bedtime({}))
  expect(d.store.openMindItems(PIP_ID).map((i) => i.id)).toEqual([kept])
  await entry(d, 8 * 1440, bedtime({}))
  expect(d.store.openMindItems(PIP_ID).map((i) => i.id)).toEqual([kept])
  await entry(d, 9 * 1440 + 10, bedtime({}))
  expect(d.store.openMindItems(PIP_ID)).toEqual([])
})
test('an id named both done and still counts as done', async () => {
  const d = deps([]); const id = d.store.addMindItem({ characterId: PIP_ID, kind: 'want', text: 'a roof', sinceMinutes: 0 })
  await entry(d, 100, bedtime({ done: [id], still: [id] }))
  expect(d.store.openMindItems(PIP_ID)).toEqual([])
})
test('a new item that says nearly the same renews the old one', async () => {
  const d = deps([]); const old = d.store.addMindItem({ characterId: PIP_ID, kind: 'promise', text: 'Meet Mira at the well at first light', sinceMinutes: 0 })
  await entry(d, 500, bedtime({ mind: [{ kind: 'promise', text: 'Meet Mira by the well at first light' }] }))
  const open = d.store.openMindItems(PIP_ID)
  expect(open).toHaveLength(1); expect(open[0].id).toBe(old)
  expect(open[0]).toMatchObject({ text: 'Meet Mira by the well at first light', keptMinutes: 500 })
})
test('an unreadable bedtime answer changes nothing, and the next one looks at the same lines', async () => {
  const d = deps([]); d.store.addLine(line({ minute: 3, text: 'early words' }))
  d.store.addMemory({ characterId: PIP_ID, text: 'pond words', kind: 'fact', sinceMinutes: 0 })
  d.world.minutes = 100
  const bad = scriptedClient([waitReply, 'nonsense'])
  await runTurn({ ...d, model: bad }, PIP_ID); await runReflection({ ...d, model: bad }, PIP_ID, true)
  expect(d.store.getFlag(`bedtime:${PIP_ID}`)).toBeNull(); expect(d.store.memories(PIP_ID)).toHaveLength(1)
  d.world.minutes = 200; d.store.addLine(line({ minute: 150, text: 'later words' }))
  const good = scriptedClient([waitReply, bedtime({})])
  await runTurn({ ...d, model: good }, PIP_ID); await runReflection({ ...d, model: good }, PIP_ID, true)
  expect(good.requests[1].user).toContain('early words')
  expect(d.store.getFlag(`bedtime:${PIP_ID}`)).toBe('200')
  d.world.minutes = 300; d.store.addLine(line({ minute: 250, text: 'newest words' }))
  const next = scriptedClient([waitReply, bedtime({})])
  await runTurn({ ...d, model: next }, PIP_ID); await runReflection({ ...d, model: next }, PIP_ID, true)
  expect(next.requests[1].user).not.toContain('early words'); expect(next.requests[1].user).toContain('newest words')
})
test('a bedtime entry is shown the memories that name the people of the day, not those that merely share words', async () => {
  const d = deps([]); const mo = addInhabitant(d.world, 'Mo', character(d.world, PIP_ID).at); const erin = addInhabitant(d.world, 'Erin', character(d.world, PIP_ID).at)
  for (const text of ['Mo owes me a fish.', 'Erin is kind.', 'Pip is kind.', 'a long wordy memory about weather and water and sky']) d.store.addMemory({ characterId: PIP_ID, text, kind: 'fact', sinceMinutes: 0 })
  d.store.addLine(line({ speakerId: mo.id, speaker: 'Mo', toId: PIP_ID, hearers: [PIP_ID], text: 'fish', place: 'somewhere' }))
  d.store.addLine(line({ toId: erin.id, hearers: [erin.id], text: 'hello', place: 'somewhere' }))
  const model = scriptedClient([waitReply, bedtime({})])
  await runTurn({ ...d, model }, PIP_ID); await runReflection({ ...d, model }, PIP_ID, true)
  const user = model.requests[1].user
  expect(user).toContain('Mo owes me a fish.'); expect(user).toContain('Erin is kind.')
  expect(user).not.toContain('Pip is kind.'); expect(user).not.toContain('wordy')
  expect(user).toContain('You said to Erin: "hello"')
})
test('what the day held beyond the turns shown is counted at bedtime only, even if a daytime entry saw it', async () => {
  const d = deps([...Array(15).fill(waitReply), bedtime({}), waitReply, waitReply, bedtime({})])
  for (let i = 0; i < 15; i++) { await runTurn(d, PIP_ID); advance(d.world, 30) }
  await runReflection(d, PIP_ID, false)
  expect(d.model.requests.at(-1)!.user).not.toContain('Earlier in the day')
  await runTurn(d, PIP_ID); advance(d.world, 30); await runTurn(d, PIP_ID); await runReflection(d, PIP_ID, true)
  expect(d.model.requests.at(-1)!.user).toContain('Earlier in the day you also did: staying still (15).')
})
test('a new item that says nearly the same renews an old one of another kind', async () => {
  const d = deps([]); const old = d.store.addMindItem({ characterId: PIP_ID, kind: 'worry', text: 'Meet Mira at the well at first light', sinceMinutes: 0 })
  await entry(d, 500, bedtime({ mind: [{ kind: 'promise', text: 'Meet Mira by the well at first light' }] }))
  expect(d.store.openMindItems(PIP_ID).map((i) => i.id)).toEqual([old])
})

test('a town asked to stop does not ask again after an unreadable reply, and the turn is still recorded', async () => {
  const d = deps(['nonsense', waitReply]); let stop = false
  const model = { requests: [] as unknown[], async complete(req: unknown) { this.requests.push(req); stop = true; return { text: 'nonsense', usage: { allowance: 0.01, inputTokens: 1, outputTokens: 1, billingSource: 'go' }, finishReason: 'stop' } } }
  const out = await runTurn({ ...d, model, stopping: () => stop } as typeof d, PIP_ID)
  expect(model.requests).toHaveLength(1)
  expect(JSON.parse(d.store.getTurn(out.turnId)!.decision).moves[0].action).toBe('wait')
})
