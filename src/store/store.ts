/** Everything the town keeps: the world, every turn, memory, diary, and what was spent. One SQLite file. */

import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'
import type { MemoryKind, Notice, Picture, World } from '../shared/types.ts'

export type { MemoryKind } from '../shared/types.ts'
export type MindKind = 'want' | 'worry' | 'question' | 'promise'

export type TurnRow = {
  id: number
  characterId: string
  kind: 'turn' | 'reflection'
  realTs: number
  worldMinutes: number
  observation: string
  systemPrompt: string
  userPrompt: string
  rawReply: string
  decision: string
  results: string
  model: string
  allowance: number
  inputTokens: number
  outputTokens: number
}
export type Memory = {
  id: number
  characterId: string
  text: string
  kind: MemoryKind
  strength: number
  recalled: number
  sinceMinutes: number
  lastRecalledMinutes: number
  /** when it last matched the scene closely; 0 for a memory from stage 3 */
  lastMatchedMinutes: number
  /** when strength last changed at a bedtime; 0 if never */
  strengthMinutes: number
  key: string | null
}
export type Belief = { characterId: string; key: string; text: string; evidence: number }
/** keptMinutes is when it was last put on the mind or said again; it lapses five days after that. */
export type MindItem = { id: number; characterId: string; kind: MindKind; text: string; sinceMinutes: number; keptMinutes: number | null }
export type DiaryEntry = {
  id: number
  characterId: string
  worldMinutes: number
  text: string
  fromTurn: number
  toTurn: number
}

/** One visit to the café's terminal. */
export type Lookup = {
  characterId: string
  realTs: number
  worldMinutes: number
  kind: 'topic' | 'paper'
  words: string
  outcome: 'found' | 'missing' | 'failed'
  title: string
}

/** Something the owner caused, or tried to. */
export type OwnerEvent = { kind: string; settings: string; realTs: number; ok: boolean; message: string }

/** Why a notice came down. */
export type NoticeDown = 'taken down' | 'its time was up' | 'no room' | 'the board is gone'
/** A notice as kept for good: downMinute and downWhy are null while it is up. */
export type PinnedNotice = Notice & { downMinute: number | null; downWhy: NoticeDown | null }

/** Whose spending to count, by character id. */
export type SpendPool = { only: string } | { except: string }

/** One thing said aloud, recorded once: who said it, to whom, who heard it, where and when. */
export type SpokenLine = { speakerId: string; speaker: string; toId: string | null; hearers: string[]; text: string; place: string; minute: number; realTs: number }

export type Store = {
  saveWorld(w: World): void
  loadWorld(): World | null
  addTurn(t: Omit<TurnRow, 'id'>): number
  getTurn(id: number): TurnRow | null
  /** queued moves add their results later */
  setTurnResults(id: number, results: string): void
  /** kind 'turn' only, both ends included */
  turnsBetween(characterId: string, fromId: number, toId: number): TurnRow[]
  /** the character's turns (not reflections) at or after a world minute, oldest first */
  turnsSince(characterId: string, fromMinute: number): TurnRow[]
  /** kind 'turn' only, newest first */
  recentTurns(characterId: string, limit: number): TurnRow[]
  /** 0 when there is none */
  lastTurnId(characterId: string): number
  addMemory(m: { characterId: string; text: string; kind: MemoryKind; sinceMinutes: number }): number
  /** writes the one memory a character has under this key, in place of the last; it then counts as begun now */
  renewMemory(characterId: string, key: string, text: string, kind: MemoryKind, minutes: number): void
  memories(characterId: string): Memory[]
  touchMemories(ids: number[], minutes: number): void
  /** a true match was found; recorded when the memory was last matched */
  matchMemories(ids: number[], minutes: number): void
  /** up to five */
  strengthen(ids: number[]): void
  /** never below one */
  weaken(ids: number[]): void
  /** records that strength changed at a bedtime */
  stampStrength(ids: number[], minutes: number): void
  /** brings every strength saved above five by stage 3 down to five */
  clampStrength(characterId: string): void
  dropMemories(ids: number[]): void
  /** evidence stops at twenty */
  bumpBelief(characterId: string, key: string, text: string, minutes: number): void
  /** takes one from every belief not bumped at or after `since`, and drops those left with none */
  fadeBeliefs(characterId: string, since: number): void
  /** most evidence first */
  beliefs(characterId: string): Belief[]
  dropBelief(characterId: string, key: string): void
  addMindItem(i: { characterId: string; kind: MindKind; text: string; sinceMinutes: number }): number
  /** most recently kept first */
  openMindItems(characterId: string): MindItem[]
  closeMindItems(ids: number[]): void
  /** says it again: the item takes the new wording and its five days start over */
  keepMindItem(id: number, text: string, minutes: number): void
  /** items saved before kept times existed count their five days from `minutes`; the rest are left alone */
  startKeeping(minutes: number): void
  addDiary(e: Omit<DiaryEntry, 'id'>): number
  /** newest first */
  diary(characterId: string, limit: number, beforeId?: number): DiaryEntry[]
  diaryEntry(id: number): DiaryEntry | null
  addSpend(ts: number, characterId: string, amount: number): void
  /** from is included, to is not */
  spentBetween(fromTs: number, toTs: number, pool?: SpendPool): number
  /** 0 when there is no history */
  averageSpend(lastN: number, pool?: SpendPool): number
  spendCount(pool?: SpendPool): number
  addLookup(l: Lookup): void
  lookupStats(): { total: number; missing: number; failed: number }
  /** lookups that found nothing, newest first */
  recentMisses(limit: number): Lookup[]
  /** topic lookups that found something, newest first */
  recentFinds(limit: number): Lookup[]
  addOwnerEvent(e: OwnerEvent): void
  /** newest first */
  ownerEvents(limit: number): OwnerEvent[]
  /** every picture ever made, hanging or taken down */
  addPicture(p: Picture): void
  /** newest first */
  gallery(limit: number): Picture[]
  /** every notice ever pinned, kept after it comes down */
  addNotice(n: Notice): void
  /** records when and why it came down; a notice comes down once */
  noticeDown(id: string, minute: number, why: NoticeDown): void
  /** oldest first */
  noticeHistory(): PinnedNotice[]
  addLine(l: SpokenLine): void
  /** what they said or heard from that minute on, oldest first */
  linesOf(characterId: string, fromMinute: number): SpokenLine[]
  getFlag(key: string): string | null
  setFlag(key: string, value: string | null): void
  /** runs the changes as one: all of them are written, or none */
  together(changes: () => void): void
  /** a whole copy of the database at that path, made while it stays open */
  backup(path: string): Promise<void>
  close(): void
}

const SCHEMA = `
create table if not exists world (id integer primary key check (id = 1), json text not null);
create table if not exists turns (
  id integer primary key autoincrement,
  characterId text not null, kind text not null, realTs integer not null, worldMinutes real not null,
  observation text not null, systemPrompt text not null, userPrompt text not null, rawReply text not null,
  decision text not null, results text not null, model text not null,
  allowance real not null, inputTokens integer not null, outputTokens integer not null
);
create index if not exists turns_by_character on turns (characterId, id);
create table if not exists memories (
  id integer primary key autoincrement,
  characterId text not null, text text not null, kind text not null,
  strength integer not null default 1, recalled integer not null default 0,
  sinceMinutes real not null, lastRecalledMinutes real not null default 0
);
create index if not exists memories_by_character on memories (characterId);
create table if not exists beliefs (
  characterId text not null, key text not null, text text not null, evidence integer not null,
  primary key (characterId, key)
);
create table if not exists mind_items (
  id integer primary key autoincrement,
  characterId text not null, kind text not null, text text not null, sinceMinutes real not null,
  open integer not null default 1
);
create table if not exists diary (
  id integer primary key autoincrement,
  characterId text not null, worldMinutes real not null, text text not null,
  fromTurn integer not null, toTurn integer not null
);
create index if not exists diary_by_character on diary (characterId, id);
create table if not exists ledger (
  id integer primary key autoincrement, ts integer not null, characterId text not null, amount real not null
);
create index if not exists ledger_by_ts on ledger (ts);
create table if not exists flags (key text primary key, value text not null);
create table if not exists lookups (
  id integer primary key autoincrement, characterId text not null, realTs integer not null, worldMinutes real not null,
  kind text not null, words text not null, outcome text not null, title text not null
);
create table if not exists owner_events (
  id integer primary key autoincrement, kind text not null, settings text not null, realTs integer not null, ok integer not null, message text not null
);
create table if not exists pictures (
  id text primary key, placeId text not null, byId text not null, byName text not null, title text not null,
  mood text not null, description text not null, minute real not null, shapes text not null
);
create table if not exists lines (
  id integer primary key autoincrement, speakerId text not null, speaker text not null, toId text,
  hearers text not null, text text not null, place text not null, minute real not null, realTs integer not null
);
create index if not exists lines_by_minute on lines (minute);
create table if not exists notices (
  id text primary key, boardId text not null, byId text not null, byName text not null, kind text not null, heading text not null,
  text text not null, mood text, shapes text not null, minute real not null, answering text, downMinute real, downWhy text
);
`

const TURN_COLUMNS =
  'characterId, kind, realTs, worldMinutes, observation, systemPrompt, userPrompt, rawReply, decision, results, model, allowance, inputTokens, outputTokens'

/** Adds a column to a table made by an older version; does nothing when it is already there. */
export function ensureColumn(db: Database.Database, table: string, column: string, ddl: string): void {
  const have = (db.prepare(`pragma table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column)
  if (!have) db.exec(`alter table ${table} add column "${column}" ${ddl}`)
}

/** Opens the database, creating its folder and tables. Use ':memory:' in tests. */
export function openStore(path: string): Store {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.exec(SCHEMA)
  ensureColumn(db, 'memories', 'lastMatchedMinutes', 'real not null default 0')
  ensureColumn(db, 'memories', 'strengthMinutes', 'real not null default 0')
  ensureColumn(db, 'memories', 'key', 'text')
  ensureColumn(db, 'beliefs', 'touchedMinutes', 'real not null default 0')
  ensureColumn(db, 'mind_items', 'keptMinutes', 'real')

  const each = (ids: number[], sql: string, ...before: unknown[]) => {
    const statement = db.prepare(sql)
    db.transaction(() => { for (const id of ids) statement.run(...before, id) })()
  }

  const saveWorld = db.prepare('insert into world (id, json) values (1, ?) on conflict (id) do update set json = excluded.json')
  const loadWorld = db.prepare('select json from world where id = 1')
  const addTurn = db.prepare(`insert into turns (${TURN_COLUMNS}) values (@${TURN_COLUMNS.split(', ').join(', @')})`)
  const getTurn = db.prepare('select * from turns where id = ?')
  const setTurnResults = db.prepare('update turns set results = ? where id = ?')
  const turnsSince = db.prepare("select * from turns where characterId = ? and kind = 'turn' and worldMinutes >= ? order by id")
  const turnsBetween = db.prepare("select * from turns where characterId = ? and kind = 'turn' and id between ? and ? order by id")
  const recentTurns = db.prepare("select * from turns where characterId = ? and kind = 'turn' order by id desc limit ?")
  const lastTurnId = db.prepare("select coalesce(max(id), 0) as id from turns where characterId = ? and kind = 'turn'")
  const addMemory = db.prepare('insert into memories (characterId, text, kind, sinceMinutes) values (@characterId, @text, @kind, @sinceMinutes)')
  const memories = db.prepare('select * from memories where characterId = ? order by id')
  const renewMemory = db.prepare('update memories set text = ?, kind = ?, sinceMinutes = ? where characterId = ? and key = ?')
  const addKeyedMemory = db.prepare('insert into memories (characterId, text, kind, sinceMinutes, key) values (?, ?, ?, ?, ?)')
  const bumpBelief = db.prepare(
    'insert into beliefs (characterId, key, text, evidence, touchedMinutes) values (?, ?, ?, 1, ?) on conflict (characterId, key) do update set evidence = min(20, evidence + 1), text = excluded.text, touchedMinutes = excluded.touchedMinutes',
  )
  const clampBeliefs = db.prepare('update beliefs set evidence = min(20, evidence) where characterId = ? and evidence > 20')
  const fadeBeliefs = db.prepare('update beliefs set evidence = evidence - 1 where characterId = ? and touchedMinutes < ?')
  const dropFaded = db.prepare('delete from beliefs where characterId = ? and evidence <= 0')
  const beliefs = db.prepare('select characterId, key, text, evidence from beliefs where characterId = ? order by evidence desc, key')
  const addMindItem = db.prepare('insert into mind_items (characterId, kind, text, sinceMinutes, keptMinutes) values (@characterId, @kind, @text, @sinceMinutes, @sinceMinutes)')
  const openMindItems = db.prepare('select id, characterId, kind, text, sinceMinutes, keptMinutes from mind_items where characterId = ? and open = 1 order by keptMinutes desc, id desc')
  const addDiary = db.prepare('insert into diary (characterId, worldMinutes, text, fromTurn, toTurn) values (@characterId, @worldMinutes, @text, @fromTurn, @toTurn)')
  const diary = db.prepare('select * from diary where characterId = ? and id < ? order by id desc limit ?')
  const diaryEntry = db.prepare('select * from diary where id = ?')
  const addSpend = db.prepare('insert into ledger (ts, characterId, amount) values (?, ?, ?)')
  // One statement per pool shape: everyone, only one character, or everyone but one.
  const whose = (pool: SpendPool | undefined) =>
    pool === undefined ? { where: '1 = 1', args: [] } : 'only' in pool ? { where: 'characterId = ?', args: [pool.only] } : { where: 'characterId != ?', args: [pool.except] }
  const statements = new Map<string, Database.Statement>()
  const ask = (sql: string) => {
    let statement = statements.get(sql)
    if (!statement) statements.set(sql, (statement = db.prepare(sql)))
    return statement
  }
  const addLookup = db.prepare('insert into lookups (characterId, realTs, worldMinutes, kind, words, outcome, title) values (@characterId, @realTs, @worldMinutes, @kind, @words, @outcome, @title)')
  const lookupStats = db.prepare("select count(*) as total, coalesce(sum(outcome = 'missing'), 0) as missing, coalesce(sum(outcome = 'failed'), 0) as failed from lookups")
  const recentMisses = db.prepare("select characterId, realTs, worldMinutes, kind, words, outcome, title from lookups where outcome = 'missing' order by id desc limit ?")
  const addOwnerEvent = db.prepare('insert into owner_events (kind, settings, realTs, ok, message) values (?, ?, ?, ?, ?)')
  const ownerEvents = db.prepare('select kind, settings, realTs, ok, message from owner_events order by id desc limit ?')
  const recentFinds = db.prepare("select characterId, realTs, worldMinutes, kind, words, outcome, title from lookups where outcome = 'found' and kind = 'topic' order by id desc limit ?")
  const addPicture = db.prepare('insert into pictures (id, placeId, byId, byName, title, mood, description, minute, shapes) values (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const gallery = db.prepare('select * from pictures order by rowid desc limit ?')
  const addNotice = db.prepare('insert into notices (id, boardId, byId, byName, kind, heading, text, mood, shapes, minute, answering) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const noticeDown = db.prepare('update notices set downMinute = ?, downWhy = ? where id = ? and downMinute is null')
  const noticeHistory = db.prepare('select * from notices order by rowid')
  const addLine = db.prepare('insert into lines (speakerId, speaker, toId, hearers, text, place, minute, realTs) values (@speakerId, @speaker, @toId, @hearers, @text, @place, @minute, @realTs)')
  // json_each so that an id is matched whole: c1 is not c17.
  const linesOf = db.prepare('select * from lines where minute >= ? and (speakerId = ? or exists (select 1 from json_each(hearers) where value = ?)) order by minute, id')
  const getFlag = db.prepare('select value from flags where key = ?')
  const setFlag = db.prepare('insert into flags (key, value) values (?, ?) on conflict (key) do update set value = excluded.value')
  const clearFlag = db.prepare('delete from flags where key = ?')

  return {
    saveWorld: (w) => { saveWorld.run(JSON.stringify(w)) },
    loadWorld: () => {
      const row = loadWorld.get() as { json: string } | undefined
      return row ? (JSON.parse(row.json) as World) : null
    },
    addTurn: (t) => Number(addTurn.run(t).lastInsertRowid),
    getTurn: (id) => (getTurn.get(id) as TurnRow | undefined) ?? null,
    setTurnResults: (id, results) => { setTurnResults.run(results, id) },
    turnsSince: (characterId, fromMinute) => turnsSince.all(characterId, fromMinute) as TurnRow[],
    turnsBetween: (characterId, fromId, toId) => turnsBetween.all(characterId, fromId, toId) as TurnRow[],
    recentTurns: (characterId, limit) => recentTurns.all(characterId, limit) as TurnRow[],
    lastTurnId: (characterId) => (lastTurnId.get(characterId) as { id: number }).id,
    addMemory: (m) => Number(addMemory.run(m).lastInsertRowid),
    renewMemory: (characterId, key, text, kind, minutes) => {
      if (renewMemory.run(text, kind, minutes, characterId, key).changes === 0) addKeyedMemory.run(characterId, text, kind, minutes, key)
    },
    memories: (characterId) => memories.all(characterId) as Memory[],
    touchMemories: (ids, minutes) => each(ids, 'update memories set recalled = recalled + 1, lastRecalledMinutes = ? where id = ?', minutes),
    matchMemories: (ids, minutes) => each(ids, 'update memories set lastMatchedMinutes = ? where id = ?', minutes),
    stampStrength: (ids, minutes) => each(ids, 'update memories set strengthMinutes = ? where id = ?', minutes),
    clampStrength: (characterId) => { db.prepare('update memories set strength = 5 where characterId = ? and strength > 5').run(characterId) },
    // Stage 3 could save a strength above five; the next change brings it into range.
    strengthen: (ids) => each(ids, 'update memories set strength = min(5, strength + 1) where id = ?'),
    weaken: (ids) => each(ids, 'update memories set strength = max(1, min(5, strength) - 1) where id = ?'),
    dropMemories: (ids) => each(ids, 'delete from memories where id = ?'),
    bumpBelief: (characterId, key, text, minutes) => { bumpBelief.run(characterId, key, text, minutes) },
    fadeBeliefs: (characterId, since) => { db.transaction(() => { clampBeliefs.run(characterId); fadeBeliefs.run(characterId, since); dropFaded.run(characterId) })() },
    beliefs: (characterId) => beliefs.all(characterId) as Belief[],
    dropBelief: (characterId, key) => { db.prepare('delete from beliefs where characterId = ? and key = ?').run(characterId, key) },
    addMindItem: (i) => Number(addMindItem.run(i).lastInsertRowid),
    openMindItems: (characterId) => openMindItems.all(characterId) as MindItem[],
    closeMindItems: (ids) => each(ids, 'update mind_items set open = 0 where id = ?'),
    keepMindItem: (id, text, minutes) => { db.prepare('update mind_items set text = ?, keptMinutes = ? where id = ?').run(text, minutes, id) },
    startKeeping: (minutes) => { db.prepare('update mind_items set keptMinutes = ? where keptMinutes is null').run(minutes) },
    addDiary: (e) => Number(addDiary.run(e).lastInsertRowid),
    diary: (characterId, limit, beforeId) => diary.all(characterId, beforeId ?? Number.MAX_SAFE_INTEGER, limit) as DiaryEntry[],
    diaryEntry: (id) => (diaryEntry.get(id) as DiaryEntry | undefined) ?? null,
    addSpend: (ts, characterId, amount) => { addSpend.run(ts, characterId, amount) },
    spentBetween: (fromTs, toTs, pool) => {
      const { where, args } = whose(pool)
      return (ask(`select coalesce(sum(amount), 0) as total from ledger where ts >= ? and ts < ? and ${where}`).get(fromTs, toTs, ...args) as { total: number }).total
    },
    averageSpend: (lastN, pool) => {
      const { where, args } = whose(pool)
      return (ask(`select coalesce(avg(amount), 0) as average from (select amount from ledger where ${where} order by id desc limit ?)`).get(...args, lastN) as { average: number }).average
    },
    spendCount: (pool) => {
      const { where, args } = whose(pool)
      return (ask(`select count(*) as n from ledger where ${where}`).get(...args) as { n: number }).n
    },
    addLookup: (l) => { addLookup.run(l) },
    lookupStats: () => lookupStats.get() as { total: number; missing: number; failed: number },
    recentMisses: (limit) => recentMisses.all(limit) as Lookup[],
    recentFinds: (limit) => recentFinds.all(limit) as Lookup[],
    addOwnerEvent: (e) => { addOwnerEvent.run(e.kind, e.settings, e.realTs, e.ok ? 1 : 0, e.message) },
    ownerEvents: (limit) => (ownerEvents.all(limit) as (Omit<OwnerEvent, 'ok'> & { ok: number })[]).map((e) => ({ ...e, ok: e.ok === 1 })),
    addPicture: (p) => { addPicture.run(p.id, p.placeId, p.by, p.byName, p.title, p.mood, p.description, p.minute, JSON.stringify(p.shapes)) },
    gallery: (limit) => (gallery.all(limit) as { id: string; placeId: string; byId: string; byName: string; title: string; mood: Picture['mood']; description: string; minute: number; shapes: string }[])
      .map((row) => ({ id: row.id, placeId: row.placeId, by: row.byId, byName: row.byName, title: row.title, mood: row.mood, description: row.description, minute: row.minute, shapes: JSON.parse(row.shapes) as Picture['shapes'] })),
    addNotice: (n) => { addNotice.run(n.id, n.boardId, n.by, n.byName, n.kind, n.heading, n.text, n.mood, JSON.stringify(n.shapes), n.minute, n.answering) },
    noticeDown: (id, minute, why) => { noticeDown.run(minute, why, id) },
    noticeHistory: () => (noticeHistory.all() as (Omit<PinnedNotice, 'by' | 'shapes'> & { byId: string; shapes: string })[])
      .map(({ byId, shapes, ...row }) => ({ ...row, by: byId, shapes: JSON.parse(shapes) as Notice['shapes'] })),
    addLine: (l) => { addLine.run({ ...l, hearers: JSON.stringify(l.hearers) }) },
    linesOf: (characterId, fromMinute) => (linesOf.all(fromMinute, characterId, characterId) as (Omit<SpokenLine, 'hearers'> & { hearers: string; id: number })[])
      .map(({ id: _id, ...row }) => ({ ...row, hearers: JSON.parse(row.hearers) as string[] })),
    getFlag: (key) => (getFlag.get(key) as { value: string } | undefined)?.value ?? null,
    setFlag: (key, value) => { if (value === null) clearFlag.run(key); else setFlag.run(key, value) },
    together: (changes) => { db.transaction(changes)() },
    backup: async (path) => { await db.backup(path) },
    close: () => { db.close() },
  }
}
