import { advance, character, createWorld, migrateWorld, PIP_ID } from '../../src/world/world.ts'
import { act, observe } from '../../src/world/seam.ts'
import { OPEN, bedAt, bedsFor, inBed, sleptOutText } from '../../src/world/beds.ts'
import { breakBuilding, setClosed } from '../../src/world/owner.ts'
import type { Character, World } from '../../src/shared/types.ts'
import { addInhabitant, home } from './helpers.ts'

const plain = { footprint: 1, floors: 1, wall: 'cream', roof: 'flat', roofColour: 'red', door: true, windows: 0, sign: '', extras: [] } as const
const recipe = (floors: 1 | 2 | 3) => ({ ...plain, floors, extras: [] })
const tree = (w: World) => w.features.find((f) => f.kind === 'hollow_tree')!
const sleepChoices = (w: World, c: Character) => observe(w, c.id).available.find((m) => m.name === 'sleep')!.params.target
const names = (w: World, c: Character) => bedsFor(w, c).map((b) => b.name)

/** Lies down tired at a place, with the weather held, and sleeps until waking. Returns the minutes it took. */
function sleepThrough(w: World, c: Character, where: string, rain: World['rain'] = 0, tiredness = 0.6): number {
  c.busyUntil = 0; c.body.tiredness = tiredness; c.body.mood = 0; w.rain = rain; w.weatherHeldUntil = w.minutes + 5000
  expect(act(w, c.id, { action: 'sleep', params: { target: where } }).success).toBe(true)
  const from = w.minutes
  while (c.asleep) { advance(w, 1); if (w.minutes - from > 3000) throw new Error('never woke') }
  return w.minutes - from
}

test('a home sleeps its residents, and free beds go to whoever comes first', () => {
  const w = createWorld(1); const snug = home(w, 'Snug', { recipe: recipe(2) })
  const [wren, mo, fen] = ['Wren', 'Mo', 'Fen'].map((n) => addInhabitant(w, n, snug.at)); wren.homeId = snug.id
  expect(names(w, mo)).toContain('Snug'); mo.asleep = true; mo.sleepsAt = snug.id
  expect(names(w, fen)).not.toContain('Snug'); expect(names(w, wren)).toContain('Snug')
})
test('a resident\'s bed is theirs while they are out, and an unfinished, closed or broken home has none', () => {
  const w = createWorld(1); const snug = home(w, 'Snug')
  const wren = addInhabitant(w, 'Wren', { x: 20, y: 20 }); wren.homeId = snug.id; const mo = addInhabitant(w, 'Mo', snug.at)
  expect(names(w, mo)).toEqual(['the hollow tree']); expect(names(w, wren)).toContain('Snug')
  snug.closed = true; expect(names(w, wren)).toEqual(['the hollow tree']); snug.closed = false
  snug.repairLeft = 1; expect(names(w, wren)).toEqual(['the hollow tree']); snug.repairLeft = 0
  snug.workLeft = 1; expect(names(w, wren)).toEqual(['the hollow tree'])
})
test('beds are listed nearest first, with their ids', () => {
  const w = createWorld(1); const far = home(w, 'Far', { at: { x: 22, y: 22 } }); const near = home(w, 'Near', { at: { x: 2, y: 2 } })
  const mo = addInhabitant(w, 'Mo', { x: 2, y: 3 })
  expect(bedsFor(w, mo).map((b) => b.id)).toEqual([near.id, tree(w).id, far.id])
})
test('the hollow tree holds one, and the open ground is always offered', () => {
  const w = createWorld(1); const mo = addInhabitant(w, 'Mo', { x: 2, y: 2 }); const fen = addInhabitant(w, 'Fen', { x: 3, y: 2 })
  fen.body.tiredness = 0.6
  expect(sleepChoices(w, fen)).toEqual(['the hollow tree', 'the open ground'])
  mo.asleep = true; mo.sleepsAt = tree(w).id
  expect(sleepChoices(w, fen)).toEqual(['the open ground'])
})
test('a bed gone by the time they get there means the open, not a refusal', () => {
  const w = createWorld(1); const mo = addInhabitant(w, 'Mo', { x: 2, y: 2 }); const fen = addInhabitant(w, 'Fen', { x: 3, y: 2 })
  fen.body.tiredness = 0.6; mo.asleep = true; mo.sleepsAt = tree(w).id
  const r = act(w, fen.id, { action: 'sleep', params: { target: 'the hollow tree' } })
  expect(r).toMatchObject({ success: true, message: 'There is no bed left at the hollow tree. You lie down in the open beside it and fall asleep.' })
  expect(fen.sleepsAt).toBe('open'); expect(fen.asleep).toBe(true); expect(fen.at).toEqual(tree(w).at)
  expect(w.events.at(-1)!.text).toBe('Fen went to sleep in the open beside the hollow tree')
})
test('a home full of others is not said to be shut', () => {
  const w = createWorld(1); const snug = home(w, 'Snug'); const wren = addInhabitant(w, 'Wren', { x: 20, y: 20 }); wren.homeId = snug.id
  const mo = addInhabitant(w, 'Mo', { x: 2, y: 3 }); mo.body.tiredness = 0.6
  const r = act(w, mo.id, { action: 'sleep', params: { target: 'snug' } })
  expect(r).toMatchObject({ success: true, message: 'There is no bed left at Snug. You lie down in the open beside it and fall asleep.' })
})
test('a sleeper\'s place is kept: a bed, or the open ground, where they lie down on the spot', () => {
  const w = createWorld(1); const snug = home(w, 'Snug'); const wren = addInhabitant(w, 'Wren', snug.at); wren.homeId = snug.id; wren.body.tiredness = 0.6
  expect(act(w, wren.id, { action: 'sleep', params: { target: 'Snug' } }).message).toBe('You settle down at Snug and fall asleep.')
  expect(wren.sleepsAt).toBe(snug.id); expect(inBed(w, wren)).toBe(true)
  // Even on a bed's own spot, the open ground is the open.
  const mo = addInhabitant(w, 'Mo', snug.at); mo.body.tiredness = 0.6
  expect(act(w, mo.id, { action: 'sleep', params: { target: 'the open ground' } })).toMatchObject({ success: true, message: 'You lie down on the open ground and fall asleep.' })
  expect(mo).toMatchObject({ sleepsAt: OPEN, asleep: true, at: snug.at }); expect(inBed(w, mo)).toBe(false)
  expect(w.events.at(-1)!.text).toBe('Mo went to sleep on the open ground')
})
test('sleep with no target or an unknown one is refused with the choices', () => {
  const w = createWorld(1); home(w, 'Snug'); const mo = addInhabitant(w, 'Mo', { x: 2, y: 3 }); mo.body.tiredness = 0.6
  const none = act(w, mo.id, { action: 'sleep', params: {} })
  expect(none).toMatchObject({ success: false, moodDelta: 0, message: 'For target you gave nothing. Choose one of: Snug, the hollow tree, the open ground.' })
  const odd = act(w, mo.id, { action: 'sleep', params: { target: 'the moon' } })
  expect(odd).toMatchObject({ success: false, message: 'For target you gave "the moon". Choose one of: Snug, the hollow tree, the open ground.' })
  const two = home(w, 'Old Snug'); two.closed = true
  expect(act(w, mo.id, { action: 'sleep', params: { target: 'Old Snug' } }).message).toBe('Old Snug is closed.')
  expect(act(w, mo.id, { action: 'sleep', params: { target: 'old' } }).message).toBe('Old Snug is closed.')
  for (const given of ['Old Snug.', 'the old snug!']) expect(act(w, mo.id, { action: 'sleep', params: { target: given } }).message).toBe('Old Snug is closed.')
  home(w, 'Old Nook')
  expect(act(w, mo.id, { action: 'sleep', params: { target: 'old' } }).message).toBe('"old" could be Old Snug or Old Nook. Say which.')
  expect(mo.asleep).toBe(false)
})
test('a home saved under the name of the open ground does not take its place', () => {
  for (const name of ['The Open Ground', 'Open Ground', 'the open ground']) for (const closed of [false, true]) {
    const w = createWorld(1); const named = home(w, name, { closed }); const mo = addInhabitant(w, 'Mo', { x: 3, y: 2 }); mo.body.tiredness = 0.6
    expect(sleepChoices(w, mo)).toEqual(['the hollow tree', 'the open ground'])
    for (const given of ['the open ground', name, `${name}.`, 'open']) {
      Object.assign(mo, { asleep: false, busyUntil: 0, at: { x: 3, y: 2 } })
      expect(act(w, mo.id, { action: 'sleep', params: { target: given } }).message).toBe('You lie down on the open ground and fall asleep.')
      expect(mo).toMatchObject({ sleepsAt: OPEN, at: { x: 3, y: 2 } }); expect(named.name).toBe(name)
    }
  }
})
test('a home given to a resident while a guest sleeps in it keeps the guest until waking, and takes the resident in', () => {
  const w = createWorld(1); const snug = home(w, 'Snug'); const mo = addInhabitant(w, 'Mo', snug.at); mo.body.tiredness = 0.6
  act(w, mo.id, { action: 'sleep', params: { target: 'Snug' } })
  const wren = addInhabitant(w, 'Wren', snug.at); wren.homeId = snug.id; wren.body.tiredness = 0.6
  expect(inBed(w, mo)).toBe(true); expect(bedAt(w, wren, snug.id)).toBe(true)
  expect(act(w, wren.id, { action: 'sleep', params: { target: 'Snug' } }).message).toBe('You settle down at Snug and fall asleep.')
  advance(w, 1440); expect(mo.asleep).toBe(false); expect(mo.sleepsAt).toBeNull()
  expect(bedAt(w, mo, snug.id)).toBe(false)
})
test('rest comes slower in the open, slower still in hard rain, and everyone wakes', () => {
  const near = (minutes: number, want: number) => expect(Math.abs(minutes - want)).toBeLessThanOrEqual(5)
  const timed = (where: string, rain: World['rain']) => { const w = createWorld(1); return sleepThrough(w, addInhabitant(w, 'Mo', { x: 2, y: 2 }), where, rain) }
  near(timed('the hollow tree', 0), 275); near(timed('the hollow tree', 3), 275)
  near(timed('the open ground', 0), 413)
  near(timed('the open ground', 2), 550); near(timed('the open ground', 3), 550)
})
test('a thin rain is no worse than dry', () => {
  const w = createWorld(1); const mo = addInhabitant(w, 'Mo', { x: 2, y: 2 }); mo.body.tiredness = 0.6; w.rain = 1; w.weatherHeldUntil = 9999
  act(w, mo.id, { action: 'sleep', params: { target: 'the open ground' } }); advance(w, 300)
  expect(mo.wetSleep).toBe(false); expect(mo.stormSleep).toBe(false)
  advance(w, 120); expect(mo.asleep).toBe(false)
  expect(w.wokeOut).toEqual([{ characterId: mo.id, nights: 1, wet: false, storm: false }])
  const e = createWorld(1); expect(sleepThrough(e, addInhabitant(e, 'Mo', { x: 2, y: 2 }), 'the open ground', 1)).toBeCloseTo(413, -1)
})
test('waking lifts mood in a bed, lowers it in the open, and more after hard rain or a storm', () => {
  const after = (where: string, rain: World['rain']) => { const w = createWorld(1); const mo = addInhabitant(w, 'Mo', { x: 2, y: 2 }); sleepThrough(w, mo, where, rain); return mo.body.mood }
  expect(after('the hollow tree', 0)).toBeCloseTo(0.1, 2); expect(after('the hollow tree', 3)).toBeCloseTo(0.1, 2)
  expect(after('the open ground', 0)).toBeCloseTo(-0.05, 2); expect(after('the open ground', 1)).toBeCloseTo(-0.05, 2)
  expect(after('the open ground', 2)).toBeCloseTo(-0.15, 2); expect(after('the open ground', 3)).toBeCloseTo(-0.15, 2)
})
test('rain at any time in the sleep counts, and the next sleep starts clean', () => {
  const w = createWorld(1); const mo = addInhabitant(w, 'Mo', { x: 2, y: 2 }); mo.body.tiredness = 0.6; w.weatherHeldUntil = 99999
  act(w, mo.id, { action: 'sleep', params: { target: 'the open ground' } })
  advance(w, 60); expect(mo).toMatchObject({ wetSleep: false, stormSleep: false })
  w.rain = 3; advance(w, 5); w.rain = 0
  expect(mo).toMatchObject({ wetSleep: true, stormSleep: true })
  advance(w, 600); expect(mo.asleep).toBe(false); expect(w.wokeOut).toEqual([{ characterId: mo.id, nights: 1, wet: true, storm: true }])
  expect(mo).toMatchObject({ wetSleep: false, stormSleep: false, sleepsAt: null })
  w.wokeOut = []; w.minutes = 2 * 1440; w.rain = 2; sleepThrough(w, mo, 'the open ground', 2)
  expect(w.wokeOut).toEqual([{ characterId: mo.id, nights: 2, wet: true, storm: false }])
})
test('nights out are counted in a row, once a day, and a bed ends the run', () => {
  const w = createWorld(1); const mo = addInhabitant(w, 'Mo', { x: 2, y: 2 })
  const night = (day: number, where: string, hour = 22) => { w.minutes = (day - 1) * 1440 + hour * 60; sleepThrough(w, mo, where) }
  night(1, 'the open ground'); expect([mo.nightsOut, mo.outDay]).toEqual([1, 2])
  night(2, 'the open ground', 14)                                    // a nap out the same day adds nothing
  expect(mo.nightsOut).toBe(1); expect(w.wokeOut).toHaveLength(1); expect(mo.body.mood).toBeLessThan(0)
  night(2, 'the open ground')
  expect(w.wokeOut.map((e) => e.nights)).toEqual([1, 2])
  night(3, 'the hollow tree'); expect(mo).toMatchObject({ nightsOut: 0, outDay: -1 })
  night(4, 'the open ground'); expect(w.wokeOut.map((e) => e.nights)).toEqual([1, 2, 1])
})
test('waking a little after six one morning and a little before the next are two nights', () => {
  const w = createWorld(1); const mo = addInhabitant(w, 'Mo', { x: 2, y: 2 })
  w.minutes = 23 * 60 + 30; sleepThrough(w, mo, 'the open ground')   // until 06:23
  w.minutes = 1440 + 22 * 60; sleepThrough(w, mo, 'the open ground') // until 04:53
  expect(w.wokeOut.map((e) => e.nights)).toEqual([1, 2])
})
test('the words for sleeping out', () => {
  expect(sleptOutText(1, false, false)).toBe('I slept in the open.')
  expect(sleptOutText(1, true, false)).toBe('I slept in the open, in hard rain.')
  expect(sleptOutText(1, true, true)).toBe('I slept in the open, in a storm.')
  expect(sleptOutText(2, false, false)).toBe('I have slept in the open two nights now.')
  expect(sleptOutText(3, true, false)).toBe('I have slept in the open three nights now, the last in hard rain.')
  expect(sleptOutText(12, true, true)).toBe('I have slept in the open twelve nights now, the last in a storm.')
  expect(sleptOutText(13, false, false)).toBe('I have slept in the open 13 nights now.')
})
// Review Focus 1
test('a sleeper whose home goes in the night sleeps on as in the open', () => {
  const pullDown = (w: World) => { act(w, PIP_ID, { action: 'pull_down', params: { target: 'Snug' } }) }
  const close = (w: World) => { setClosed(w, 'Snug', true) }
  const breakIt = (w: World) => { breakBuilding(w, 'Snug') }
  for (const change of [pullDown, close, breakIt]) for (const guest of [false, true]) {
    const w = createWorld(1); const snug = home(w, 'Snug'); const mo = addInhabitant(w, 'Mo', snug.at); mo.body.tiredness = 0.8
    if (!guest) mo.homeId = snug.id
    w.weatherHeldUntil = 9999
    act(w, mo.id, { action: 'sleep', params: { target: 'Snug' } }); advance(w, 60)
    const before = mo.body.tiredness; change(w); mo.body.mood = 0
    expect(mo.asleep).toBe(true); expect(inBed(w, mo)).toBe(false)
    advance(w, 60); expect(before - mo.body.tiredness).toBeCloseTo(0.08, 3)
    while (mo.asleep) advance(w, 1)
    expect(mo.body.mood).toBeCloseTo(-0.05, 2); expect(w.wokeOut).toEqual([{ characterId: mo.id, nights: 1, wet: false, storm: false }])
    advance(w, 1440); expect(mo.asleep).toBe(false)
  }
})
test('a home that opens again before morning is a bed again', () => {
  const w = createWorld(1); const snug = home(w, 'Snug'); const mo = addInhabitant(w, 'Mo', snug.at); mo.homeId = snug.id; mo.body.tiredness = 0.8
  act(w, mo.id, { action: 'sleep', params: { target: 'Snug' } })
  setClosed(w, 'Snug', true); advance(w, 60); setClosed(w, 'Snug', false); mo.body.mood = 0
  while (mo.asleep) advance(w, 1)
  expect(mo.body.mood).toBeCloseTo(0.1, 2); expect(mo.nightsOut).toBe(0); expect(w.wokeOut).toEqual([])
})
// Review Focus 2
test('a stage 3 world with a sleeper loads and the sleeper wakes as from a bed', () => {
  const old = JSON.parse(JSON.stringify(createWorld(1))); delete old.wokeOut
  for (const c of old.characters) for (const key of ['sleepsAt', 'wetSleep', 'stormSleep', 'nightsOut', 'outDay', 'mindedDay']) delete c[key]
  Object.assign(old.characters[0], { asleep: true, body: { hunger: 0.2, tiredness: 0.6, mood: 0 } })
  old.rain = 3; old.weatherHeldUntil = 9999
  const w = migrateWorld(old); const pip = character(w, PIP_ID)
  expect(w.wokeOut).toEqual([])
  expect(pip).toMatchObject({ sleepsAt: null, wetSleep: false, stormSleep: false, nightsOut: 0, outDay: -1, mindedDay: -1 })
  advance(w, 274); expect(pip.asleep).toBe(true); advance(w, 2); expect(pip.asleep).toBe(false)
  expect(pip.body.mood).toBeCloseTo(0.1, 2); expect(pip.nightsOut).toBe(0); expect(w.wokeOut).toEqual([])
})
