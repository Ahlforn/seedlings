import Database from 'better-sqlite3'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore, ensureColumn } from '../../src/store/store.ts'
import { createWorld } from '../../src/world/world.ts'

const turn = (over = {}) => ({ characterId: 'pip', kind: 'turn' as const, realTs: 1, worldMinutes: 400,
  observation: '{}', systemPrompt: 's', userPrompt: 'u', rawReply: 'r', decision: '{}', results: '[]',
  model: 'm', allowance: 0.01, inputTokens: 10, outputTokens: 5, ...over })

test('a world survives being saved and loaded', () => {
  const s = openStore(':memory:'); expect(s.loadWorld()).toBeNull()
  const w = createWorld(4); s.saveWorld(w); expect(s.loadWorld()).toEqual(w)
})
test('turns are kept in full and reflections are left out of ranges', () => {
  const s = openStore(':memory:')
  const a = s.addTurn(turn()); s.addTurn(turn({ kind: 'reflection' })); const c = s.addTurn(turn())
  expect(s.getTurn(a)).toMatchObject({ id: a, rawReply: 'r', allowance: 0.01 })
  s.setTurnResults(a, '[1]'); expect(s.getTurn(a)!.results).toBe('[1]')
  expect(s.turnsBetween('pip', a, c).map(t => t.id)).toEqual([a, c])
  expect(s.lastTurnId('pip')).toBe(c); expect(s.lastTurnId('nobody')).toBe(0)
})
test('memories are touched, strengthened and dropped', () => {
  const s = openStore(':memory:')
  const id = s.addMemory({ characterId: 'pip', text: 'the pond is cold', kind: 'fact', sinceMinutes: 400 })
  s.touchMemories([id], 500); s.strengthen([id])
  expect(s.memories('pip')[0]).toMatchObject({ strength: 2, recalled: 1, lastRecalledMinutes: 500 })
  s.dropMemories([id]); expect(s.memories('pip')).toEqual([])
})
test('beliefs gather evidence', () => {
  const s = openStore(':memory:')
  s.bumpBelief('pip', 'eat:lifts', 'Eating lifts me.', 5); s.bumpBelief('pip', 'eat:lifts', 'Eating lifts me.', 6)
  expect(s.beliefs('pip')).toEqual([{ characterId: 'pip', key: 'eat:lifts', text: 'Eating lifts me.', evidence: 2 }])
})
test('mind items open and close', () => {
  const s = openStore(':memory:')
  const id = s.addMindItem({ characterId: 'pip', kind: 'want', text: 'a roof', sinceMinutes: 400 })
  expect(s.openMindItems('pip')).toHaveLength(1); s.closeMindItems([id]); expect(s.openMindItems('pip')).toEqual([])
})
test('diary pages newest first', () => {
  const s = openStore(':memory:')
  const a = s.addDiary({ characterId: 'pip', worldMinutes: 400, text: 'one', fromTurn: 1, toTurn: 2 })
  const b = s.addDiary({ characterId: 'pip', worldMinutes: 800, text: 'two', fromTurn: 3, toTurn: 4 })
  expect(s.diary('pip', 10).map(e => e.id)).toEqual([b, a])
  expect(s.diary('pip', 10, b).map(e => e.id)).toEqual([a])
  expect(s.diaryEntry(a)!.text).toBe('one')
})
test('the ledger sums and averages', () => {
  const s = openStore(':memory:'); expect(s.averageSpend(5)).toBe(0)
  s.addSpend(100, 'pip', 0.02); s.addSpend(200, 'pip', 0.04)
  expect(s.spentBetween(0, 150)).toBeCloseTo(0.02); expect(s.averageSpend(5)).toBeCloseTo(0.03)
})
test('flags', () => {
  const s = openStore(':memory:'); expect(s.getFlag('halt')).toBeNull()
  s.setFlag('halt', 'x'); expect(s.getFlag('halt')).toBe('x'); s.setFlag('halt', null); expect(s.getFlag('halt')).toBeNull()
})

test('spending can be counted for one character or everyone else', () => {
  const s = openStore(':memory:'); s.addSpend(1, 'pip', 0.5); s.addSpend(2, 'c4', 0.1); s.addSpend(3, 'c5', 0.3)
  expect(s.spentBetween(0, 10, { only: 'pip' })).toBeCloseTo(0.5)
  expect(s.spentBetween(0, 10, { except: 'pip' })).toBeCloseTo(0.4)
  expect(s.spentBetween(0, 10)).toBeCloseTo(0.9)
  expect(s.averageSpend(5, { except: 'pip' })).toBeCloseTo(0.2)
  expect(s.averageSpend(5, { only: 'pip' })).toBeCloseTo(0.5)
  expect(s.spendCount({ except: 'pip' })).toBe(2); expect(s.spendCount()).toBe(3)
})

const said = (over = {}) => ({ speakerId: 'c1', speaker: 'Pip', toId: null, hearers: ['c2'], text: 'hi', place: 'the pond', minute: 10, realTs: 5, ...over })
test('a spoken line is found by its speaker and by each hearer, oldest first', () => {
  const s = openStore(':memory:')
  s.addLine(said({ minute: 20, text: 'second' })); s.addLine(said({ minute: 10, text: 'first', toId: 'c2' }))
  expect(s.linesOf('c1', 0).map((l) => l.text)).toEqual(['first', 'second'])
  expect(s.linesOf('c2', 0)[0]).toEqual(said({ minute: 10, text: 'first', toId: 'c2' }))
  expect(s.linesOf('c2', 15).map((l) => l.text)).toEqual(['second']); expect(s.linesOf('nobody', 0)).toEqual([])
})
test('an id among the hearers is matched whole', () => {
  const s = openStore(':memory:'); s.addLine(said({ hearers: ['c17', 'c2'] }))
  expect(s.linesOf('c1', 0)).toHaveLength(1); expect(s.linesOf('c17', 0)).toHaveLength(1)
  expect(s.linesOf('c7', 0)).toEqual([]); expect(s.linesOf('c', 0)).toEqual([])
})

test('beliefs stop at twenty, fade when untouched for a day, and go at nothing', () => {
  const s = openStore(':memory:')
  for (let i = 0; i < 30; i++) s.bumpBelief('pip', 'k', 'K lifts me.', 10)
  expect(s.beliefs('pip')[0].evidence).toBe(20)
  s.fadeBeliefs('pip', 11); expect(s.beliefs('pip')[0].evidence).toBe(19)
  s.fadeBeliefs('pip', 10); expect(s.beliefs('pip')[0].evidence).toBe(19)
  s.bumpBelief('pip', 'one', 'One.', 1); s.fadeBeliefs('pip', 5)
  expect(s.beliefs('pip').map((b) => b.key)).toEqual(['k'])
})
test('fading brings a belief saved above twenty into range, touched or not', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'seedlings-')), 'b.db')
  const s = openStore(path); const raw = new Database(path)
  s.bumpBelief('pip', 'old', 'Old.', 1); s.bumpBelief('pip', 'new', 'New.', 100)
  raw.prepare('update beliefs set evidence = 150').run(); raw.close()
  s.fadeBeliefs('pip', 50)
  expect(Object.fromEntries(s.beliefs('pip').map((b) => [b.key, b.evidence]))).toEqual({ old: 19, new: 20 })
})
test('memories weaken, but never below one, and strength stops at five', () => {
  const s = openStore(':memory:')
  const id = s.addMemory({ characterId: 'pip', text: 'x', kind: 'fact', sinceMinutes: 0 })
  for (let i = 0; i < 8; i++) s.strengthen([id])
  expect(s.memories('pip')[0].strength).toBe(5)
  for (let i = 0; i < 8; i++) s.weaken([id])
  expect(s.memories('pip')[0].strength).toBe(1)
  s.matchMemories([id], 700); expect(s.memories('pip')[0]).toMatchObject({ lastMatchedMinutes: 700, key: null })
})
test('ensureColumn is safe to repeat', () => {
  const db = new Database(':memory:'); db.exec('create table t (a text)')
  ensureColumn(db, 't', 'b', 'real not null default 0'); ensureColumn(db, 't', 'b', 'real not null default 0')
  expect(db.prepare('pragma table_info(t)').all()).toHaveLength(2)
})
test('a database from stage 3 gains the new columns and keeps its rows', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'seedlings-')), 'old.db')
  const old = new Database(path)
  old.exec(`create table memories (id integer primary key autoincrement, characterId text not null, text text not null, kind text not null,
    strength integer not null default 1, recalled integer not null default 0, sinceMinutes real not null, lastRecalledMinutes real not null default 0);
    create table beliefs (characterId text not null, key text not null, text text not null, evidence integer not null, primary key (characterId, key));
    insert into memories (characterId, text, kind, strength, sinceMinutes) values ('pip', 'old one', 'fact', 4, 30);
    insert into beliefs values ('pip', 'k', 'K lifts me.', 3);`)
  old.close()
  for (const _ of [1, 2]) {    // reopening must not trip over the columns already there
    const s = openStore(path)
    expect(s.memories('pip')[0]).toMatchObject({ text: 'old one', strength: 4, sinceMinutes: 30, lastMatchedMinutes: 0, strengthMinutes: 0, key: null })
    expect(s.beliefs('pip')).toEqual([{ characterId: 'pip', key: 'k', text: 'K lifts me.', evidence: 3 }])
  }
  const s = openStore(path); s.bumpBelief('pip', 'k', 'K lifts me.', 50); expect(s.beliefs('pip')[0].evidence).toBe(4)
})

test('a thing on the mind is kept, said again, and counted from when this ships', () => {
  const s = openStore(':memory:')
  const a = s.addMindItem({ characterId: 'pip', kind: 'want', text: 'a roof', sinceMinutes: 400 })
  const b = s.addMindItem({ characterId: 'pip', kind: 'worry', text: 'rain', sinceMinutes: 300 })
  s.keepMindItem(b, 'rain again', 900)
  expect(s.openMindItems('pip').map((i) => [i.id, i.text, i.keptMinutes])).toEqual([[b, 'rain again', 900], [a, 'a roof', 400]])
})
test('items open when this ships count their five days from then', () => {
  const dir = mkdtempSync(join(tmpdir(), 'seedlings-')); const path = join(dir, 'old.db')
  const raw = new Database(path)
  raw.exec("create table mind_items (id integer primary key autoincrement, characterId text not null, kind text not null, text text not null, sinceMinutes real not null, open integer not null default 1)")
  raw.exec("insert into mind_items (characterId, kind, text, sinceMinutes) values ('pip', 'want', 'a roof', 5)"); raw.close()
  const s = openStore(path)
  expect(s.openMindItems('pip')[0].keptMinutes).toBeNull()
  s.startKeeping(60000); expect(s.openMindItems('pip')[0].keptMinutes).toBe(60000)
  s.startKeeping(70000); expect(s.openMindItems('pip')[0].keptMinutes).toBe(60000)
  s.close()
})
test('a memory with a key is renewed in place, one for each character and key', () => {
  const s = openStore(':memory:')
  s.addMemory({ characterId: 'mo', text: 'other', kind: 'fact', sinceMinutes: 1 })
  s.renewMemory('mo', 'slept-out', 'one', 'moment', 100)
  const [, first] = s.memories('mo'); s.strengthen([first.id])
  s.renewMemory('mo', 'slept-out', 'two', 'moment', 200)
  s.renewMemory('fen', 'slept-out', 'hers', 'moment', 200); s.renewMemory('mo', 'something-else', 'three', 'fact', 300)
  expect(s.memories('mo').map((m) => [m.text, m.key])).toEqual([['other', null], ['two', 'slept-out'], ['three', 'something-else']])
  expect(s.memories('mo')[1]).toMatchObject({ id: first.id, kind: 'moment', sinceMinutes: 200, strength: 2 })
  expect(s.memories('fen').map((m) => m.text)).toEqual(['hers'])
  s.dropMemories([first.id]); s.renewMemory('mo', 'slept-out', 'again', 'moment', 400)
  expect(s.memories('mo').filter((m) => m.key === 'slept-out').map((m) => m.text)).toEqual(['again'])
})

const notice = (over = {}) => ({ id: 'pn1', boardId: 'b9', by: 'c1', byName: 'Erin', kind: 'note' as const, heading: 'Supper', text: 'Stew at dusk.',
  mood: null, shapes: [], minute: 600, answering: null, ...over })
test('everything ever pinned is kept, with when and why it came down', () => {
  const s = openStore(':memory:')
  s.addNotice(notice()); s.addNotice(notice({ id: 'pn2', kind: 'poster', heading: 'Fair', text: '', mood: 'joyful', shapes: [{ kind: 'sun', x: 1, y: 2, size: 3, colour: '#fff', turn: 0 }] }))
  s.addNotice(notice({ id: 'pn3', heading: 'Re: Supper', answering: 'pn1' }))
  s.noticeDown('pn1', 700, 'taken down'); s.noticeDown('pn1', 800, 'the board is gone')    // what has come down stays as it came down
  expect(s.noticeHistory()).toEqual([
    { ...notice(), downMinute: 700, downWhy: 'taken down' },
    { ...notice({ id: 'pn2', kind: 'poster', heading: 'Fair', text: '', mood: 'joyful', shapes: [{ kind: 'sun', x: 1, y: 2, size: 3, colour: '#fff', turn: 0 }] }), downMinute: null, downWhy: null },
    { ...notice({ id: 'pn3', heading: 'Re: Supper', answering: 'pn1' }), downMinute: null, downWhy: null },
  ])
})
test('a database from stage 3 gains the notices table', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'seedlings-')), 'old.db')
  new Database(path).close()
  const s = openStore(path); s.addNotice(notice()); s.close()
  expect(openStore(path).noticeHistory()).toHaveLength(1)
})
