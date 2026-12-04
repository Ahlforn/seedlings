import { character, createWorld, migrateWorld, PIP_ID } from '../../src/world/world.ts'
import { act, actAny, manifest, observe } from '../../src/world/seam.ts'
import { placeFacility } from '../../src/world/owner.ts'
import { candidateSites } from '../../src/world/sites.ts'
import { BOARD } from '../../src/facilities/board/index.ts'
import { noticedBy } from '../../src/facilities/contract.ts'
import { paint } from '../../src/shared/picture.ts'
import { openStore } from '../../src/store/store.ts'
import type { Character, World } from '../../src/shared/types.ts'
import { runTurn } from '../../src/town/turn.ts'
import { createScheduler } from '../../src/town/scheduler.ts'
import { addInhabitant } from '../world/helpers.ts'
import { deps } from '../town/helpers.ts'

/** A board called Board, Erin and Fen standing at it, Mo four tiles off and Far five. */
const setup = (w: World = createWorld(1), services = { store: openStore(':memory:'), fetchJson: async () => ({}), now: () => 0 }) => {
  w.minutes = 10 * 60
  expect(placeFacility(w, 'board', candidateSites(w)[0].name, 'Board').ok).toBe(true)
  const board = w.buildings.at(-1)!
  // Off along x, away from whichever edge is nearer, so that every tile is on the plot.
  const off = (n: number) => ({ x: board.at.x + (board.at.x + n < w.size ? n : -n), y: board.at.y })
  const store = services.store
  const erin = addInhabitant(w, 'Erin', board.at); const fen = addInhabitant(w, 'Fen', board.at)
  const mo = addInhabitant(w, 'Mo', off(4)); const far = addInhabitant(w, 'Far', off(5))
  // Pip is put well away, so that only those placed here are near the board.
  character(w, PIP_ID).at = off(9)
  const move = (c: Character, action: string, params: Record<string, string>) => { c.busyUntil = 0; return actAny(w, c.id, { action, params }, services) }
  const note = (c: Character, heading: string, text = 'Words.', over: Record<string, string> = {}) => move(c, 'pin_note', { heading, text, ...over })
  return { w, board, store, services, erin, fen, mo, far, move, note }
}
const offered = (w: World, c: Character, move: string, param: string) => observe(w, c.id).available.find((m) => m.name === move)?.params[param]

test('a note goes up, is a town event, and is seen from four tiles as new until looked at', async () => {
  const { w, store, services, erin, mo, far } = setup()
  const r = await actAny(w, erin.id, { action: 'pin_note', params: { heading: 'Supper', text: 'Stew at dusk.' } }, services)
  expect(r).toMatchObject({ success: true, minutes: 10 }); expect(w.events.at(-1)!.text).toBe('Erin pinned a note: Supper')
  expect(observe(w, mo.id).here).toEqual(['On Board: "Supper", a note by Erin (new)'])        // Mo four tiles off
  noticedBy(w, mo); expect(observe(w, mo.id).here).toEqual(['On Board: "Supper", a note by Erin'])
  expect(observe(w, far.id).here).toEqual([])                                                  // five tiles off
  expect(observe(w, mo.id).available.map((m) => m.name)).not.toContain('read_notice')          // reading takes standing there
  // Standing at the board, what is seen from nearby is what is here, once; one's own is never new.
  expect(observe(w, erin.id).here).toEqual(['On Board: "Supper", a note by you'])
  expect(w.notices[0]).toMatchObject({ kind: 'note', heading: 'Supper', text: 'Stew at dusk.', by: erin.id, byName: 'Erin', mood: null, shapes: [], answering: null })
  expect(store.noticeHistory()).toEqual([{ ...w.notices[0], downMinute: null, downWhy: null }])
})
test('an answer hangs under what it answers, and reading gives both and leaves a memory', async () => {
  const { w, erin, fen, mo, move, note } = setup(); mo.at = { ...erin.at }
  await note(erin, 'Supper', 'Stew at dusk.')
  const a = await move(mo, 'pin_note', { answering: 'supper', text: 'I will bring bread.' })
  expect(a.success).toBe(true); expect(w.events.at(-1)!.text).toBe('Mo pinned an answer to Supper')
  expect(a.leaves).toEqual([{ characterId: mo.id, text: "I answered Erin's note Supper on Board.", kind: 'moment' }])
  expect(w.notices[1]).toMatchObject({ heading: 'Re: Supper', byName: 'Mo', answering: w.notices[0].id })
  expect(observe(w, fen.id).here).toEqual(['On Board: "Supper", a note by Erin, answered by Mo (new)'])
  expect(offered(w, fen, 'read_notice', 'notice')).toEqual(['Supper'])                         // answers are read under what they answer
  expect(offered(w, fen, 'pin_note', 'answering')).toEqual(['Supper'])
  const events = w.events.length
  const r = await move(fen, 'read_notice', { notice: 'supper' })
  expect(r).toMatchObject({ success: true, minutes: 5 })
  expect(r.message).toBe('"Supper" by Erin: Stew at dusk. Answers: Mo: "I will bring bread."')
  expect(r.leaves).toEqual([{ characterId: fen.id, text: 'Erin put up a note called Supper: Stew at dusk.', kind: 'person' }])
  expect(w.events).toHaveLength(events)                                                         // reading is not a town event
  expect((await move(fen, 'pin_note', { answering: 'Supper', text: 'Me too.', heading: '' })).success).toBe(true)
  expect(w.notices[2].heading).toBe('Re: Supper 2')
  // An answer is never answered: naming one is read as the notice it hangs under.
  expect((await move(fen, 'pin_note', { answering: 'Re: Supper', text: 'Bowls too.' })).success).toBe(true)
  expect(w.notices[3]).toMatchObject({ heading: 'Re: Supper 3', answering: w.notices[0].id })
  const own = await move(erin, 'read_notice', { notice: 'Supper' })
  expect(own.message).toBe('"Supper" by you: Stew at dusk. Answers: Mo: "I will bring bread."; Fen: "Me too."; Fen: "Bowls too."'); expect(own.leaves).toEqual([])
})
test('a poster is painted as the art place paints, one a day', async () => {
  const { w, erin, fen, move } = setup()
  const p = await move(erin, 'pin_poster', { title: 'Fair', mood: 'Joyful', line: 'Weights and a sun' })
  expect(p).toMatchObject({ success: true, minutes: 45 }); expect(w.events.at(-1)!.text).toBe('Erin pinned a poster: Fair')
  expect(w.notices[0]).toMatchObject({ kind: 'poster', heading: 'Fair', mood: 'joyful', text: 'Weights and a sun' })
  expect(w.notices[0].shapes).toEqual(paint('Fair', 'joyful', 'Weights and a sun'))
  expect(observe(w, fen.id).here).toEqual(['On Board: "Fair", a poster by Erin (new)'])
  const read = await move(fen, 'read_notice', { notice: 'Fair' })
  expect(read.message).toBe('"Fair", a joyful poster by Erin. Weights and a sun')
  expect(read.leaves).toEqual([{ characterId: fen.id, text: 'Erin put up a poster called Fair, joyful: Weights and a sun', kind: 'person' }])
  const second = await move(erin, 'pin_poster', { title: 'Fete', mood: 'calm' })
  expect(second.success).toBe(false); expect(second.message).toContain('already made a poster today')
  w.minutes += 24 * 60
  expect((await move(erin, 'pin_poster', { title: 'Fete', mood: 'calm' })).success).toBe(true)
})
test('a repeated heading gets a number, whatever its case', async () => {
  const { w, erin, fen, note } = setup()
  await note(erin, 'Supper'); await note(fen, 'supper')
  expect(w.notices.map((n) => n.heading)).toEqual(['Supper', 'supper 2'])
})
test('one may take down what is one\'s own, Pip anything, and answers go along', async () => {
  const { w, store, erin, fen, mo, move, note } = setup(); mo.at = { ...erin.at }; const pip = character(w, PIP_ID); pip.at = { ...erin.at }
  await note(erin, 'Supper'); await note(mo, 'Bread', 'Words.', { answering: 'Supper' }); await note(erin, 'Moths')
  expect(offered(w, mo, 'take_down', 'notice')).toEqual(['Bread'])                               // Mo is not offered Erin's
  expect(observe(w, fen.id).cannot).toContain('take_down: there is nothing of yours on the board')
  const refused = await move(mo, 'take_down', { notice: 'Supper' })
  expect(refused).toMatchObject({ success: false, moodDelta: 0 }); expect(w.notices).toHaveLength(3)
  expect(offered(w, pip, 'take_down', 'notice')).toEqual(['Supper', 'Moths'])                    // Pip is offered notices, not Mo's answer
  const r = await move(pip, 'take_down', { notice: 'supper' })
  expect(r).toMatchObject({ success: true, minutes: 5, message: 'You take down "Supper". Its answers come down with it.' })
  expect(w.events.at(-1)!.text).toBe("Pip took down Erin's note: Supper")
  expect(w.notices.map((n) => n.heading)).toEqual(['Moths'])
  expect((await move(erin, 'take_down', { notice: 'Moths' })).success).toBe(true)
  expect(w.events.at(-1)!.text).toBe('Erin took down a note: Moths')
  expect(w.notices).toEqual([])
  expect(store.noticeHistory().map((n) => [n.heading, n.downWhy, n.downMinute])).toEqual([
    ['Supper', 'taken down', w.minutes], ['Bread', 'taken down', w.minutes], ['Moths', 'taken down', w.minutes]])
  expect(observe(w, pip.id).cannot).toContain('take_down: there is nothing on the board')
})
test('the twenty-first takes the place of the oldest; answers do not count; a seventh answer is refused', async () => {
  const { w, store, erin, fen, note } = setup()
  for (let i = 0; i < 20; i++) expect((await note(erin, `N${i}`)).success).toBe(true)
  for (let i = 0; i < 6; i++) expect((await note(fen, '', `Answer ${i}.`, { answering: 'N0' })).success).toBe(true)
  expect(w.notices).toHaveLength(26)
  const seventh = await note(fen, '', 'One more.', { answering: 'N0' })
  expect(seventh).toMatchObject({ success: false, moodDelta: 0, message: 'There is no room under "N0" for another answer.' })
  const r = await note(erin, 'N20')
  expect(r.success).toBe(true); expect(r.message).toBe('You pin a note called "N20" on Board. "N0" came down to make room.')
  expect(w.notices).toHaveLength(20); expect(w.notices.map((n) => n.heading)).not.toContain('N0')
  expect(w.notices.some((n) => n.answering !== null)).toBe(false)
  expect(store.noticeHistory().filter((n) => n.downWhy === 'no room')).toHaveLength(7)
})
test('after five days a notice comes down with its answers', async () => {
  const { w, store, services, erin, fen, note } = setup()
  await note(erin, 'Supper'); w.minutes += 60; await note(fen, '', 'Yes.', { answering: 'Supper' })
  const pinned = w.notices[0].minute
  w.minutes = pinned + 7200; BOARD.tidy!(w, services); expect(w.notices).toHaveLength(2)
  w.minutes = pinned + 7201; BOARD.tidy!(w, services); expect(w.notices).toEqual([])
  expect(store.noticeHistory().map((n) => n.downWhy)).toEqual(['its time was up', 'its time was up'])
})
test('a board pulled down takes everything with it', async () => {
  const { w, store, services, erin, mo, note } = setup()
  await note(erin, 'Supper'); await note(erin, 'Moths'); noticedBy(w, mo)
  expect(Object.keys(w.noticesSeen)).toHaveLength(1)
  expect(act(w, PIP_ID, { action: 'pull_down', params: { target: 'Board' } }).success).toBe(true)
  expect(observe(w, mo.id).here).toEqual([])
  BOARD.tidy!(w, services)
  expect(w.notices).toEqual([]); expect(w.noticesSeen).toEqual({})
  expect(store.noticeHistory().map((n) => n.downWhy)).toEqual(['the board is gone', 'the board is gone'])
})
// Review Focus 5
test('reading or answering something that is gone is a plain private refusal', async () => {
  const { w, erin, fen, move, note } = setup()
  const quiet = (r: { success: boolean; moodDelta: number }, events: number, mood: number) => {
    expect(r).toMatchObject({ success: false, moodDelta: 0 }); expect(w.events).toHaveLength(events); expect(fen.body.mood).toBe(mood)
  }
  await note(erin, 'Supper')
  fen.queue = [{ action: 'read_notice', params: { notice: 'Supper' } }]
  await move(erin, 'take_down', { notice: 'Supper' })
  let events = w.events.length; const mood = fen.body.mood
  const gone = await move(fen, fen.queue[0].action, fen.queue[0].params)
  quiet(gone, events, mood); expect(gone.message).toBe('You cannot do that right now: there is nothing on the board.')
  await note(erin, 'Moths'); events = w.events.length
  const other = await move(fen, 'read_notice', { notice: 'Supper' })
  quiet(other, events, mood); expect(other.message).toBe('For notice you gave "Supper". Choose one of: Moths.')
  const answer = await note(fen, '', 'Yes.', { answering: 'Supper' })
  quiet(answer, events, mood); expect(answer.message).toBe('For answering you gave "Supper". Choose one of: Moths.')
  await move(erin, 'take_down', { notice: 'Moths' }); events = w.events.length
  const nothing = await note(fen, '', 'Yes.', { answering: 'Supper' })
  quiet(nothing, events, mood); expect(nothing.message).toBe('There is nothing called "Supper" on Board to answer.')
  expect(act(w, PIP_ID, { action: 'pull_down', params: { target: 'Board' } }).success).toBe(true); events = w.events.length
  const pulled = await note(fen, 'Supper')
  quiet(pulled, events, mood); expect(pulled.message).toBe('That is not something you can do here.')
  const read = await move(fen, 'read_notice', { notice: 'Supper' })
  quiet(read, events, mood); expect(read.message).toBe('That is not something you can do here.')
})
test('a note needs a heading and words, and an empty answering is left out', async () => {
  const { w, erin, note } = setup()
  expect((await note(erin, '  ')).message).toBe('A note needs a heading. Put a few words in "heading".')
  expect((await note(erin, 'Supper', ' ')).message).toBe('A note needs words. Put them in "text".')
  expect((await note(erin, 'Supper', 'Stew.', { answering: '' })).success).toBe(true)
  expect(w.notices[0].answering).toBeNull()
  expect((await note(erin, 'Moths', 'Many.', { answering: '' })).success).toBe(true)
  expect(w.notices[1].answering).toBeNull()
})
test('a facility kind can be placed by the owner and chosen by Pip', () => {
  expect(BOARD).toMatchObject({ kind: 'board', name: 'a notice board', about: 'somewhere to put up notes and posters for everyone to see', hours: null })
  expect(BOARD.look.footprint).toBe(1)
  expect(manifest('origin').glossary).toContain('a notice board (build it with purpose "board"): somewhere to put up notes and posters for everyone to see')
  expect(manifest('inhabitant').moves.map((m) => m.name)).toEqual(expect.arrayContaining(['pin_note', 'pin_poster', 'read_notice', 'take_down']))
  const w = createWorld(1); const site = candidateSites(w)[0].name
  expect(placeFacility(w, 'board', site).ok).toBe(true)
  expect(w.buildings[0]).toMatchObject({ name: 'Notice board', facility: 'board', builtBy: 'nobody', workLeft: 0 })
  const v = createWorld(1)
  expect(observe(v, PIP_ID).available.find((m) => m.name === 'start_building')!.params.purpose).toContain('board')
  const r = act(v, PIP_ID, { action: 'start_building', params: { site: candidateSites(v)[0].name, purpose: 'board', name: 'Pinboard', about: 'notes', footprint: '1',
    floors: '1', wall: 'brown', roof: 'flat', roof_colour: 'brown', windows: '0' } })
  expect(r.success).toBe(true); expect(v.buildings[0]).toMatchObject({ name: 'Pinboard', purpose: 'other', facility: 'board' })
})
test('a stage 3 world has no notices and takes them', async () => {
  const old = createWorld(1) as Partial<World>; delete old.notices; delete old.noticesSeen
  const w = migrateWorld(JSON.parse(JSON.stringify(old)) as World)
  expect(w.notices).toEqual([]); expect(w.noticesSeen).toEqual({})
  const { erin, mo, note } = setup(w)
  expect((await note(erin, 'Supper')).success).toBe(true)
  noticedBy(w, mo); expect(w.noticesSeen).toEqual({ [`${w.notices[0].boardId}:${mo.id}`]: Number(w.notices[0].id.slice(2)) })
})
test('a turn near a board sees what is new there, and then it is not new', async () => {
  const wait = '{"consider":"hm","do":[{"action":"wait","params":{}}],"because":"."}'
  const d = deps([wait, wait]); const { erin, mo, note } = setup(d.world, d.services)
  await note(erin, 'Supper')
  await runTurn(d, mo.id)
  expect(JSON.parse(d.store.recentTurns(mo.id, 1)[0].observation).here).toEqual(['On Board: "Supper", a note by Erin (new)'])
  expect(observe(d.world, mo.id).here).toEqual(['On Board: "Supper", a note by Erin'])
})
test('the town tidies its facilities every step', async () => {
  const d = deps([]); const { erin, note } = setup(d.world, d.services)
  await note(erin, 'Supper')
  for (const c of d.world.characters) c.busyUntil = 1e9
  d.world.buildings = d.world.buildings.filter((b) => b.facility !== 'board')
  await createScheduler(d).step(5000)
  expect(d.world.notices).toEqual([]); expect(d.store.noticeHistory()[0].downWhy).toBe('the board is gone')
})

test('take_down offers Pip notices only and its own answers, and others their own notices and answers', async () => {
  const { w, board, erin, fen, move, note } = setup(); const pip = character(w, PIP_ID); pip.at = { ...board.at }
  await note(erin, 'Supper'); await note(fen, 'Bread', 'Yes.', { answering: 'Supper' })
  expect(offered(w, pip, 'take_down', 'notice')).toEqual(['Supper'])
  expect(offered(w, erin, 'take_down', 'notice')).toEqual(['Supper'])
  expect(offered(w, fen, 'take_down', 'notice')).toEqual(['Bread'])
  // Pip is not offered someone else's answer, and naming it is a private refusal.
  const events = w.events.length
  const refused = await move(pip, 'take_down', { notice: 'Bread' })
  expect(refused).toMatchObject({ success: false, moodDelta: 0 }); expect(w.events).toHaveLength(events); expect(w.notices).toHaveLength(2)
  // A writer can take down their own answer.
  expect((await move(fen, 'take_down', { notice: 'Bread' })).success).toBe(true)
  expect(w.notices.map((n) => n.heading)).toEqual(['Supper'])
  // Pip's own answer is offered to Pip.
  await note(pip, '', 'Hm.', { answering: 'Supper' })
  expect(offered(w, pip, 'take_down', 'notice')).toEqual(['Supper', 'Re: Supper'])
})
test('a notice taken down takes its answers with it', async () => {
  const { w, erin, fen, move, note } = setup()
  await note(erin, 'Supper'); await note(fen, '', 'Yes.', { answering: 'Supper' })
  const r = await move(erin, 'take_down', { notice: 'Supper' })
  expect(r.success).toBe(true); expect(r.message).toContain('Its answers come down with it'); expect(w.notices).toEqual([])
})
test('a notice pinned in the same world minute as a turn of Pips is still new afterwards', async () => {
  const wait = '{"consider":"hm","do":[{"action":"wait","params":{}}],"because":"."}'
  const d = deps([wait, wait]); const { board, erin, note } = setup(d.world, d.services)
  const pip = character(d.world, PIP_ID); pip.at = { ...board.at }
  await note(erin, 'Supper')
  await runTurn(d, PIP_ID)
  await note(erin, 'Moths')
  const here = observe(d.world, PIP_ID).here
  expect(here).toContain('On Board: "Moths", a note by Erin (new)'); expect(here).toContain('On Board: "Supper", a note by Erin')
})
test('a stored world minute from a dev run does not crash the board', () => {
  const { w, erin, note, board } = setup(); w.noticesSeen[`${board.id}:${erin.id}`] = 'oops' as unknown as number
  expect(() => observe(w, erin.id)).not.toThrow()
})
