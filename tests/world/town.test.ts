import { advance, character, createWorld, PIP_ID } from '../../src/world/world.ts'
import { act, manifest, observe } from '../../src/world/seam.ts'
import { homeless, homesWithRoom } from '../../src/world/people.ts'
import { OPEN } from '../../src/world/beds.ts'
import { inWorldDay } from '../../src/world/clock.ts'
import { townLines } from '../../src/world/town.ts'
import type { Building, Character, World } from '../../src/shared/types.ts'
import { addInhabitant, home } from './helpers.ts'

const recipe = (floors: 1 | 2 | 3, footprint: 1 | 2 | 3 = 1): Building['recipe'] =>
  ({ footprint, floors, wall: 'cream', roof: 'flat', roofColour: 'red', door: true, windows: 0, sign: '', extras: [] })
const line = (w: World, start: string) => townLines(w).find((text) => text.startsWith(start))
const housed = (w: World, name: string, b: Building) => { const c = addInhabitant(w, name, b.at); c.homeId = b.id; return c }
const doing = (w: World, action: string, params: Record<string, string>) => { character(w, PIP_ID).busyUntil = 0; return act(w, PIP_ID, { action, params }) }
const offered = (w: World, name: string) => observe(w, PIP_ID).available.find((m) => m.name === name)

// ---- what Pip sees ----
test('Pip sees how the town stands', () => {
  const w = createWorld(1); const first = home(w, 'The First Sleep'); home(w, 'The Inn', { purpose: 'other', at: { x: 20, y: 20 }, workLeft: 2 })
  housed(w, 'Old Wren', first)
  const mo = addInhabitant(w, 'Mo', { x: 3, y: 3 }); mo.outDay = 1; addInhabitant(w, 'Fen', { x: 4, y: 4 })
  expect(observe(w, PIP_ID).town).toEqual([
    'No home: you, Mo, Fen',
    'Homes: The First Sleep, 1 bed, taken by Old Wren',
    'No home has a free bed, so nobody can be given one or brought to life.',
    'Slept in the open last night: Mo',
    'Unfinished: The Inn. Broken: none.',
    expect.stringMatching(/^Room to build: the middle of the plot \(up to 3 wide\), /),
    'It sits badly with you that two others have no home.',
  ])
  expect(observe(w, mo.id).town).toEqual([])
})
test('with everyone housed the last line and the beds line are gone', () => {
  const w = createWorld(1); const snug = home(w, 'Snug', { recipe: recipe(2) }); housed(w, 'Mo', snug)
  expect(townLines(w)).toEqual([
    'No home: you', 'Homes: Snug, 2 beds, 1 free, taken by Mo', 'Unfinished: none. Broken: none.', expect.stringMatching(/^Room to build: /),
  ])
  character(w, PIP_ID).homeId = snug.id
  expect(homesWithRoom(w)).toEqual([])
  expect(townLines(w)).toEqual(['Homes: Snug, 2 beds, taken by you and Mo', 'Unfinished: none. Broken: none.', expect.stringMatching(/^Room to build: /)])
})
test('the beds line stands while Pip alone has no home and none has room', () => {
  const w = createWorld(1); housed(w, 'Mo', home(w, 'Snug'))
  expect(line(w, 'No home has')).toBe('No home has a free bed, so nobody can be given one or brought to life.')
  expect(line(w, 'It sits badly')).toBeUndefined(); expect(homeless(w)).toEqual([])
})
test('homes are told with their beds, and a closed or broken one offers none', () => {
  const w = createWorld(1); expect(line(w, 'Homes')).toBe('Homes: none')
  const snug = home(w, 'Snug', { recipe: recipe(3) }); housed(w, 'Mo', snug); housed(w, 'Fen', snug)
  home(w, 'Nook', { recipe: recipe(2) })
  const shut = home(w, 'Den', { closed: true }); housed(w, 'Dot', shut)
  home(w, 'Hut', { repairLeft: 1, recipe: recipe(2) }); home(w, 'Half', { workLeft: 1 }); home(w, 'The Shop', { purpose: 'other', repairLeft: 2 })
  expect(line(w, 'Homes')).toBe('Homes: Snug, 3 beds, 1 free, taken by Mo and Fen; Nook, 2 beds, 2 free; Den, closed, 1 bed, taken by Dot; Hut, broken, 2 beds')
  expect(line(w, 'Unfinished')).toBe('Unfinished: Half. Broken: Hut, The Shop.')
  expect(line(w, 'No home:')).toBe('No home: you')                         // those of a closed home have one
})
test('a closed or broken home does not count as one with a free bed', () => {
  const w = createWorld(1); home(w, 'Den', { closed: true }); home(w, 'Hut', { repairLeft: 1 })
  expect(line(w, 'No home has')).toBeDefined()
})
test('what sits badly is counted in words', () => {
  const w = createWorld(1); addInhabitant(w, 'Mo', { x: 3, y: 3 })
  expect(townLines(w).at(-1)).toBe('It sits badly with you that one other has no home.')
  for (let i = 2; i <= 13; i++) addInhabitant(w, `N${i}`, { x: 3, y: 3 })
  expect(townLines(w).at(-1)).toBe('It sits badly with you that 13 others have no home.')
})
test('who slept out last night is told all day, and till six the day after', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID); const mo = addInhabitant(w, 'Mo', { x: 3, y: 3 }); addInhabitant(w, 'Fen', { x: 3, y: 3 })
  pip.outDay = 2; mo.outDay = 2
  const told = (day: number, hour: number) => { w.minutes = (day - 1) * 1440 + hour * 60; return line(w, 'Slept') }
  expect(told(2, 7)).toBe('Slept in the open last night: you, Mo'); expect(told(2, 23)).toBeDefined()
  expect(told(3, 5)).toBeDefined(); expect(told(3, 6)).toBeUndefined()
  // Asleep again tonight, in the open or in a bed: last night was still spent out.
  told(3, 2); mo.asleep = true; mo.sleepsAt = OPEN
  expect(line(w, 'Slept')).toBe('Slept in the open last night: you, Mo')
  mo.sleepsAt = w.features.find((f) => f.kind === 'hollow_tree')!.id
  expect(line(w, 'Slept')).toBe('Slept in the open last night: you, Mo')
})
test('a plot with no room says so', () => {
  const w = createWorld(1); home(w, 'Field', { at: { x: 0, y: 0 }, recipe: { ...recipe(1), footprint: 24 as 3 } })
  expect(line(w, 'Room')).toBe('Room to build: none')
})

// ---- where to build ----
/** A world where north of the pond holds one, and the middle of the plot three. */
function tight(): World { const w = createWorld(1); home(w, 'Snug', { at: { x: 11, y: 13 } }); return w }
test('a site too small names those that would do', () => {
  const w = tight(); const start = (footprint: string) => doing(w, 'start_building', { site: 'north of the pond', purpose: 'home', footprint })
  const two = start('2'); expect(two.success).toBe(false)
  expect(two.message).toMatch(/^There is only room for a footprint of 1 at north of the pond\. These have room for 2: the middle of the plot, .*\.$/)
  expect(two.message).not.toMatch(/2: .*north of the pond/)
  expect(w.buildings).toHaveLength(1); expect(start('1').success).toBe(true)
})
test('a site too small with nothing larger anywhere says so', () => {
  const w = createWorld(1)
  // Every second column is built up, so nothing wider than one fits.
  for (let x = 0; x < 24; x += 2) for (let y = 0; y < 24; y++) home(w, `Post ${x} ${y}`, { purpose: 'other', at: { x: x + 1, y } })
  const site = offered(w, 'start_building')!.params.site[0]
  expect(doing(w, 'start_building', { site, purpose: 'home', footprint: '2' }).message)
    .toBe(`There is only room for a footprint of 1 at ${site}. None of the places on offer has room for 2.`)
})
test('a site copied with what fits beside it is still the site', () => {
  const w = tight()
  for (const site of ['north of the pond (1 wide)', 'The middle of the plot (up to 3 wide).']) {
    expect(doing(w, 'start_building', { site, purpose: 'other', name: site.slice(0, 5) }).success).toBe(true)
  }
  expect(w.buildings.map((b) => b.at)).toEqual([{ x: 11, y: 13 }, { x: 11, y: 12 }, { x: 12, y: 12 }])
  expect(doing(tight(), 'start_building', { site: 'the moon (up to 3 wide)', purpose: 'other' }).message).toMatch(/^For site you gave "the moon \(up to 3 wide\)"\. Choose one of: /)
})
test('what fits is said beside the choices, which stay plain names', () => {
  const offer = offered(tight(), 'start_building')!
  expect(offer.params.site).toContain('north of the pond')
  expect(offer.say!.site).toContain('the middle of the plot (up to 3 wide)'); expect(offer.say!.site).toContain('north of the pond (1 wide)')
})

// ---- homes ----
test('Pip can claim a home with room from anywhere, and give it up for another', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID); const snug = home(w, 'Snug'); const at = { ...pip.at }
  expect(observe(w, PIP_ID).home).toBe('You have no home.')
  const r = act(w, PIP_ID, { action: 'claim_home', params: { home: 'Snug' } })
  expect(r).toMatchObject({ success: true, moodDelta: 0, minutes: 10, leaves: [{ characterId: PIP_ID, text: 'I live at Snug now.', kind: 'moment' }] })
  expect(pip.at).toEqual(at); expect(w.events.at(-1)).toMatchObject({ text: 'Pip will live at Snug', by: PIP_ID })
  expect(observe(w, PIP_ID).home).toBe('Your home is Snug.'); expect(homesWithRoom(w)).toEqual([])
  const nook = home(w, 'Nook', { recipe: recipe(2), at: { x: 20, y: 20 } })
  expect(offered(w, 'claim_home')!.params.home).toEqual(['Nook'])
  expect(doing(w, 'claim_home', { home: 'Nook' }).success).toBe(true)
  expect(pip.homeId).toBe(nook.id); expect(homesWithRoom(w)).toEqual([snug, nook])
  // Nook still has a bed free, but it is Pip's already.
  expect(offered(w, 'claim_home')!.params.home).toEqual(['Snug'])
  expect(doing(w, 'claim_home', { home: 'Nook' })).toMatchObject({ success: false, moodDelta: 0 })
})
test('a home is not offered to claim when full, shut or unfinished, and never to an inhabitant', () => {
  const w = createWorld(1); housed(w, 'Mo', home(w, 'Snug')); home(w, 'Den', { closed: true }); home(w, 'Hut', { repairLeft: 1 }); home(w, 'Half', { workLeft: 1 })
  expect(offered(w, 'claim_home')).toBeUndefined(); expect(observe(w, PIP_ID).cannot).toContain('claim_home: no home has a free bed')
  const nook = home(w, 'Nook'); const fen = addInhabitant(w, 'Fen', { x: 3, y: 3 })
  expect(observe(w, fen.id).available.map((m) => m.name)).not.toContain('claim_home')
  expect(act(w, fen.id, { action: 'claim_home', params: { home: 'Nook' } }).success).toBe(false); expect(fen.homeId).toBeNull()
  character(w, PIP_ID).homeId = nook.id
  expect(observe(w, PIP_ID).cannot).toContain('claim_home: no other home has a free bed')
})
test("Pip's home has a bed for Pip, and is lost when pulled down", () => {
  const w = createWorld(1); home(w, 'Snug'); doing(w, 'claim_home', { home: 'Snug' }); const mo = addInhabitant(w, 'Mo', { x: 3, y: 3 }); mo.body.tiredness = 0.6
  expect(observe(w, mo.id).available.find((m) => m.name === 'sleep')!.params.target).not.toContain('Snug')
  doing(w, 'pull_down', { target: 'Snug' })
  expect(character(w, PIP_ID).homeId).toBeNull(); expect(line(w, 'No home:')).toBe('No home: you, Mo')
  expect(observe(w, PIP_ID).recentEvents).toContain('Pip no longer has a home')
})
test('a home Pip lives in is home to you, when Pip looks at it', () => {
  const w = createWorld(1); const snug = home(w, 'Snug', { recipe: recipe(2) }); doing(w, 'claim_home', { home: 'Snug' }); const mo = housed(w, 'Mo', snug)
  expect(doing(w, 'look_at', { target: 'Snug' }).message).toBe('Snug: a home. You built it. Home to you and Mo.')
  expect(act(w, mo.id, { action: 'look_at', params: { target: 'Snug' } }).message).toBe('Snug: a home. Pip built it. Home to Pip and you.')
})
test('what is off the table for want of beds says so', () => {
  const w = createWorld(1); w.populationLimit = 3; const snug = home(w, 'Snug'); housed(w, 'Mo', snug)
  const cannot = () => observe(w, PIP_ID).cannot
  expect(cannot()).toContain('create_inhabitant: no home has a free bed for someone new')
  expect(cannot()).toContain('offer_home: nobody near needs a home')
  const fen = addInhabitant(w, 'Fen', { x: 23, y: 23 })                     // far off, and no bed to give
  expect(cannot()).toContain('offer_home: no home has a free bed')
  fen.at = { ...character(w, PIP_ID).at }; expect(cannot()).toContain('offer_home: no home has a free bed')
  home(w, 'Nook'); expect(offered(w, 'offer_home')!.params).toEqual({ who: ['Fen'], home: ['Nook'] })
})

// ---- Pip's mood ----
test('housing someone lifts Pip by 0.2 and finishing a home by 0.4, anything else by 0.3', () => {
  const w = createWorld(1); w.populationLimit = 3; const snug = home(w, 'Snug', { recipe: recipe(2) }); addInhabitant(w, 'Mo', character(w, PIP_ID).at)
  expect(doing(w, 'offer_home', { who: 'Mo', home: 'Snug' }).moodDelta).toBe(0.2)
  expect(doing(w, 'create_inhabitant', { name: 'Fen', who: 'Fen is shy.', traits: 'shy', colour: 'blue', mark: 'hat', home: 'Snug' }).moodDelta).toBe(0.2)
  expect(homesWithRoom(w)).not.toContain(snug)
  for (const [name, purpose, lift] of [['Nook', 'home', 0.4], ['The Kitchen', 'food', 0.3], ['The Shed', 'other', 0.3]] as const) {
    home(w, name, { purpose, workLeft: 1 })
    expect(doing(w, 'work_on', { target: name })).toMatchObject({ success: true, moodDelta: lift, message: `You finish ${name}. It stands.` })
  }
  home(w, 'Hut', { repairLeft: 1 }); expect(doing(w, 'work_on', { target: 'Hut' }).moodDelta).toBe(0.2)
})

/** Pip and someone without a home, at an hour of day 2. The day before has been minded, as it is in a running town. */
function morning(hour: number, minute = 0): { w: World; pip: Character } {
  const w = createWorld(1); addInhabitant(w, 'Mo', { x: 3, y: 3 }); const pip = character(w, PIP_ID)
  w.minutes = 1440 + hour * 60 + minute; w.weatherHeldUntil = 1e9; pip.mindedDay = 1
  return { w, pip }
}
/** Moves the world on a minute at a time and returns how much mood jumped, drift aside. */
function jump(w: World, pip: Character, minutes: number): number {
  let total = 0
  for (let i = 0; i < minutes; i++) { const before = pip.body.mood; advance(w, 1); total += pip.body.mood - before * 0.9 ** (1 / 60) }
  return total
}
/** Puts Pip to sleep so that it wakes on the next minute. */
const aboutToWake = (w: World, pip: Character, over: Partial<Character> = {}) =>
  Object.assign(pip, { asleep: true, sleepsAt: w.features.find((f) => f.kind === 'hollow_tree')!.id, ...over, body: { ...pip.body, tiredness: 0.04 } })

test('a morning with someone homeless weighs on Pip once a day', () => {
  const { w, pip } = morning(5); Object.assign(pip, { asleep: true, sleepsAt: 'f2', body: { ...pip.body, tiredness: 0.05 + 0.12 * 2 } })
  expect(jump(w, pip, 119)).toBeCloseTo(0, 6); expect(pip.asleep).toBe(true)  // six o'clock asleep is nothing
  expect(jump(w, pip, 3)).toBeCloseTo(-0.15, 6); expect(pip.asleep).toBe(false)
  pip.body.tiredness = 0; expect(jump(w, pip, 60)).toBeCloseTo(0, 6)
  aboutToWake(w, pip); expect(jump(w, pip, 5)).toBeCloseTo(0.1, 6)            // a nap later the same day
})
test('waking before six lifts as usual, and six itself weighs', () => {
  const { w, pip } = morning(4); expect(pip.mindedDay).toBe(inWorldDay(w.minutes))
  aboutToWake(w, pip); expect(jump(w, pip, 5)).toBeCloseTo(0.1, 6); expect(pip.asleep).toBe(false)
  expect(jump(w, pip, 110)).toBeCloseTo(0, 6)                                 // 05:55
  expect(jump(w, pip, 10)).toBeCloseTo(-0.15, 6)
  expect(jump(w, pip, 300)).toBeCloseTo(0, 6)
})
test('a bad night is not added to a bad morning', () => {
  const { w, pip } = morning(7)
  aboutToWake(w, pip, { sleepsAt: OPEN, wetSleep: true, stormSleep: true })
  expect(jump(w, pip, 3)).toBeCloseTo(-0.15, 6); expect(pip.asleep).toBe(false)
})
test('only others weigh: Pip alone without a home wakes as usual, and so does anyone else', () => {
  const { w, pip } = morning(7); const mo = w.characters[1]; mo.homeId = home(w, 'Snug').id
  aboutToWake(w, pip); expect(jump(w, pip, 3)).toBeCloseTo(0.1, 6); expect(pip.homeId).toBeNull()
  const other = morning(7); const them = other.w.characters[1]
  other.pip.mindedDay = 2; Object.assign(them, { asleep: true, sleepsAt: 'f2', body: { ...them.body, tiredness: 0.04 } })
  expect(jump(other.w, them, 3)).toBeCloseTo(0.1, 6); expect(them.mindedDay).toBe(-1)
  const awake = morning(5, 55); expect(jump(awake.w, awake.w.characters[1], 10)).toBeCloseTo(0, 6)
})
test('a first waking with everyone housed is the one that counts for the day', () => {
  const { w, pip } = morning(7); const mo = w.characters[1]; mo.homeId = home(w, 'Snug').id
  aboutToWake(w, pip); jump(w, pip, 3)
  mo.homeId = null; aboutToWake(w, pip); expect(jump(w, pip, 3)).toBeCloseTo(0.1, 6)
})
test('waking on the stroke of six weighs once, and a day never minded weighs at the first waking', () => {
  const { w, pip } = morning(5, 59)
  aboutToWake(w, pip); expect(jump(w, pip, 10)).toBeCloseTo(-0.15, 6); expect(pip.asleep).toBe(false)
  const old = morning(14); old.pip.mindedDay = -1
  expect(jump(old.w, old.pip, 30)).toBeCloseTo(0, 6)                          // loaded awake: nothing until the next morning
  aboutToWake(old.w, old.pip); expect(jump(old.w, old.pip, 3)).toBeCloseTo(-0.15, 6)
})
test('the glossary says a home has a bed for each floor', () => {
  for (const tier of ['origin', 'inhabitant'] as const) expect(manifest(tier).glossary.join()).toContain('one bed for each floor')
})
