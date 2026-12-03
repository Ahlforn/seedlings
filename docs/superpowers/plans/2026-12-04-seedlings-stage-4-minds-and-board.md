# Seedlings Stage 4 (Minds, a Stake for Pip, a Notice Board) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Speech that never fails, minds with conversation threads and condensed memories, a Pip who knows and feels how the town stands, better models within the same budget, and a notice board, shipped as one release with a script that settles the saved town.

**Architecture:** The seam, turn, scheduler and facility contract stay. Refusals become private to the one refused. Speech goes into per-character threads (world) and one `lines` table (store) instead of memories; the bedtime call condenses the day. Beds, town facts and talk live in new small modules under `src/world/`. The board is a third facility under `src/facilities/board/`.

**Tech Stack:** unchanged: Node 24.2+ running `.ts` directly (`erasableSyntaxOnly`, no enums), TypeScript, `better-sqlite3`, `node:http`, Vitest with globals, Vite, Canvas 2D. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-04-seedlings-stage-4-design.md`, amending `2026-11-17-seedlings-design.md` and `2026-11-18-seedlings-stage-3-design.md` in the same folder. Part numbers below are that document's.

## Global Constraints

- Branch `stage-4`. Never push or merge: merging to `main` deploys, and that step is the owner's.
- Commit messages carry no co-author or AI attribution line (the owner's standing instruction).
- Nothing scripts behaviour: no text suggests building, housing, pinning or visiting, beyond Pip's sheet, THE TOWN, beds, sleeping out and Pip's mood.
- A stage 3 database (world JSON and tables) must load and run without the settle script. New world fields get defaults in `migrateWorld`; new columns are added in `openStore` when missing.
- Diaries and turns are never changed or deleted.
- No new kind of model call in the running town. Only `scripts/settle.ts` and `scripts/smoke.ts` add calls, and only when the owner runs them.
- Never print or log the contents of `.env`.
- Each task ends with `npm run typecheck` clean and `npm test` fully green. Where an existing test pins behaviour the spec changes, change that test in the same task and say so in the commit body.
- Comments in the code are plain sentences about why, as in the existing files.

## Review Focus

1. **A sleeper whose home is pulled down, closed or broken in the night** sleeps on as in the open, wakes, and never throws. (Task 8)
2. **A stage 3 world saved with someone asleep and unread `heard` lines** loads; what was heard is still seen once; the sleeper wakes normally. (Tasks 3 and 8)
3. **A bedtime answer naming ids that were not shown, or another character's,** changes nothing it should not. (Task 6)
4. **Names that share words:** "wander" with a building called The Wandering Signal; a part fitting two characters; a person and a place. An exact match wins and nothing is guessed. (Task 1)
5. **A queued `read_notice` or answer whose notice has come down, or whose board is gone,** is a plain private refusal. (Task 11)

## File Structure

| File | Responsibility |
|---|---|
| `src/shared/names.ts` | `resolveName`: kind matching of what a model wrote to a choice |
| `src/shared/recipe.ts` | `cutText`: cut at a sentence end, else a word |
| `src/world/talk.ts` (new) | threads: adding lines, when a thread ends, how it reads |
| `src/world/beds.ts` (new) | which beds there are, who may use them, sleeping in the open |
| `src/world/town.ts` (new) | THE TOWN: the facts Pip sees |
| `src/world/world.ts` | waking, Pip's morning, weather weights, migration |
| `src/world/seam.ts` | moves, offers, quiet refusals, observation |
| `src/mind/memory.ts` | recall, resting, fading, near-sameness |
| `src/mind/prompt.ts`, `reflect.ts`, `decision.ts`, `tiers.ts`, `sheet.ts` | prompts, reading replies, settings by tier |
| `src/town/turn.ts`, `scheduler.ts` | recording lines, bedtime condensing, the clock, tidying facilities |
| `src/budget/keeper.ts`, `src/config.ts`, `src/model/client.ts` | share, population rule, settings, timeout |
| `src/store/store.ts` | `lines`, `notices`, new columns, backup |
| `src/facilities/board/index.ts` (new) | the notice board |
| `src/town/settle.ts` (new), `scripts/settle.ts` (new) | settling the saved town |
| `web/*` | boards on the Town tab and the map |

---

### Task 1: Refusals leave nothing behind, and names are matched kindly (parts 1 and 2)

**Files:**
- Modify: `src/shared/names.ts`, `src/world/seam.ts`, `src/mind/memory.ts`, `src/facilities/contract.ts`, `src/facilities/cafe/index.ts`, `src/town/turn.ts`
- Test: `tests/shared/names.test.ts` (new), `tests/world/seam.test.ts`, `tests/mind/memory.test.ts`, `tests/facilities/cafe.test.ts`, `tests/town/turn.test.ts`

**Interfaces — Produces:**
- `resolveName(given: string, choices: string[]): { ok: true; name: string } | { ok: false; matches: string[] }`. Exact (by `same`, after stripping trailing punctuation) wins; otherwise a choice matches when every word of `given` (each 3+ letters) is one of its words; one distinct match is ok.
- `ParamSpec.open?: true`: choices are shown in the prompt but not checked; the move resolves the value itself.
- `FacilityOutcome` failure: `{ ok: false; reason: string; moodDelta?: number; event?: string }` (`quiet` is gone).
- `refuse(message: string, label: string): ActResult`: one quiet refusal for every reason; `quietly` is gone. `beliefFor` returns null for any unsuccessful result.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/shared/names.test.ts
import { resolveName } from '../../src/shared/names.ts'
const people = ['anyone', 'Old Wren', 'Marta Vell', 'Maren Vasq']
test('a name is found whatever its case, article or punctuation, and by a part that fits one', () => {
  expect(resolveName('maren vasq.', people)).toEqual({ ok: true, name: 'Maren Vasq' })
  expect(resolveName('Wren', people)).toEqual({ ok: true, name: 'Old Wren' })
  expect(resolveName('the Wren!', people)).toEqual({ ok: true, name: 'Old Wren' })
})
test('a part that fits several, or none, is not guessed', () => {
  expect(resolveName('pond', ['north of the pond', 'east of the pond'])).toEqual({ ok: false, matches: ['north of the pond', 'east of the pond'] })
  expect(resolveName('Marta Vasq', people)).toEqual({ ok: false, matches: [] })
  expect(resolveName('', people)).toEqual({ ok: false, matches: [] })
})
// Review Focus 4
test('an exact match wins over parts', () => {
  expect(resolveName('wander', ['wander', 'The Wandering Signal'])).toEqual({ ok: true, name: 'wander' })
  expect(resolveName('Wren', ['Wren', 'Old Wren'])).toEqual({ ok: true, name: 'Wren' })
  expect(resolveName('Fen', ['Fen Lane', 'Old Fen'])).toEqual({ ok: false, matches: ['Fen Lane', 'Old Fen'] })
})
```

```ts
// tests/world/seam.test.ts
test('a refused move costs no mood, is no event, and says what would work', () => {
  const w = createWorld(1); const before = { mood: character(w, PIP_ID).body.mood, events: w.events.length }
  for (const move of [{ action: 'fly', params: {} }, { action: 'look_at', params: { target: 'the moon' } }, { action: 'start_building', params: { site: 'nowhere', purpose: 'home' } }]) {
    const r = act(w, PIP_ID, move)
    expect(r).toMatchObject({ success: false, moodDelta: 0, minutes: 0 }); expect(r.message.length).toBeGreaterThan(10)
  }
  expect(character(w, PIP_ID).body.mood).toBe(before.mood); expect(w.events).toHaveLength(before.events)
  expect(act(w, PIP_ID, { action: 'look_at', params: { target: 'the moon' } }).message).toContain('the pond')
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
```

```ts
// tests/mind/memory.test.ts — replaces the "keeps going wrong" assertion
expect(beliefFor({ ...r, success: false, moodDelta: -0.05 })).toBeNull()
// tests/facilities/cafe.test.ts
test('finding nothing is something that happened: a small dip and an event, and no belief', async () => {
  // look_up 'moths' at an open café with a fetch that finds nothing
  expect(r).toMatchObject({ success: false, moodDelta: -0.05, message: 'You look for moths but find nothing about it.' })
  expect(w.events.at(-1)!.text).toBe('Mo looked for moths and found nothing')
})
test('an unreachable café is a private refusal', async () => {
  expect(r).toMatchObject({ success: false, moodDelta: 0 }); expect(w.events).toHaveLength(eventsBefore)
})
// tests/town/turn.test.ts — the refused move test now expects no belief
expect(d.store.beliefs(PIP_ID)).toEqual([])
test('saved beliefs that something keeps going wrong are not shown', async () => {
  const d = deps(['{"do":[{"action":"wait","params":{}}]}']); d.store.bumpBelief(PIP_ID, 'saying something out loud:wrong', 'Saying something out loud keeps going wrong.')
  await runTurn(d, PIP_ID)
  expect(d.model.requests[0].user).not.toContain('keeps going wrong')
})
```

- [ ] **Step 2: Run them** — `npx vitest run tests/shared tests/world tests/mind tests/facilities tests/town`. Expected: FAIL on the new tests (`resolveName` is not exported).
- [ ] **Step 3: Implement `resolveName`,** then use it in `check()` for every offered param that is not `open`, writing the canonical name into a copy of `params` that `perform` receives. Ambiguous: `"pond" could be north of the pond or east of the pond. Say which.` No match: `For target you gave "the moon". Choose one of: …`.
- [ ] **Step 4: Make refusals private:** `refuse` as in Produces; `REFUSAL_MOOD` and `quietly` go. A café miss applies its `moodDelta` and `event` and is still `success: false`. In `turn.ts` drop beliefs whose key ends in `:wrong` before `whatISee`.
- [ ] **Step 5: Run `npm run typecheck && npm test`.** Expected: PASS.
- [ ] **Step 6: Commit** — `feat: refusals are private, and names are matched kindly`

### Task 2: Speech always lands (part 1)

**Files:**
- Modify: `src/shared/recipe.ts`, `src/world/seam.ts`, `src/mind/decision.ts`
- Test: `tests/shared/recipe.test.ts`, `tests/world/seam.test.ts`, `tests/mind/decision.test.ts`

**Interfaces:**
- Consumes: `resolveName`, `ParamSpec.open`.
- Produces:
  - `cutText(text: string, max: number): string` — cleaned; whole when it fits; else cut after the last `.`, `!`, `?` or `…` that fits, provided that keeps at least half of `max`; else at the last space; else plainly.
  - `ActResult.spoken: Spoken | null`, `type Spoken = { text: string; toId: string | null; hearers: string[]; place: string }`.
  - `placeOf(world: World, c: Character): string` in `seam.ts` (the name `leave_note` uses today, or `the open ground`).
  - `SPEECH_MAX = NOTE_MAX = 400`; in `decision.ts` `THOUGHT_MAX = 300` (consider, because), `MEMORY_MAX = 300`, both cut with `cutText`.

- [ ] **Step 1: Write the failing tests**

```ts
test('long words end at a sentence, else at a word', () => {
  expect(cutText('One thing. Another thing here.', 20)).toBe('One thing.')
  expect(cutText('a few plain words without end', 14)).toBe('a few plain')
  expect(cutText('Hi. ' + 'word '.repeat(30), 50).length).toBeGreaterThan(40)   // "Hi." alone keeps too little
  expect(cutText('short', 20)).toBe('short')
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
test('a name that fits two people is said to anyone', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID); addInhabitant(w, 'Old Fen', pip.at); addInhabitant(w, 'Fen Lane', pip.at)
  const r = act(w, PIP_ID, { action: 'speak', params: { to: 'Fen', text: 'Hello' } })
  expect(r.addressed).toBeNull(); expect(r.heardBy).toHaveLength(2)
})
test('speech and notes hold 400 characters and end whole', () => {
  const w = createWorld(1); const long = 'This is one sentence of it. '.repeat(30)
  act(w, PIP_ID, { action: 'speak', params: { text: long } })
  expect(character(w, PIP_ID).said.length).toBeLessThanOrEqual(400); expect(character(w, PIP_ID).said.endsWith('.')).toBe(true)
})
```

Also pin in `decision.test.ts` that a 290-character `consider` survives whole and a 350-character one is cut to at most 300.

- [ ] **Step 2: Run** `npx vitest run tests/shared tests/world tests/mind`. Expected: FAIL.
- [ ] **Step 3: Implement.** `speak.to` becomes `open` and resolves over every other character's name. Keep the empty-text refusal's wording. Hints state `at most 400 characters`. Message suffixes come in the order: unknown name, the one named, nobody near; "Nobody is near enough to hear." is left out when the one named is already reported asleep or too far.
- [ ] **Step 4: Run `npm run typecheck && npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `feat: speech always lands, and ends whole`

### Task 3: Conversation threads, and one record of what was said (part 3)

**Files:**
- Create: `src/world/talk.ts`
- Modify: `src/shared/types.ts`, `src/world/world.ts`, `src/world/seam.ts`, `src/store/store.ts`, `src/town/turn.ts`, `src/mind/prompt.ts`, `src/mind/memory.ts`, `tests/world/helpers.ts`
- Test: `tests/world/talk.test.ts` (new), `tests/world/seam.test.ts`, `tests/world/world.test.ts`, `tests/store/store.test.ts`, `tests/town/turn.test.ts`, `tests/mind/prompt.test.ts`

**Interfaces:**
- Consumes: `ActResult.spoken`.
- Produces:
  - `type TalkLine = { from: string; mine: boolean; to: string | null; toYou: boolean; text: string; minute: number; fresh: boolean }`; `Character.talk: TalkLine[]` replaces `heard` (and `Heard`, `HEARD_MAX` go).
  - `talk.ts`: `TALK_KEEP = 14`, `TALK_GAP = 120`, `addTalk(c: Character, line: TalkLine): void`, `thread(c: Character, now: number): TalkLine[]` (empty once `now - last.minute > TALK_GAP`), `talkWords(line: TalkLine): string`, `markRead(c: Character): void`.
  - `World.events: { minute: number; text: string; speech?: true }[]`; `addEvent(world, text, speech?: boolean)`.
  - `Observation.conversation: string[]` replaces `heard`.
  - Store: `addLine(l: SpokenLine): void`; `linesOf(characterId: string, fromMinute: number): SpokenLine[]` (said or heard by them, oldest first); `type SpokenLine = { speakerId: string; speaker: string; toId: string | null; hearers: string[]; text: string; place: string; minute: number; realTs: number }`; table `lines`, indexed by `minute`.

- [ ] **Step 1: Write the failing tests**

```ts
test('both sides of a conversation are in the thread, in order, with what is new marked', () => {
  const w = createWorld(1); const pip = character(w, PIP_ID); const mo = addInhabitant(w, 'Mo', pip.at)
  act(w, PIP_ID, { action: 'speak', params: { to: 'Mo', text: 'Cold, isn\'t it?' } })
  act(w, mo.id, { action: 'speak', params: { to: 'Pip', text: 'Very.' } })
  expect(observe(w, PIP_ID).conversation).toEqual(['You said to Mo: "Cold, isn\'t it?"', 'Mo said to you: "Very." (new)'])
  expect(observe(w, mo.id).conversation).toEqual(['Pip said to you: "Cold, isn\'t it?" (new)', 'You said to Pip: "Very."'])
})
test('a thread keeps fourteen lines and ends after two quiet hours', () => {
  const w = createWorld(1); const c = character(w, PIP_ID)
  for (let i = 0; i < 16; i++) addTalk(c, { from: 'Mo', mine: false, to: null, toYou: false, text: `${i}`, minute: i, fresh: true })
  expect(thread(c, 20)).toHaveLength(14); expect(thread(c, 20)[0].text).toBe('2')
  expect(thread(c, 15 + 120)).toHaveLength(14); expect(thread(c, 15 + 121)).toEqual([])
  addTalk(c, { from: 'Mo', mine: false, to: null, toYou: false, text: 'again', minute: 400, fresh: true })
  expect(thread(c, 400).map((l) => l.text)).toEqual(['again'])
})
test('speech leaves no memories, and distant speech is not among what happened', () => {
  // Pip and Mo together, Fen ten tiles off; Pip speaks
  expect(r.leaves).toEqual([]); expect(observe(w, fen.id).recentEvents.join()).not.toContain('Hello')
  expect(w.events.at(-1)).toMatchObject({ text: 'Pip said to Mo: "Hello"', speech: true })   // the watch page still shows it
})
test("what happened leaves out one's own doings and reaches back past speech", () => {
  // 'Mo ate at the berry bush', then 20 speech events, then 'Pip walked to the pond'
  expect(observe(w, PIP_ID).recentEvents).toEqual(['Mo ate at the berry bush'])
})
test('who is around says who can hear', () => {
  // Mo 2 tiles away awake; Fen 9 tiles away; Dot 1 tile away asleep
  expect(observe(w, PIP_ID).people).toEqual(["Dot, in arm's reach, asleep", 'Mo, a few steps away, near enough to hear you, idle', 'Fen, a walk away, idle'])
})
// Review Focus 2
test('a stage 3 world with something heard shows it once more as new', () => {
  // delete c.talk, set c.heard = [{ from: 'Mo', text: 'Hi', minute: w.minutes, toYou: true }], migrateWorld
  expect(observe(w, PIP_ID).conversation).toEqual(['Mo said to you: "Hi" (new)']); expect('heard' in character(w, PIP_ID)).toBe(false)
})
test('every line is recorded once with who heard it, from first and queued moves alike', async () => {
  // runTurn: [look_at the pond, speak 'cold'] with Mo at the pond; performQueued
  expect(d.store.linesOf(mo.id, 0)).toMatchObject([{ speaker: 'Pip', hearers: [mo.id], text: 'cold' }])
  expect(d.store.linesOf(PIP_ID, 0)).toHaveLength(1); expect(d.store.linesOf('nobody', 0)).toEqual([])
})
test('lines are marked read only when the model could be asked', async () => { /* as today's heard test, on talk[0].fresh */ })
```

- [ ] **Step 2: Run** `npx vitest run tests/world tests/store tests/town tests/mind`. Expected: FAIL.
- [ ] **Step 3: Implement.** `perform` in `turn.ts` writes `result.spoken` with `store.addLine`. The prompt section is `THE CONVERSATION:` in place of `YOU HEARD:`. `recall` uses `o.conversation` where it used `o.heard`. `hurry` still goes by `addressed`. An id inside `hearers` is matched whole (`c1` is not `c17`): test it in the store.
- [ ] **Step 4: Run `npm run typecheck && npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `feat: conversations have a thread; speech is recorded once`

### Task 4: A character knows what it just did, and has room to think (part 3)

**Files:**
- Modify: `src/store/store.ts`, `src/town/turn.ts`, `src/mind/prompt.ts`, `src/world/seam.ts` (manifest)
- Test: `tests/town/turn.test.ts`, `tests/mind/prompt.test.ts`, `tests/world/seam.test.ts`

**Interfaces — Produces:**
- `store.recentTurns(characterId: string, limit: number): TurnRow[]` (kind `turn`, newest first).
- `justDid(store: Store, characterId: string): string[]` in `turn.ts`: last four results, oldest first, as `${Label}: ${message}` or `${Label}, which did not work: ${message}`.
- `whatISee(o, recalled, beliefs, loudest, did: string[])`.
- `Manifest.fact: string` = `Only the things listed change the world. Saying or planning a thing does not do it.`, shown in the system prompt after the stance.

- [ ] **Step 1: Write the failing tests**

```ts
test('the next turn says what was just done and why it did not work', async () => {
  const d = deps(['{"do":[{"action":"look_at","params":{"target":"the moon"}}]}', '{"do":[{"action":"wait","params":{}}]}'])
  await runTurn(d, PIP_ID); await runTurn(d, PIP_ID)
  expect(d.model.requests[1].user).toContain('WHAT YOU JUST DID:\n- Looking closely at something, which did not work: For target you gave "the moon".')
  expect(JSON.parse(d.store.recentTurns(PIP_ID, 1)[0].observation).did).toHaveLength(1)
})
test('only the last four moves are shown, oldest first, queued ones included', async () => { /* three turns, five results; expect four */ })
test('the prompt leaves room for a thought', () => {
  const s = systemPrompt(manifest('origin'), observe(createWorld(1), PIP_ID), PIP_SHEET)
  expect(s).not.toContain('fifteen words'); expect(s).toContain('one to three sentences')
  expect(s).toContain('Only the things listed change the world. Saying or planning a thing does not do it.')
})
```

- [ ] **Step 2: Run** `npx vitest run tests/town tests/mind tests/world`. Expected: FAIL.
- [ ] **Step 3: Implement.** The answer format in the system prompt becomes exactly:

```
{"consider": "what you think before you choose, one to three sentences", "do": [{"action": "<name>", "params": {...}}], "because": "your reason, in one sentence", "remember": {"text": "one thing from just now worth keeping, in your own words", "kind": "person|work|fact|moment"}}
```

Section order in `whatISee`: THE TIME, THE PLACE, HERE, YOUR HOME, THE TOWN (Task 10), WHO IS AROUND, WHAT YOU JUST DID, THE CONVERSATION, NOTES HERE, EARLIER, YOU REMEMBER, YOU HAVE LEARNED, ON YOUR MIND, YOUR BODY. Empty sections are left out. The recorded observation is `{ ...observation, did }`.
- [ ] **Step 4: Run `npm run typecheck && npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `feat: a character sees what it just did, and has room to think`

### Task 5: Recall that moves on, and beliefs that fade (parts 2 and 3)

**Files:**
- Modify: `src/mind/memory.ts`, `src/mind/tiers.ts`, `src/store/store.ts`, `src/town/turn.ts`
- Test: `tests/mind/memory.test.ts`, `tests/store/store.test.ts`, `tests/town/turn.test.ts`

**Interfaces — Produces:**
- `ensureColumn(db, table: string, column: string, ddl: string)` in `store.ts`, used for every new column in this plan.
- `Memory` gains `lastMatchedMinutes: number` (default 0) and `key: string | null`. `store.matchMemories(ids, minutes)`, `store.weaken(ids)` (never below 1); `strengthen` stops at 5.
- `recall(memories, o, n, now: number): { memory: Memory; shared: number }[]`.
- `tidyMemories(store, characterId, now: number, cap: number)`.
- `store.bumpBelief(characterId, key, text, minutes)` capped at evidence 20; `store.fadeBeliefs(characterId, since: number)` takes one from every belief not bumped at or after `since` and deletes those at 0. Column `touchedMinutes real not null default 0`.
- `MINDS`: `memoriesRecalled` 6 and 4; caps stay 200 and 60.

- [ ] **Step 1: Write the failing tests** (helper `mem` gains `lastMatchedMinutes: 0, key: null`)

```ts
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
test("the town's events no longer bring memories to mind", () => {
  const o = { ...observe(createWorld(1), PIP_ID), room: '', recentEvents: ['Erin looked at the lantern'] }
  expect(recall([mem(1, 'my lantern', 1, 0), mem(2, 'strong one', 3, 0)], o, 1, 9999)[0].memory.id).toBe(2)
})
test('strength grows with a true match and stops at five, and is lost after five days without one', () => {
  // matched today (lastMatchedMinutes = now - 60), strength 5 → 5; strength 2 → 3
  // last matched 5 days ago, strength 3 → 2; 6 days ago → stays 3 (once for every five days); strength 48 → 5
})
test('beyond the cap the weakest go, then the longest unrecalled, never anything under three days old', () => {
  // cap 2; ids: a strength 1 six days old, b strength 1 five days old recalled yesterday, c strength 3 nine days old, d strength 1 one hour old
  expect(left).toEqual([c, d])
})
test('beliefs stop at twenty, fade when untouched for a day, and go at nothing', () => {
  for (let i = 0; i < 30; i++) s.bumpBelief('pip', 'k', 'K lifts me.', 10)
  expect(s.beliefs('pip')[0].evidence).toBe(20)
  s.fadeBeliefs('pip', 11); expect(s.beliefs('pip')[0].evidence).toBe(19)
  s.fadeBeliefs('pip', 10); expect(s.beliefs('pip')[0].evidence).toBe(19)
})
test('a database from stage 3 gains the new columns and keeps its rows', () => { /* create the old tables by hand in a temp file, insert, openStore, read */ })
```

- [ ] **Step 2: Run** `npx vitest run tests/mind tests/store tests/town`. Expected: FAIL.
- [ ] **Step 3: Implement.** Scene words: conversation, people, room, here, notes, body. Score: `(1 + 2 × shared) × (1 + log2(min(strength, 5)))`, × 0.25 when `now - lastRecalledMinutes <= 360`, `lastRecalledMinutes > 0` and no speaker in `o.conversation` is named in the memory (whole name or a word of it with 3+ letters). Two places still go to the newest. `runTurn` calls `touchMemories` for all and `matchMemories` for those with `shared >= 2`. `tidyMemories` strengthens those matched in the last 1,440 minutes; otherwise, with `days = floor((now - max(lastMatchedMinutes, sinceMinutes)) / 1440)`, weakens when `days > 0 && days % 5 === 0`; then drops beyond the cap, sparing `sinceMinutes > now - 4320`. End of day also calls `fadeBeliefs(characterId, now - 1440)`.
- [ ] **Step 4: Run `npm run typecheck && npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `feat: recall moves on, and beliefs fade`

### Task 6: Bedtime condenses the day; things on the mind lapse (part 3)

**Files:**
- Modify: `src/mind/reflect.ts`, `src/mind/memory.ts`, `src/store/store.ts`, `src/town/turn.ts`, `src/main.ts`, `src/model/scripted.ts`
- Test: `tests/mind/reflect.test.ts`, `tests/mind/memory.test.ts`, `tests/town/turn.test.ts`, `tests/store/store.test.ts`

**Interfaces:**
- Consumes: `store.linesOf`, `tidyMemories`.
- Produces:
  - `reflectionPrompt(i: { sheet: Sheet; clock: string; turns: TurnRow[]; earlier: Record<string, number>; open: MindItem[]; lines: SpokenLine[]; known: Memory[]; characterId: string; endOfDay: boolean }): { system: string; user: string }`.
  - `Reflection` gains `replaced: number[]` and `still: number[]`; `readReflection(text: string, endOfDay: boolean)` caps memories at 5 at bedtime, 3 otherwise.
  - `nearSame(a: string, b: string): boolean`: words of 4+ letters, shared ÷ all, at least 0.6; two texts with no such words are near the same only when equal.
  - `chooseLines(lines: SpokenLine[], characterId: string, max: number): SpokenLine[]` (by or to them first, then newest; returned oldest first), `touching(memories: Memory[], words: string, max: number): Memory[]` in `memory.ts`.
  - Store: `MindItem.keptMinutes: number`; `openMindItems` orders by `keptMinutes desc, id desc`; `keepMindItem(id, text: string, minutes)`; `startKeeping(minutes)` sets it where null; column `keptMinutes real`.

- [ ] **Step 1: Write the failing tests**

```ts
test('the bedtime prompt holds the day, what was said, and what is already known', () => {
  // endOfDay true, earlier { walking: 9 }, one line each way with Mo, known memory id 7
  expect(p.user).toContain('WHAT WAS SAID TODAY:\n- You said to Mo: "Hello"\n- Mo said to you: "Very cold."')
  expect(p.user).toContain('WHAT YOU ALREADY KNOW:\n- [7] fact: The pond is cold.')
  expect(p.user).toContain('Earlier in the day you also did: walking (9).')
  expect(p.system).toContain('"replaced"'); expect(p.system).toContain('"still"')
})
test("a daytime entry asks for no condensing", () => { /* endOfDay false: no WHAT WAS SAID TODAY, no "replaced"; "still" is there */ })
test('lines to or by the one writing come first, sixty at most, in order', () => { /* 100 overheard + 5 own old lines → 60, own 5 kept, sorted by minute */ })
test('bedtime adds lasting memories and drops the ones they replace', async () => {
  // memories [a 'The pond is cold.', b 'grey']; reply replaced [a.id], memories [{text:'The pond freezes at night.',kind:'fact'}]
  expect(d.store.memories(PIP_ID).map((m) => m.text).sort()).toEqual(['The pond freezes at night.', 'grey'])
})
// Review Focus 3
test('ids that were not shown change nothing', async () => {
  // reply names Mo's memory id and mind id, an unknown id and 'x' in replaced, done and still
  expect(d.store.memories(mo.id)).toHaveLength(1); expect(d.store.openMindItems(mo.id)).toHaveLength(1)
})
test('a thing on the mind lapses after five days unless kept or said again', async () => {
  // item at minute 0; entries at day 4 naming it in "still" → open at day 8; not named → closed by the entry at day 5
})
test('a new item that says nearly the same renews the old one', async () => {
  // open: promise 'Meet Mira at the well at first light' ; new: promise 'Meet Mira by the well at first light'
  expect(d.store.openMindItems(PIP_ID)).toHaveLength(1); expect(d.store.openMindItems(PIP_ID)[0].id).toBe(old)
})
test('items open when this ships count their five days from then', () => { /* keptMinutes null row; startKeeping(60000) → 60000; a second call changes nothing */ })
```

- [ ] **Step 2: Run** `npx vitest run tests/mind tests/store tests/town`. Expected: FAIL.
- [ ] **Step 3: Implement.** Lines come from `store.linesOf(id, lastBedtime)` where `lastBedtime` is flag `bedtime:<id>`, set to the world minute at each bedtime entry that was read, else `now - 1440`; at most 60. `known` at most 20. `earlier` counts results' labels in the day's turns beyond the twelve shown. Only ids in `known` may be replaced, only ids in `open` may be done or still. The bedtime system text adds: `Keep what the day meant and what you now know about people. Do not repeat a promise you have already noted. If a memory listed below is now said better or is no longer true, put its id in "replaced".` `main.ts` calls `store.startKeeping(world.minutes)` after loading. Lapse (`keptMinutes < now - 7200`) runs after every entry. The stand-in's diary reply gains the new keys.
- [ ] **Step 4: Run `npm run typecheck && npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `feat: bedtime condenses the day, and old promises lapse`

### Task 7: Models, effort and budget (part 4)

**Files:**
- Modify: `src/config.ts`, `src/mind/tiers.ts`, `src/budget/keeper.ts`, `src/model/client.ts`, `src/town/turn.ts`, `src/town/events.ts`, `src/town/scheduler.ts`, `src/main.ts`, `scripts/smoke.ts`, `docker-compose.yml`, `.env.example`, `README.md`
- Test: `tests/config.test.ts`, `tests/budget/keeper.test.ts`, `tests/model/client.test.ts`, `tests/town/turn.test.ts`, `tests/town/events.test.ts`, `tests/town/scheduler.test.ts`

**Interfaces — Produces:**
- `Config`: `pipEffort: string`, `inhabitantEffort: string`, `inhabitantShare: number` replace `reasoningEffort`; both models default `glm-5.3`; `maxTokens` default 16000.
- `effortFor(c: Character, config: Config): string` in `tiers.ts`.
- `DEFAULT_PACING`: `inhabitantShare: 0.75`, `turnsPerInhabitantDay: 75`. Client `timeoutMs` default 180_000.

- [ ] **Step 1: Write the failing tests**

```ts
test('effort by tier; the old setting speaks for inhabitants only', () => {
  expect(loadConfig(base)).toMatchObject({ pipModel: 'glm-5.3', inhabitantModel: 'glm-5.3', pipEffort: 'high', inhabitantEffort: 'low', inhabitantShare: 0.75, maxTokens: 16000 })
  expect(loadConfig({ ...base, SEEDLINGS_REASONING_EFFORT: 'medium' })).toMatchObject({ pipEffort: 'high', inhabitantEffort: 'medium' })
  expect(loadConfig({ ...base, SEEDLINGS_REASONING_EFFORT: 'low', SEEDLINGS_INHABITANT_EFFORT: '', SEEDLINGS_PIP_EFFORT: 'max' })).toMatchObject({ pipEffort: 'max', inhabitantEffort: '' })
  expect(() => loadConfig({ ...base, SEEDLINGS_PIP_EFFORT: 'huge' })).toThrow('SEEDLINGS_PIP_EFFORT')
  for (const bad of ['0', '1', '-1', 'x']) expect(() => loadConfig({ ...base, SEEDLINGS_INHABITANT_SHARE: bad })).toThrow('SEEDLINGS_INHABITANT_SHARE')
})
test('with inhabitants, Pip has a quarter', () => { /* share 2.0 a day: Pip may spend 0.5, inhabitants 1.5; alone, Pip has all */ })
test('the population counts on seventy-five thoughts each', () => {
  for (let i = 0; i < 20; i++) k.record('c4', used(0.0016))
  expect(k.supportable()).toBe(12)          // 60 × 0.75 / 30 = 1.5 a day; 1.5 / (0.0016 × 75) = 12.5
  for (let i = 0; i < 20; i++) k.record('c4', used(0.002))
  expect(k.supportable()).toBe(10)
})
test('Pip, inhabitants and a stranger\'s sheet each ask for their own effort', async () => { /* request.reasoningEffort: 'high', 'low', 'low' */ })
test('the clock does not lose the time a call took, and still does not live through a suspension', async () => {
  // a model that moves the clock 40 s on; step(5000) then step(45_000) → the world moved on by worldMinutesFor(50_000, 4)
  // then step(3_600_000) with no call → at most worldMinutesFor(2 * tickMs, 4)
})
test('a town asked to stop makes no further call in the step it is in', async () => {
  // Pip and an inhabitant both due; stop() is called from inside Pip's model call → one request in all
})
```

- [ ] **Step 2: Run** `npx vitest run tests/config.test.ts tests/budget tests/model tests/town`. Expected: FAIL.
- [ ] **Step 3: Implement.** The scheduler's cap is `2 * tickMs + calledMs`, where `calledMs` is what `deps.now()` says the previous step spent awaiting the model. `stop()` sets a flag checked before each call in `step`. `startTown` passes `config.inhabitantShare` into the keeper. Compose `stop_grace_period: 200s`, its comment, and the README's matching line.
- [ ] **Step 4: Rework `scripts/smoke.ts`.** Keep the one-call check with a key argument; by default it then replays, for each tier, the newest recorded turn's `systemPrompt` and `userPrompt` from `config.dbPath` when that file exists (opened read-only), five calls per tier, and prints per tier: model, effort, mean allowance, mean output tokens, any `length` finish, and calls a day = `monthlyAllowance / 30 × tier share ÷ mean`. Under 120 for Pip it prints `Set SEEDLINGS_PIP_EFFORT=low.` It records nothing in the ledger and says so, and keeps the balance warning. No database: the one-call check only.
- [ ] **Step 5: Update `.env.example` and the README settings table, budget and inhabitants sections** to the values above; `SEEDLINGS_REASONING_EFFORT` is described as the older setting for inhabitants only.
- [ ] **Step 6: Run `npm run typecheck && npm test`.** Expected: PASS. Run `grep -rn reasoningEffort src scripts` — expected: only `ModelRequest.reasoningEffort` in `client.ts` and the places that fill it.
- [ ] **Step 7: Commit** — `feat: one model for all, effort by tier, and a new split of the day`

### Task 8: Beds, and sleeping in the open (part 5)

**Files:**
- Create: `src/world/beds.ts`
- Modify: `src/shared/types.ts`, `src/world/world.ts`, `src/world/people.ts`, `src/world/clock.ts`, `src/facilities/contract.ts`, `src/world/seam.ts`, `src/store/store.ts`, `src/town/scheduler.ts`, `tests/world/helpers.ts`
- Test: `tests/world/beds.test.ts` (new), `tests/world/world.test.ts`, `tests/town/scheduler.test.ts`

**Interfaces — Produces:**
- `inWorldDay(minutes: number): number` in `clock.ts` (days run 06:00 to 06:00; replaces the copies in `contract.ts` and `scheduler.ts`).
- `Character`: `sleepsAt: string | null` (building id, `OPEN`, or the hollow tree's feature id), `wetSleep: boolean`, `nightsOut: number`, `outDay: number` (−1 at first), `mindedDay: number` (Task 10; −1 at first).
- `World.wokeOut: { characterId: string; nights: number; storm: boolean }[]`, drained by the scheduler.
- `beds.ts`: `OPEN = 'open'`, `OPEN_GROUND = 'the open ground'`, `bedsFor(world: World, c: Character): { name: string; at: Tile; id: string }[]` (nearest first), `bedAt(world: World, c: Character, placeId: string): boolean`, `inBed(world: World, c: Character): boolean` (still true of where they sleep right now).
- `store.renewMemory(characterId: string, key: string, text: string, kind: MemoryKind, minutes: number): void` (one row per character and key).

Rules: a resident's bed is theirs whether or not they are in it; a free bed is a floor with no resident and no guest asleep in it; a guest already asleep keeps the bed until waking even if it is then assigned, and the new resident is not turned away for it. The hollow tree holds one.

- [ ] **Step 1: Write the failing tests**

```ts
test('a home sleeps its residents, and free beds go to whoever comes first', () => {
  const w = createWorld(1); const snug = home(w, 'Snug', { recipe: { ...plain, floors: 2 } })
  const [wren, mo, fen] = ['Wren', 'Mo', 'Fen'].map((n) => addInhabitant(w, n, snug.at)); wren.homeId = snug.id
  const names = (c: Character) => bedsFor(w, c).map((b) => b.name)
  expect(names(mo)).toContain('Snug'); mo.asleep = true; mo.sleepsAt = snug.id
  expect(names(fen)).not.toContain('Snug'); expect(names(wren)).toContain('Snug')
})
test('the hollow tree holds one, and the open ground is always offered', () => {
  // Mo asleep in the hollow tree; Fen's sleep offer: ['the open ground'] only
})
test('a bed gone by the time they get there means the open, not a refusal', () => {
  const r = act(w, fen.id, { action: 'sleep', params: { target: 'the hollow tree' } })
  expect(r).toMatchObject({ success: true, message: 'There is no bed left at the hollow tree. You lie down in the open beside it and fall asleep.' })
  expect(fen.sleepsAt).toBe('open')
})
test('sleep with no target or an unknown one is refused with the choices', () => { /* message contains 'the open ground' */ })
test('rest comes slower in the open, slower still in hard rain, and everyone wakes', () => {
  // tiredness 0.6; minutes to wake: bed ≈ 275, open dry ≈ 413, open in rain 2 ≈ 550 (±5; hold the weather with weatherHeldUntil)
})
test('a thin rain is no worse than dry', () => { /* rain 1: same as dry, wetSleep false */ })
test('waking lifts mood in a bed, lowers it in the open, and more after hard rain or a storm', () => {
  // from mood 0: +0.1, -0.05, -0.15 (toBeCloseTo 2)
})
test('nights out are counted in a row, once a day, and a bed ends the run', () => {
  // two nights out → wokeOut nights 1 then 2; a nap out the same day adds nothing; a night in a bed → 0
})
test('the memory of sleeping out is renewed, not repeated', async () => {
  // scheduler step after wokeOut entries nights 1 and 2 (storm)
  expect(d.store.memories(mo.id).map((m) => m.text)).toEqual(['I have slept in the open two nights now, the last in a storm.'])
})
// Review Focus 1
test('a sleeper whose home goes in the night sleeps on as in the open', () => {
  for (const change of [pullDown, close, breakIt]) { /* change while asleep; advance 1440; awake, no throw, mood fell */ }
})
// Review Focus 2
test('a stage 3 world with a sleeper loads and the sleeper wakes as from a bed', () => { /* sleepsAt missing, asleep true: lift of 0.1, nightsOut 0 */ })
```

- [ ] **Step 2: Run** `npx vitest run tests/world tests/town`. Expected: FAIL.
- [ ] **Step 3: Implement.** Rest per hour: bed 0.12, open 0.08, open while `rain >= 2` 0.06. `sleep.target` is `open` (Task 1's flag): it lists `bedsFor` names then `the open ground`, and `perform` resolves over all sleep places plus the open ground; a closed or broken home answers `Snug is closed.` as before. A world without `sleepsAt` treats a sleeper as in a bed. Texts for one night: `I slept in the open.` / `I slept in the open, in a storm.` (hard rain: `in hard rain`). Number words up to twelve, digits beyond. Memory kind `moment`, key `slept-out`. A home with no bed for them is not said to be shut.
- [ ] **Step 4: Run `npm run typecheck && npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `feat: beds are real, and sleeping out is felt`

### Task 9: Drier weather (part 5)

**Files:** Modify `src/world/world.ts`; Test `tests/world/world.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
test('over time it is mostly dry, and the weather moves one step at a time', () => {
  const w = createWorld(1); const hours = [0, 0, 0, 0]; let before = w.rain
  for (let i = 0; i < 40_000; i++) { advance(w, 60); hours[w.rain]++; expect(Math.abs(w.rain - before)).toBeLessThanOrEqual(1); before = w.rain }
  const part = hours.map((h) => h / 40_000)
  ;[0.6, 0.25, 0.1, 0.05].forEach((want, i) => expect(Math.abs(part[i] - want)).toBeLessThan(0.04))
})
```

- [ ] **Step 2: Run** `npx vitest run tests/world/world.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with one `random(world)` draw per hour when the weather is not held: chance to worsen `[1/12, 0.08, 0.1, 0]`, to clear `[0, 0.2, 0.2, 0.2]` by current state. `RAIN_CHANGE` goes.
- [ ] **Step 4: Run `npm run typecheck && npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `feat: drier weather`

### Task 10: Pip and the town (part 5)

**Files:**
- Create: `src/world/town.ts`
- Modify: `src/world/seam.ts`, `src/world/world.ts`, `src/world/people.ts`, `src/mind/sheet.ts`, `src/mind/prompt.ts`, `web/panel.ts`
- Test: `tests/world/town.test.ts` (new), `tests/world/seam.test.ts`, `tests/world/world.test.ts`, `tests/mind/prompt.test.ts`

**Interfaces:**
- Consumes: `bedsFor`, `mindedDay`, `candidateSites`.
- Produces:
  - `townLines(world: World): string[]`; `Observation.town: string[]` (empty for inhabitants).
  - `homeless(world: World): Character[]` in `people.ts` (inhabitants only; Pip not counted).
  - `Offer` and `Observation.available[]` gain `say?: Record<string, string>`: text added to a setting's hint in the prompt.
  - Move `claim_home` (origin), param `home`.

- [ ] **Step 1: Write the failing tests**

```ts
test('Pip sees how the town stands', () => {
  // The First Sleep (1 floor, Old Wren), Mo and Fen without a home, Mo slept out last night, one site unfinished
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
test('with everyone housed the last line and the beds line are gone', () => { /* Pip without a home: 'No home: you' stays, no 'sits badly' */ })
test('the site list says what fits, and a site too small names those that would do', () => {
  expect(prompt).toContain('north of the pond (1 wide)')
  expect(r.message).toBe('There is only room for a footprint of 1 at north of the pond. These have room for 2: the middle of the plot, …')
})
test('Pip can claim a home with room from anywhere, and give it up for another', () => {
  expect(act(w, PIP_ID, { action: 'claim_home', params: { home: 'Snug' } })).toMatchObject({ success: true, moodDelta: 0 })
  expect(observe(w, PIP_ID).home).toBe('Your home is Snug.'); expect(homesWithRoom(w)).toEqual([])
  // claims Nook: Snug has room again; claim_home is not offered for the home Pip already has
})
test('housing someone lifts Pip by 0.2 and finishing a home by 0.4, anything else by 0.3', () => { /* … */ })
test('a morning with someone homeless weighs on Pip once a day', () => {
  // asleep at 06:00, wakes 07:00: mood change on waking -0.15, not +0.1; nothing more that day
  // wakes 04:00: +0.1, then -0.15 at 06:00
  // slept in the open in a storm: -0.15, not -0.30; only Pip homeless: usual lift
})
test("Pip's sheet makes the town its own", () => {
  expect(PIP_SHEET.core).toContain('Looking after the town falls to you: who sleeps where, what is broken, what is missing. Nobody else will do it if you do not. It is not your whole self, but it is yours.')
  expect(PIP_SHEET.core).not.toContain('Building the town is something you want')
})
test('the glossary says a home has a bed for each floor', () => { expect(manifest('origin').glossary.join()).toContain('one bed for each floor') })
```

- [ ] **Step 2: Run** `npx vitest run tests/world tests/mind`. Expected: FAIL.
- [ ] **Step 3: Implement.** A home with several floors: `Snug, 3 beds, 1 free, taken by Mo and Fen`; closed or broken homes are listed with that word. Number words as in Task 8. Waking with someone homeless and the day not yet minded: the change is `min(usual change, -0.15)`. `claim_home` takes 10 minutes, event `Pip will live at Snug`, leaves Pip a memory `I live at Snug now.` (`moment`). The panel's Home heading shows for Pip as for anyone.
- [ ] **Step 4: Run `npm run typecheck && npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `feat: Pip knows how the town stands, and cares`

### Task 11: The notice board in the world (part 6)

**Files:**
- Create: `src/facilities/board/index.ts`
- Modify: `src/facilities/contract.ts`, `src/facilities/index.ts`, `src/shared/types.ts`, `src/world/world.ts` (migrate), `src/world/seam.ts`, `src/store/store.ts`, `src/town/turn.ts`, `src/town/scheduler.ts`
- Test: `tests/facilities/board.test.ts` (new), `tests/facilities/contract.test.ts`, `tests/store/store.test.ts`

**Interfaces — Produces:**
- `type Notice = { id: string; boardId: string; by: string; byName: string; kind: 'note' | 'poster'; heading: string; text: string; mood: Mood | null; shapes: Shape[]; minute: number; answering: string | null }`; `World.notices: Notice[]`; `World.noticesSeen: Record<string, number>` (key `${boardId}:${characterId}`, the world minute last seen).
- `Facility` gains `near?(world, building, c): string[]`, `noticed?(world, building, c): void`, `tidy?(world, services): void`.
- `BOARD: Facility`, kind `board`, name `a notice board`, about `somewhere to put up notes and posters for everyone to see`, footprint 1, hours null.
- Store: `addNotice(n: Notice)`, `noticeDown(id: string, minute: number, why: 'taken down' | 'its time was up' | 'no room' | 'the board is gone')`, table `notices` (`downMinute`, `downWhy` null while up).
- Constants: 20 notices, 6 answers, 5 days (7,200 minutes), heading 60, text 300, title 40, line 120; minutes 10, 45, 5; `take_down` 5.

- [ ] **Step 1: Write the failing tests**

```ts
test('a note goes up, is a town event, and is seen from four tiles as new until looked at', async () => {
  const r = await actAny(w, erin.id, { action: 'pin_note', params: { heading: 'Supper', text: 'Stew at dusk.' } }, services)
  expect(r).toMatchObject({ success: true, minutes: 10 }); expect(w.events.at(-1)!.text).toBe('Erin pinned a note: Supper')
  expect(observe(w, mo.id).here).toEqual(['On Board: "Supper", a note by Erin (new)'])        // Mo four tiles off
  noticedBy(w, mo); expect(observe(w, mo.id).here).toEqual(['On Board: "Supper", a note by Erin'])
  expect(observe(w, far.id).here).toEqual([])                                                  // five tiles off
  expect(observe(w, mo.id).available.map((m) => m.name)).not.toContain('read_notice')          // reading takes standing there
})
test('an answer hangs under what it answers, and reading gives both and leaves a memory', async () => {
  expect(r.message).toBe('"Supper" by Erin: Stew at dusk. Answers: Mo: "I will bring bread."')
  expect(r.leaves).toEqual([{ characterId: fen.id, text: 'Erin put up a note called Supper: Stew at dusk.', kind: 'person' }])
})
test('a poster is painted as the art place paints, one a day', async () => {
  expect(w.notices[0].shapes).toEqual(paint('Fair', 'joyful', 'Weights and a sun'))
  expect(second.message).toContain('already made a poster today')
})
test('a repeated heading gets a number, whatever its case', async () => { expect(w.notices.map((n) => n.heading)).toEqual(['Supper', 'supper 2']) })
test('one may take down what is one\'s own, Pip anything, and answers go along', async () => { /* Mo is not offered Erin's; Pip is; store rows have downWhy 'taken down' */ })
test('the twenty-first takes the place of the oldest; answers do not count; a seventh answer is refused', async () => { /* downWhy 'no room' */ })
test('after five days a notice comes down with its answers', () => { /* tidy at minute + 7200 → still up; + 7201 → gone, 'its time was up' */ })
test('a board pulled down takes everything with it', () => { /* tidy → 'the board is gone' */ })
// Review Focus 5
test('reading or answering something that is gone is a plain private refusal', async () => {
  // queued read_notice after take_down; pin_note answering a missing heading; pin_note after the board was pulled down
  expect(r).toMatchObject({ success: false, moodDelta: 0 })
})
test('a facility kind can be placed by the owner and chosen by Pip', () => { /* placeFacility(w, 'board', site); start_building purpose 'board' offered */ })
test('a stage 3 world has no notices and takes them', () => { /* migrateWorld defaults */ })
```

- [ ] **Step 2: Run** `npx vitest run tests/facilities tests/store`. Expected: FAIL.
- [ ] **Step 3: Implement.** Choices offered are canonical headings (`read_notice`: notices that are not answers; `take_down`: headings the character may take down; `answering`: as `read_notice`, optional). An answer with no heading gets `Re: <heading>`, made unique. `near` runs for every board in use within `HEARING` of the building's tiles; `noticed` is called from `runTurn` after the reply, for the same boards. `tidy` runs each scheduler step for every facility. `paint`'s inputs are title, mood, line.
- [ ] **Step 4: Run `npm run typecheck && npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** — `feat: the notice board`

### Task 12: Boards on the watch page (part 6)

**Files:**
- Modify: `src/shared/types.ts` (`StateView`), `src/server/http.ts`, `web/panel.ts`, `web/draw.ts`, `web/main.ts`, `web/index.html`, `web/style.css`
- Test: `tests/server/http.test.ts`, `tests/web/pick.test.ts`, `tests/web/safety.test.ts`

**Interfaces — Produces:**
- `StateView.boards: { id: string; name: string; notices: { id: string; kind: 'note' | 'poster'; heading: string; byName: string; text: string; mood: Mood | null; shapes: Shape[]; clock: string; answers: { id: string; byName: string; text: string; clock: string }[] }[] }[]`, newest notice first, answers oldest first.
- `boardAt(state: StateView, p: Point, width: number, height: number): string | null` in `draw.ts`; a character drawn in front wins.

- [ ] **Step 1: Write the failing tests**

```ts
test('the state carries each board with its notices and their answers', () => { /* two notices, one with an answer: newest first, the answer nested and not listed itself */ })
test('clicking a board picks it, a character in front wins, and grass picks nothing', () => {
  expect(boardAt(state, boardCentre, 800, 600)).toBe('b9'); expect(boardAt(state, grass, 800, 600)).toBeNull()
})
```

Extend the safety test the way it covers the gallery: notice words reach the page only through `textContent`.

- [ ] **Step 2: Run** `npx vitest run tests/server tests/web`. Expected: FAIL.
- [ ] **Step 3: Implement.** A `Notice board` section on the Town tab before the gallery, hidden when there is no board; heading `Name · n up`; cards as in the spec's sketch; posters at 96 px with `drawPicture`, redrawn only when the set changes. Clicking a board on the map selects Town and scrolls to it. A board building is drawn with up to four small papers on its face, and bare when empty. Keyboard and screen-reader behaviour as the gallery has.
- [ ] **Step 4: Run `npm run typecheck && npm test && npm run build:web`.** Expected: PASS and a build.
- [ ] **Step 5: Commit** — `feat: the notice board on the watch page`

### Task 13: Settling the saved town (part 7)

**Files:**
- Create: `src/town/settle.ts`, `scripts/settle.ts` (the image already copies `scripts/`)
- Modify: `src/store/store.ts`, `src/town/scheduler.ts`, `src/main.ts`, `package.json` (`"settle": "node --env-file-if-exists=.env scripts/settle.ts"`)
- Test: `tests/town/settle.test.ts` (new)

**Interfaces — Produces:**
- `type Found = { id: string; characterId: string; what: 'belief' | 'memory' | 'on the mind' | 'note'; text: string }` with ids `b:<character>:<key>`, `m<id>`, `i<id>`, the note's own id.
- `findVoiceTalk(store: Store, world: World): Found[]`; `removeFound(store, world, found: Found[], keep: string[]): void`; `isRawSpeech(text: string): boolean` (`^.+ said( to me)?: "`); `condense(deps: { store; world; model; budget; config; now }, characterId: string): Promise<{ raw: number; kept: number } | { failed: string }>`.
- Store: `dropBelief(characterId, key)`, `backup(path: string): Promise<void>` (better-sqlite3's own), flag `heartbeat`, set each scheduler step and cleared by `startTown`'s `stop()`.

- [ ] **Step 1: Write the failing tests**

```ts
test('what would be removed: every going-wrong belief, and talk of a failing voice', () => {
  // beliefs 'saying something out loud:wrong', 'eating:wrong', 'eating at X:lifts'; memories and items below; a note
  const talk = ['Voice keeps failing; notes land better.', 'My voice slipped again in the rain', 'Voice gone three days.', 'My spoken words keep slipping, cut off mid-sentence', 'Pell\'s voice is failing, check on him.']
  const fine = ['The pond is cold.', 'Erin cooks at dawn', 'Promised Wren a walk']
  expect(findVoiceTalk(store, world).map((f) => f.text)).toEqual(expect.arrayContaining(talk)); for (const t of fine) expect(found).not.toContain(t)
  expect(beliefKeys).toEqual(['saying something out loud:wrong', 'eating:wrong'])
})
test('looking changes nothing, and what is kept stays', () => { /* row counts equal after findVoiceTalk; removeFound(…, ['m3']) leaves m3 */ })
test('raw speech becomes at most ten lasting memories, and the rest are untouched', async () => {
  // 14 raw lines + 2 own memories, model answers 12 → 10 kept, 2 own left, spend recorded against the character
  expect(prompt.system).toContain('Leave out any talk of a failing voice')
})
test('a failed or unreadable call leaves the memories as they are, and running again finishes', async () => { /* ModelError then good reply */ })
test('diaries and turns are the same before and after', async () => { /* compare JSON of both */ })
test('it will not run while the town is running', () => { /* heartbeat one minute ago → refuses; none, or older than ten minutes → runs */ })
```

- [ ] **Step 2: Run** `npx vitest run tests/town/settle.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The prompt is `whoYouAre(sheet)` plus: these are things you heard; write at most ten things worth keeping about the people and the place, in your own words; `Leave out any talk of a failing voice.`; answer `{"memories": [{"text": "…", "kind": "person|work|fact|moment"}]}`. Newest 150 raw lines at most. The tier's own model and effort. New memories are added before the raw ones are dropped, in one transaction. `scripts/settle.ts`: `--apply`, `--keep a,b,c`; without `--apply` prints the list grouped by character and a count of raw lines; with it, backs up to `<db>.<YYYY-MM-DD-HHmmss>.bak` beside the database first and stops if that fails; ends with what was done for each character and exit code 1 if any failed. Migration: it runs `migrateWorld` before working.
- [ ] **Step 4: Try it on the copy.** Copy `C:\Users\me\source\seedlings.db` into the scratchpad and point `SEEDLINGS_DB` there with `SEEDLINGS_FAKE_MODEL=1 SEEDLINGS_PASSWORD=x`. Run without `--apply`. Expected: about ten `:wrong` speech beliefs among the list, 1,211 raw lines in all, the file's checksum unchanged apart from added columns. Read the list for clear false hits and tune the words. Never open the original for writing.
- [ ] **Step 5: Run `npm run typecheck && npm test`.** Expected: PASS.
- [ ] **Step 6: Commit** — `feat: a script that settles the saved town`

### Task 14: The whole town, run end to end

**Files:**
- Modify: `src/model/scripted.ts`, `README.md`
- Test: `tests/model/wandering.test.ts`, `tests/main.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
test('the stand-in lives a week with inhabitants, beds and a board, and every move works', () => {
  // seven in-world days, Pip and two inhabitants, a board placed: every result successful; at least one notice, one answer, one claim_home, one line recorded
})
test('the stand-in answers a bedtime prompt with every key the reader knows', async () => { /* readReflection(text, true) not null; replaced and still are arrays */ })
```

- [ ] **Step 2: Run** `npx vitest run tests/model tests/main.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the stand-in's part: claims a home when offered, uses the open ground when no bed is offered, pins, answers, reads and takes down now and then, answers someone in the thread.
- [ ] **Step 4: Run the town** — `SEEDLINGS_PASSWORD=secret SEEDLINGS_FAKE_MODEL=1 SEEDLINGS_DAYS_PER_REAL_DAY=480 npm start` with a scratch `SEEDLINGS_DB`, after `npm run build:web`. Sign in through the Browser pane, watch two in-world days, place a board through Cause an event, and check: notices and answers on the Town tab, clicking the board on the map, Pip's Home, sleepers in the open, no console or server errors. Take a screenshot.
- [ ] **Step 5: Run it on a copy of the saved town,** fake model, for one in-world day: it loads without settling, everyone wakes, nothing is logged as an error.
- [ ] **Step 6: Bring the README up to stage 4:** what changed for the reader (talk, beds, weather, board, settle), and a `Moving to stage 4` section with the release steps from the spec in order: check `.env`, `npm run smoke`, merge, stop, `docker compose run --rm seedlings node scripts/settle.ts`, the same with `--apply`, start.
- [ ] **Step 7: Run `npm run typecheck && npm test && npm run build:web`.** Expected: all PASS.
- [ ] **Step 8: Commit** — `feat: the stand-in lives a stage 4 day; README`

## Release (the owner's, after review)

Not part of the build. The steps are in the README section from Task 14 and in the spec under Build order.
