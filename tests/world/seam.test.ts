import { createWorld, character, advance, addEvent, PIP_ID } from '../../src/world/world.ts'
import type { Act } from '../../src/shared/types.ts'
import { manifest, observe, act, placeOf } from '../../src/world/seam.ts'
import { addInhabitant, home } from './helpers.ts'

const names = (o: ReturnType<typeof observe>) => o.available.map(a => a.name)
const firstSite = (w: ReturnType<typeof createWorld>) =>
  observe(w, PIP_ID).available.find(a => a.name === 'start_building')!.params.site[0]

test('the manifest carries the stance and every move', () => {
  expect(manifest('origin').stance).toBe('Nobody tells you what to do with your day.')
  expect(manifest('origin').fact).toBe('Only the things listed change the world. Saying or planning a thing does not do it.')
  expect(manifest('origin').moves.map((m) => m.name)).toContain('leave_note')
})
test('on day one Pip can start a building but has nothing to work on', () => {
  const o = observe(createWorld(1), PIP_ID)
  expect(names(o)).toContain('start_building')
  expect(names(o)).not.toContain('work_on')
  expect(o.cannot.some(c => c.startsWith('work_on'))).toBe(true)
  expect(o.clock).toBe('06:00, day 1')
  expect(o.environment).toBe('Early morning, dry.')
})
test('observations never leak ids', () => {
  const text = JSON.stringify(observe(createWorld(1), PIP_ID))
  expect(text).not.toMatch(/berry_bush|hollow_tree|"pip"/)
})
test('eating walks there, takes time, fills Pip up and is recorded', () => {
  const w = createWorld(1); character(w, PIP_ID).body.hunger = 0.7
  const r = act(w, PIP_ID, { action: 'eat', params: { target: 'the berry bush' } })
  expect(r).toMatchObject({ success: true, moodDelta: 0.2 })
  expect(r.minutes).toBe(20 + 3 * 7)                       // (12,12) to (8,9) is 7 tiles
  expect(character(w, PIP_ID).body.hunger).toBeCloseTo(0.05)
  expect(character(w, PIP_ID).busyUntil).toBe(w.minutes + r.minutes)
  expect(w.events.at(-1)!.text).toContain('Pip')
})
test('a building goes from site to finished', () => {
  const w = createWorld(1); const site = firstSite(w)
  const started = act(w, PIP_ID, { action: 'start_building',
    params: { site, purpose: 'home', name: 'First House', about: 'somewhere to be' } })
  expect(started.success).toBe(true)
  expect(w.buildings[0]).toMatchObject({ name: 'First House', purpose: 'home', workLeft: 2, workTotal: 2 })
  advance(w, started.minutes)
  const one = act(w, PIP_ID, { action: 'work_on', params: { target: 'First House' } })
  expect(one.moodDelta).toBeCloseTo(0.03); advance(w, one.minutes)
  const two = act(w, PIP_ID, { action: 'work_on', params: { target: 'First House' } })
  expect(two.moodDelta).toBeCloseTo(0.4)
  expect(w.buildings[0].workLeft).toBe(0)
  advance(w, two.minutes); character(w, PIP_ID).body.tiredness = 0.5
  const o = observe(w, PIP_ID)
  expect(o.available.find(a => a.name === 'sleep')?.params.target ?? []).toContain('First House')
})
test('a third building site is refused while two are unfinished', () => {
  const w = createWorld(1)
  for (let i = 0; i < 2; i++) {
    const r = act(w, PIP_ID, { action: 'start_building', params: { site: firstSite(w), purpose: 'other', name: `B${i}` } })
    advance(w, r.minutes)
  }
  expect(names(observe(w, PIP_ID))).not.toContain('start_building')
})
test('a finished building can be changed, keeping what was not mentioned', () => {
  const w = createWorld(1)
  advance(w, act(w, PIP_ID, { action: 'start_building', params: { site: firstSite(w), purpose: 'other', name: 'Hut', floors: '2' } }).minutes)
  w.buildings[0].workLeft = 0
  expect(act(w, PIP_ID, { action: 'change_building', params: { target: 'Hut', wall: 'blue', sign: 'HUT' } }).success).toBe(true)
  expect(w.buildings[0].recipe).toMatchObject({ wall: 'blue', sign: 'HUT', floors: 2, roof: 'pitched' })
})
test('pulling a building down removes it', () => {
  const w = createWorld(1)
  advance(w, act(w, PIP_ID, { action: 'start_building', params: { site: firstSite(w), purpose: 'other', name: 'Shed' } }).minutes)
  expect(act(w, PIP_ID, { action: 'pull_down', params: { target: 'Shed' } }).success).toBe(true)
  expect(w.buildings).toHaveLength(0)
})
// Review Focus 2
test.each([
  [{ action: 'fly', params: {} }],
  [{ action: 'work_on', params: { target: 'nothing' } }],
  [{ action: 'eat', params: { target: 'the pond' } }],
  [{ action: 'start_building', params: { site: 'the moon', purpose: 'home' } }],
  [{ action: 'start_building', params: { site: 'the middle of the plot', purpose: 'home', roof: 'thatched' } }],
])('a move that is not on offer is refused in words: %j', (move) => {
  const w = createWorld(1); const before = JSON.stringify(w.buildings)
  const r = act(w, PIP_ID, move)
  expect(r.success).toBe(false); expect(r.moodDelta).toBe(0)
  expect(r.message.length).toBeGreaterThan(5)
  expect(JSON.stringify(w.buildings)).toBe(before)
})
test('a busy or sleeping character cannot act', () => {
  const w = createWorld(1)
  act(w, PIP_ID, { action: 'wait', params: {} })
  expect(act(w, PIP_ID, { action: 'wait', params: {} }).success).toBe(false)
  advance(w, 15); character(w, PIP_ID).asleep = true
  expect(act(w, PIP_ID, { action: 'wait', params: {} }).success).toBe(false)
})
test('speech is cleaned and remembered on the character', () => {
  const w = createWorld(1)
  act(w, PIP_ID, { action: 'speak', params: { text: 'hello\u0000 plot' } })
  expect(character(w, PIP_ID).said).toBe('hello plot')
})

// Final review I3: a rested character is not offered sleep just because it is night.
test('sleep is not offered to a rested character at night', () => {
  const w = createWorld(1); w.minutes = 23 * 60; character(w, PIP_ID).body.tiredness = 0.05
  expect(names(observe(w, PIP_ID))).not.toContain('sleep')
  character(w, PIP_ID).body.tiredness = 0.2
  expect(names(observe(w, PIP_ID))).toContain('sleep')
})
// Found on the first live run: the model wrote "berry bush" and "middle of the plot", dropping "the".
test('a place named without its "the" is still understood', () => {
  const w = createWorld(1); character(w, PIP_ID).body.hunger = 0.7
  expect(act(w, PIP_ID, { action: 'eat', params: { target: 'berry bush' } }).success).toBe(true)
  expect(act(createWorld(1), PIP_ID, { action: 'start_building', params: { site: 'middle of the plot', purpose: 'home' } }).success).toBe(true)
  expect(act(createWorld(1), PIP_ID, { action: 'look_at', params: { target: 'The Pond' } }).success).toBe(true)
  expect(act(createWorld(1), PIP_ID, { action: 'look_at', params: { target: 'the moon' } }).success).toBe(false)
})

// ---- Stage 2: people, hearing, notes ----

test('speaking to someone is heard by everyone near, and leaves no memories', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID)
  const mo = addInhabitant(w, 'Mo', pip.at); const fen = addInhabitant(w, 'Fen', { x: pip.at.x + 1, y: pip.at.y })
  const r = act(w, PIP_ID, { action: 'speak', params: { to: 'Mo', text: 'Hello' } })
  expect(r.success).toBe(true); expect([...r.heardBy].sort()).toEqual([mo.id, fen.id].sort())
  expect(mo.talk[0]).toMatchObject({ from: 'Pip', mine: false, to: 'Mo', toYou: true, text: 'Hello', fresh: true })
  expect(fen.talk[0]).toMatchObject({ to: 'Mo', toYou: false, fresh: true })
  expect(pip.talk[0]).toMatchObject({ from: 'Pip', mine: true, to: 'Mo', text: 'Hello', fresh: false })
  expect(r.leaves).toEqual([])
  expect(observe(w, mo.id).conversation).toEqual(['Pip said to you: "Hello" (new)'])
  expect(observe(w, fen.id).conversation).toEqual(['Pip said to Mo: "Hello" (new)'])
  expect(observe(w, PIP_ID).conversation).toEqual(['You said to Mo: "Hello"'])
  expect(w.events.at(-1)).toMatchObject({ text: 'Pip said to Mo: "Hello"', speech: true })
})
test('both sides of a conversation are in the thread, in order, with what is new marked', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID); const mo = addInhabitant(w, 'Mo', pip.at)
  act(w, PIP_ID, { action: 'speak', params: { to: 'Mo', text: "Cold, isn't it?" } })
  act(w, mo.id, { action: 'speak', params: { to: 'Pip', text: 'Very.' } })
  expect(observe(w, PIP_ID).conversation).toEqual(['You said to Mo: "Cold, isn\'t it?"', 'Mo said to you: "Very." (new)'])
  expect(observe(w, mo.id).conversation).toEqual(['Pip said to you: "Cold, isn\'t it?" (new)', 'You said to Pip: "Very."'])
})
test('lines said to nobody in particular are worded so', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID); const mo = addInhabitant(w, 'Mo', pip.at)
  act(w, mo.id, { action: 'speak', params: { text: 'Hm.' } })
  expect(observe(w, PIP_ID).conversation).toEqual(['Mo said: "Hm." (new)'])
  expect(observe(w, mo.id).conversation).toEqual(['You said: "Hm."'])
})
test('speech is not among what happened for those out of earshot, and does not crowd out what did', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID); const mo = addInhabitant(w, 'Mo', pip.at); const fen = addInhabitant(w, 'Fen', { x: pip.at.x + 10, y: pip.at.y })
  act(w, PIP_ID, { action: 'speak', params: { to: 'Mo', text: 'Hello' } })
  expect(observe(w, fen.id).conversation).toEqual([]); expect(observe(w, fen.id).recentEvents.join()).not.toContain('Hello')
  expect(observe(w, mo.id).recentEvents).toEqual([])
})
test("what happened leaves out one's own doings and reaches back past speech", () => {
  const w = createWorld(1); addEvent(w, 'Mo ate at the berry bush', false, 'c9')
  for (let i = 0; i < 20; i++) addEvent(w, `Mo said: "${i}"`, true, 'c9')
  addEvent(w, 'Pip walked to the pond', false, PIP_ID)
  expect(observe(w, PIP_ID).recentEvents).toEqual(['Mo ate at the berry bush'])
})
test('an event done to someone is theirs to see, and a name that extends another is not mistaken for it', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID); const mo = addInhabitant(w, 'Mo', pip.at); addInhabitant(w, 'Pip Lane', pip.at)
  addEvent(w, 'Mo no longer has a home'); addEvent(w, 'Pip Lane ate at the berry bush', false, 'c9')
  expect(observe(w, mo.id).recentEvents).toEqual(['Mo no longer has a home', 'Pip Lane ate at the berry bush'])
  expect(observe(w, PIP_ID).recentEvents).toEqual(['Mo no longer has a home', 'Pip Lane ate at the berry bush'])
  expect(act(w, PIP_ID, { action: 'wait', params: {} }).success).toBe(true)
  expect(w.events.at(-1)!.by).toBe(PIP_ID); expect(observe(w, PIP_ID).recentEvents).toHaveLength(2)
})
test('who is around says who can hear', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID)
  addInhabitant(w, 'Mo', { x: pip.at.x + 2, y: pip.at.y }); addInhabitant(w, 'Fen', { x: pip.at.x + 9, y: pip.at.y })
  const dot = addInhabitant(w, 'Dot', { x: pip.at.x + 1, y: pip.at.y }); dot.asleep = true
  expect(observe(w, PIP_ID).people).toEqual(["Dot, in arm's reach, asleep", 'Mo, a few steps away, near enough to hear you, idle', 'Fen, a walk away, idle'])
})
test('speaking to someone out of earshot is said aloud all the same', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID)
  addInhabitant(w, 'Old Wren', { x: pip.at.x + 10, y: pip.at.y }); const mo = addInhabitant(w, 'Mo', pip.at)
  const r = act(w, PIP_ID, { action: 'speak', params: { to: 'Wren', text: 'Morning' } })
  expect(r).toMatchObject({ success: true, moodDelta: 0, heardBy: [mo.id], addressed: null })
  expect(r.message).toBe('You say: "Morning" Old Wren is too far off to hear you.')
  expect(r.spoken).toMatchObject({ text: 'Morning', toId: null, hearers: [mo.id] })
})
test('speaking to a sleeper, to nobody near, and to nobody the town knows', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID); const mo = addInhabitant(w, 'Mo', pip.at); mo.asleep = true
  const say = (to: string) => { pip.busyUntil = 0; return act(w, PIP_ID, { action: 'speak', params: { to, text: 'Hello' } }) }
  expect(say('Mo')).toMatchObject({ success: true, message: 'You say: "Hello" Mo is asleep.' })
  expect(say('anyone').message).toBe('You say: "Hello" Nobody is near enough to hear.')
  expect(say('Bertram').message).toBe('You say: "Hello" There is nobody here called Bertram. Nobody is near enough to hear.')
})
test.each(['everyone', 'Everybody.', 'ALL', 'Anyone!', 'anyone,'])('speaking to %j is speaking to anyone', (to) => {
  const w = createWorld(1); const pip = character(w, PIP_ID); const mo = addInhabitant(w, 'Mo', pip.at)
  const r = act(w, PIP_ID, { action: 'speak', params: { to, text: 'Hello' } })
  expect(r).toMatchObject({ success: true, addressed: null, heardBy: [mo.id], message: 'You say: "Hello"' })
})
test('a name that fits two people is said to anyone', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID); addInhabitant(w, 'Old Fen', pip.at); addInhabitant(w, 'Fen Lane', pip.at)
  const r = act(w, PIP_ID, { action: 'speak', params: { to: 'Fen', text: 'Hello' } })
  expect(r.addressed).toBeNull(); expect(r.heardBy).toHaveLength(2)
})
test('speech and notes hold 400 characters and end whole', () => {
  const w = createWorld(1); const long = 'This is one sentence of it. '.repeat(30)
  act(w, PIP_ID, { action: 'speak', params: { text: long } })
  expect(character(w, PIP_ID).said.length).toBeLessThanOrEqual(400); expect(character(w, PIP_ID).said.endsWith('.')).toBe(true)
  character(w, PIP_ID).busyUntil = 0
  act(w, PIP_ID, { action: 'leave_note', params: { text: long } })
  const note = w.notes.at(-1)!.text
  expect(note.length).toBeLessThanOrEqual(400); expect(note.endsWith('.')).toBe(true)
})
test('only speech carries a spoken record, with the place it was said', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID)
  expect(act(w, PIP_ID, { action: 'speak', params: { text: 'Hi' } }).spoken).toEqual({ text: 'Hi', toId: null, hearers: [], place: placeOf(w, pip) })
  pip.busyUntil = 0
  expect(act(w, PIP_ID, { action: 'wait', params: {} }).spoken).toBeNull()
})
test('a note left at the pond is seen by whoever stands there', () => {
  const w = createWorld(1)
  act(w, PIP_ID, { action: 'move_to', params: { target: 'the pond' } }); character(w, PIP_ID).busyUntil = 0
  const r = act(w, PIP_ID, { action: 'leave_note', params: { text: 'Gone fishing' } })
  expect(r.success).toBe(true)
  const pond = w.features.find((f) => f.kind === 'pond')!
  const there = addInhabitant(w, 'Mo', pond.at); const away = addInhabitant(w, 'Fen', { x: pond.at.x + 5, y: pond.at.y })
  expect(observe(w, there.id).notes).toEqual(['A note at the pond from Pip: "Gone fishing"'])
  expect(observe(w, away.id).notes).toEqual([])
})
test('an empty note is refused', () => {
  const r = act(createWorld(1), PIP_ID, { action: 'leave_note', params: { text: '  ' } })
  expect(r).toMatchObject({ success: false, message: 'Nothing was written: the note had no words. Put them in "text".' })
})
test('an empty speech is refused as missing words, not as a failing voice', () => {
  const r = act(createWorld(1), PIP_ID, { action: 'speak', params: { to: 'anyone' } })
  expect(r).toMatchObject({ success: false, message: 'Nothing was said: there were no words. Put them in "text".' })
})
test('notes beyond forty push out the oldest', () => {
  const w = createWorld(1)
  for (let i = 0; i < 41; i++) {
    character(w, PIP_ID).busyUntil = 0
    expect(act(w, PIP_ID, { action: 'leave_note', params: { text: `note ${i}` } }).success).toBe(true)
  }
  expect(w.notes).toHaveLength(40); expect(w.notes[0].text).toBe('note 1')
})
test('an inhabitant is not offered building moves and learns Pip built the town', () => {
  const w = createWorld(1); const mo = addInhabitant(w, 'Mo', { x: 3, y: 3 })
  const offered = names(observe(w, mo.id))
  expect(offered).toEqual(expect.arrayContaining(['move_to', 'look_at', 'speak', 'leave_note', 'wait']))
  expect(offered).not.toContain('start_building'); expect(observe(w, mo.id).cannot.join()).not.toContain('start_building')
  expect(manifest('inhabitant').description).toContain('Pip, a seedling, built everything else here')
  expect(manifest('inhabitant').moves.map((m) => m.name)).not.toContain('start_building')
  expect(observe(w, mo.id).home).toBe('You have no home.')
  expect(observe(w, PIP_ID).home).toBe('You have no home.')
})
test('everyone sees who else is around', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID)
  const mo = addInhabitant(w, 'Mo', { x: pip.at.x + 2, y: pip.at.y }); mo.asleep = true
  expect(observe(w, PIP_ID).people).toEqual(['Mo, a few steps away, asleep'])
  expect(observe(w, mo.id).people).toEqual(['Pip, a few steps away, idle'])
})
test('Pip can walk to an inhabitant by name', () => {
  const w = createWorld(1); const mo = addInhabitant(w, 'Mo', { x: 3, y: 3 })
  expect(act(w, PIP_ID, { action: 'move_to', params: { target: 'mo' } }).success).toBe(true)
  expect(character(w, PIP_ID).at).toEqual(mo.at)
})
test('a home tells an inhabitant who built it and who lives there', () => {
  const w = createWorld(1)
  w.buildings.push({ id: 'b1', name: 'Burrow', purpose: 'home', about: 'a snug home', at: { x: 2, y: 2 }, workLeft: 0, workTotal: 3, startedDay: 1, facility: null, builtBy: 'origin', closed: false, repairLeft: 0,
    recipe: { footprint: 1, floors: 1, wall: 'cream', roof: 'flat', roofColour: 'red', door: true, windows: 0, sign: '', extras: [] } })
  const mo = addInhabitant(w, 'Mo', { x: 2, y: 2 }); mo.homeId = 'b1'
  const r = act(w, mo.id, { action: 'look_at', params: { target: 'Burrow' } })
  expect(r.message).toBe('Burrow: a snug home. Pip built it. Home to you.')
  expect(observe(w, mo.id).home).toBe('Your home is Burrow.')
  character(w, PIP_ID).busyUntil = 0
  expect(act(w, PIP_ID, { action: 'look_at', params: { target: 'Burrow' } }).message).toBe('Burrow: a snug home. You built it. Home to Mo.')
})
test('every result says who heard it and what it leaves behind', () => {
  const r = act(createWorld(1), PIP_ID, { action: 'wait', params: {} })
  expect(r).toMatchObject({ heardBy: [], leaves: [], created: null })
  const refused = act(createWorld(1), PIP_ID, { action: 'fly', params: {} })
  expect(refused).toMatchObject({ heardBy: [], leaves: [], created: null })
})

// ---- Stage 3: homes for the homeless ----
test('Pip can offer a homeless inhabitant a home', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID)
  const burrow = home(w, 'Burrow'); const bram = addInhabitant(w, 'Bram', pip.at)
  expect(observe(w, PIP_ID).available.find((m) => m.name === 'offer_home')!.params).toEqual({ who: ['Bram'], home: ['Burrow'] })
  const r = act(w, PIP_ID, { action: 'offer_home', params: { who: 'bram', home: 'burrow' } })
  expect(r).toMatchObject({ success: true, message: 'Bram will live at Burrow.' })
  expect(bram.homeId).toBe(burrow.id)
  expect(r.leaves).toEqual([
    { characterId: PIP_ID, text: 'I gave Bram a home at Burrow.', kind: 'person' },
    { characterId: bram.id, text: 'Pip gave me a home at Burrow.', kind: 'person' },
  ])
  expect(w.events.at(-1)!.text).toBe('Pip offered Bram a home at Burrow')
  expect(observe(w, PIP_ID).cannot).toContain('offer_home: nobody near needs a home')
  expect(observe(w, bram.id).available.map((m) => m.name)).not.toContain('offer_home')
})

test('a refused move costs no mood, is no event, and says what would work', () => {
  const w = createWorld(1); const before = { mood: character(w, PIP_ID).body.mood, events: w.events.length }
  const moves: Act[] = [{ action: 'fly', params: {} }, { action: 'look_at', params: { target: 'the moon' } }, { action: 'start_building', params: { site: 'nowhere', purpose: 'home' } }]
  for (const move of moves) {
    const r = act(w, PIP_ID, move)
    expect(r).toMatchObject({ success: false, moodDelta: 0, minutes: 0 }); expect(r.message.length).toBeGreaterThan(10)
  }
  expect(character(w, PIP_ID).body.mood).toBe(before.mood); expect(w.events).toHaveLength(before.events)
  expect(act(w, PIP_ID, { action: 'look_at', params: { target: 'the moon' } }).message).toContain('the pond')
})
test('a new building cannot take the name of the open ground', () => {
  const w = createWorld(1)
  for (const name of ['The Open Ground', 'open ground']) {
    expect(act(w, PIP_ID, { action: 'start_building', params: { site: firstSite(w), purpose: 'home', name } }).success).toBe(true)
    character(w, PIP_ID).busyUntil = 0
  }
  expect(w.buildings.map((b) => b.name)).toEqual(['The Open Ground 2', 'open ground 3'])
})
test('a closed building says so, privately', () => {
  const w = createWorld(1); home(w, 'Snug', { closed: true }); character(w, PIP_ID).body.tiredness = 0.9
  const events = w.events.length
  expect(act(w, PIP_ID, { action: 'sleep', params: { target: 'Snug' } }).message).toBe('Snug is closed.')
  expect(w.events).toHaveLength(events)
})
test('a move finds someone by part of their name', () => {
  const w = createWorld(1); addInhabitant(w, 'Old Wren', { x: 3, y: 3 })
  expect(act(w, PIP_ID, { action: 'move_to', params: { target: 'Wren.' } }).message).toBe('You walk to Old Wren.')
})
test('a part that fits two places is asked about, not guessed', () => {
  const w = createWorld(1); addInhabitant(w, 'Old Wren', { x: 3, y: 3 }); addInhabitant(w, 'Young Wren', { x: 4, y: 4 })
  const r = act(w, PIP_ID, { action: 'move_to', params: { target: 'Wren' } })
  expect(r.success).toBe(false); expect(r.message).toBe('"Wren" could be Old Wren or Young Wren. Say which.')
})
