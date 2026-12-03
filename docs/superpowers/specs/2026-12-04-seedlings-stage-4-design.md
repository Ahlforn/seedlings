# Seedlings stage 4: livelier minds, a stake for Pip, and a notice board

Date: 2026-12-04. Status: approved by the owner.

This adds to `2026-11-17-seedlings-design.md` and `2026-11-18-seedlings-stage-3-design.md`, which stay the authority for everything they cover, except where this document says it changes them.

Lines marked **(call)** are choices made while writing this up, not things the owner decided. They are open to correction.

## Intent

The town has lived 43 in-world days. The owner has watched it and wants four things put right:

1. Characters keep talking about losing their voice. An earlier fix (5857da0) did not end it.
2. Their language and dealings with each other are too simple.
3. Pip has stopped building while nine people share one home and a hollow tree, and a town planner brought in as a stranger changed nothing.
4. The town should have a board for notes and posters.

The measure of success is unchanged: something unscripted that reads as personality, or a population behaving like one.

## What the saved town showed

From the owner's copy of the database: 22 November to 3 December, 16,733 turns. It starts after 5857da0.

**Voices**
- 692 `speak` moves were refused. 651 named someone asleep or out of earshot when the words were due, 37 named someone in reach in a form that did not match ("Wren" for Old Wren, "Maren Vasq."), 2 named nobody in town, and 2 had no words. The earlier fix held; this is a different fault.
- 532 of the 692 were the second or third move of a decision, carried out after a walk.
- A refusal lowers mood, tells the whole town "X tried saying something out loud and it did not work", and adds evidence to the belief "Saying something out loud keeps going wrong." Beliefs never lose evidence. All ten characters hold this one (31 to 150 pieces of evidence); it stood in 16,620 of 16,733 prompts.
- The reason for a refusal is never shown in the next turn, so characters explain it themselves: a failing voice. They then say so to each other, and it is remembered.
- 1,980 of 13,395 successful speeches (15%) and 136 of 1,009 notes (13%) were cut at 200 characters, often mid-word.

**Language**
- Pip runs on `glm-5.3` and inhabitants on `glm-5.3-flash`. The town spends about 0.95 of a possible 1.94 allowance a day.
- The prompt asks for a thought of at most fifteen words and a reason in "a few plain words". Replies average about 600 characters, JSON included.
- A prompt does not hold the character's own last words or moves, except by chance: EARLIER is the last eight events of the whole town, and held one of the character's own in 8,947 of 16,723 turns.
- Every line heard becomes a memory in every hearer. Memories recalled are strengthened at night and so are recalled again: Pip's strongest two, old lines from Old Wren, have reached strength 42. 36% of all speech mentions "first light" or dawn.
- EARLIER quotes speech from anywhere on the plot, whatever the distance.

**Building**
- Pip built seven buildings, five of them started on the first two days. One is a home, with one floor, so it holds one resident (Old Wren). The eighth, the Internet café, was placed by the owner.
- Pip is never told who has no home, or that a home holds one resident per floor. `offer_home` was on offer in 7 of Pip's 1,907 turns and `create_inhabitant` in 13, all on days 2 and 3.
- Anyone can sleep in any home, so having no home has no cost.
- On day 7 Pip tried four times to start an inn north of the pond. Only a footprint of 1 fits there. The list of sites does not say so, and the refusals' reasons were not shown later. "Starting a building keeps going wrong" has been in Pip's prompt since. Pip's next building came twelve days later.
- Mira Solis, the planner, has an inhabitant's moves: talk and notes. 187 of Mira's 295 speeches are about roads or paths, which no move makes. Four mention building.

## What the owner decided

- **Pip's motivation:** option B of three, *facts plus a stake*. The world tells Pip how the town stands; looking after it becomes part of who Pip is; beds are limited and homelessness is felt. Pip still chooses what to do. Not chosen: facts only (A), and letting Mira plan and others build (C).
- **Voices and Pip** as played back in conversation and set out below.
- **Models:** option B, *fewer but better thoughts*, on the same plan. Everyone runs on `glm-5.3`; Pip thinks harder. Not chosen: keeping Flash at the current pace (A), Go Plus (C). No comparison script.
- **The board:** the design proposed in conversation, approved as it stood.
- **Pip may have a home:** Pip can claim a bed, and counts as having no home until then.
- **Drier weather:** about 60% dry, 25% a thin rain, 10% raining hard, 5% a storm. Only hard rain and storms make sleeping out worse.
- **How it is built:** approach 3 together with approach 2, see below.

## Goals

- A character is never told, and never has cause to believe, that its voice fails.
- A character knows what it just did, how that turned out and why.
- Conversations have a thread that those in them can follow.
- What lasts in memory is what the day meant, not a transcript of it.
- Pip knows how the town stands and has reasons of its own to care.
- A notice board the town can use as it likes.
- The live town carries on with its people, buildings, diaries and history.

## Non-goals

- Inhabitants who build, plan or make roads.
- Money, goods or trade, whatever the characters say about Odri's cart.
- A new provider, another plan, or a script that compares models.
- Any change to how much the owner can say in the world.
- A fresh town.

## Anti-goals

- **Scripted behaviour.** Still no rule that makes Pip build or house anyone. This stage relaxes the earlier rule "not to fix by nudging" in one way only: what Pip is told of the town, Pip's sheet, beds, sleeping out, and Pip's mood. Nothing else in the world pushes.
- **Overspending,** as before. The town stays inside the same plan and monthly allowance.
- **A town that cannot explain itself.** Everything added to a prompt is in the recorded turn.
- **Losing history** in the cleanup.

## Constraints

As in the earlier designs. In addition:

- One push to `main` deploys (Woodpecker runs type check, tests and web build, then the deploy script). The cleanup runs on the VPS against the live database, with the town stopped.
- On OpenCode Go a call costs list price × 60 / the model's monthly limit. The town's own bills confirm this: `glm-5.3` (limit $200) comes to about 0.36 in and 1.40 out per million tokens, `glm-5.3-flash` (limit $60) to 0.15 and 0.50. Models with a $15 limit cost four times list price.
- `glm-5.3` takes reasoning effort low, high or max.

## Approaches considered

1. **Four steps on the existing structure, each deployed alone.** The change in behaviour can be traced to its step. Four deployments; language improves last. Recommended in conversation.
2. **The same work as one release.** One deployment, everything sooner, but a change in behaviour cannot be traced to one part.
3. **Rebuild the minds first,** with conversation threads and a nightly condensing of the day into a few lasting memories. Best for language; the most work.

Starting a fresh town was left out: it would lose 43 days of history and everyone the owner brought in.

**The owner chose 3 and 2 together:** the minds are rebuilt, and that ships with everything else as a single release. To soften what approach 2 gives up, the work is still built and tested in separate commits, and each part is described here so its effects can be told apart in the record. **(call)**

## Design

### 1. Speech

- **Speaking succeeds whenever there are words.** When the one named is asleep or out of earshot, the words are said aloud all the same, whoever is near hears them, and the speaker is told so: `You say: "…" Old Wren is too far off to hear you.` or `… is asleep.` With nobody near: `Nobody is near enough to hear.` No mood change; no belief.
- `to` is a hint rather than a checked choice: the prompt still lists who is in earshot, and the world resolves what was given. A name nobody has is treated as `anyone`, and the speaker is told there is nobody called that.
- **Names are matched kindly** in every move that takes one: case, a leading article and trailing punctuation are ignored, and a part of a name that fits exactly one character (or one thing) finds it. An exact match always wins. When a part fits several it is not guessed: speech goes to anyone; other moves are refused with the names.
- **Length:** speech, notes 400 characters, said in the move's hint. Longer text is cut at the last sentence end that fits, or else at the last word. `consider` and `because` up to 300 characters, memories 300. **(call: 300)**
- Being spoken to hurries only someone who heard it.

### 2. What failure leaves behind

- **A refused move is never an event in the world.** Whatever the reason (misworded, not on offer, a site too small, a building closed or broken, still busy, the café unreachable), it costs no mood, adds no town event and makes no belief. Only the one refused is told, plainly, with what would work, and sees it again under WHAT YOU JUST DID. **(call)** This replaces the mood dip for refusals.
- **One exception, from stage 3:** looking something up at the café and finding nothing is something that happened. It keeps its small mood dip and its event ("X looked for moths and found nothing"), and makes no belief.
- **"Keeps going wrong" beliefs no longer exist. (call)** Nothing makes them, and saved ones are not shown. This goes further than having successes wear them down, as first proposed, since a refusal no longer says anything about the world.
- **Other beliefs fade.** Evidence is capped at 20, and at the end of a character's day every belief not touched that day loses one; at zero it is gone. **(call)**

### 3. The rebuilt mind

Pip and inhabitants still run the same loop. The prompt's user message becomes:

| Section | Change |
|---|---|
| THE TIME, THE PLACE, HERE, YOUR HOME, NOTES HERE, YOUR BODY | as before |
| THE TOWN | new, Pip only; see part 5 |
| WHO IS AROUND | as before, plus whether each is near enough to hear |
| WHAT YOU JUST DID | new: the last four moves with how each turned out, in words, reasons included |
| THE CONVERSATION | new, replaces YOU HEARD: the thread, see below |
| EARLIER | the last eight events that are not speech, and are not the character's own |
| YOU REMEMBER, YOU HAVE LEARNED, ON YOUR MIND | as before, with the new recall |

**Conversation threads.** Each character keeps the last 14 lines it said or heard, with who spoke, to whom and when, its own lines included ("You said to Erin: …"). Lines new since its last turn are marked. After two in-world hours with nothing said in earshot the thread ends and the next line starts a fresh one. **(call: 14, two hours)** Threads live in the world and survive a restart.

**Speech is no longer copied into memories.** Every spoken line is recorded once in a new table with speaker, hearers, place and time, for the nightly condensing and the trace.

**The bedtime call does more.** It is the call that already writes the diary entry. It is given:
- the day's turns, as now (up to 12) plus a plain count of what else the character did;
- up to 60 lines the character said or heard that day: those said to or by it first, then the newest, in order; **(call)**
- what is on its mind, with ids;
- its existing lasting memories that touch the people and places of the day, with ids, at most 20. **(call)**

It answers with the diary entry, up to five lasting memories, ids of memories that the day has replaced, up to three new things on its mind, and ids of things settled or still on it. Replaced memories are dropped. The prompt asks for what the day meant and what is known about people, not for promises repeated. Pip's shorter entries during the day stay as they are, without condensing.

**Recall.** Scored as now by words shared with the scene and by strength, with these changes **(call)**:
- A memory that came to mind in the last six in-world hours has its score cut to a quarter. It is not excluded, so a character with few memories still has some. A memory that names someone in the current conversation is not cut.
- Words are matched against the conversation, the people near, the place and what is here, not against the whole town's events.
- A memory gains strength at night only if it came to mind that day by sharing at least two words with the scene. Strength stops at 5, and one is lost for every five in-world days without such a match.
- Beyond the cap (60 for inhabitants, 200 for Pip, as now) the weakest go first, then those longest without coming to mind. Nothing younger than three in-world days goes.
- Pip recalls 6, inhabitants 4. As now, two places go to the newest.

**Things on the mind.** The diary answers, Pip's daytime ones included, may name ids that are settled and ids that still matter. An item not named or restated for five in-world days lapses. A new item that says nearly the same as an open one renews that one in place of being added. Nearly the same is judged by shared words, without a model call. For items open when this ships, the five days run from then. **(call)**

**One fact added to the manifest (call):** "Only the things listed change the world. Saying or planning a thing does not do it." Forty days of ridge stakes, locks and roofs that no move can make suggest they do not know this.

**Room to think and speak.** `consider` is asked for in one to three sentences and `because` in one. The prompt no longer sets fifteen words. Nothing asks for more speech, only for speech that answers what was said.

### 4. Models and budget

- Settings: `SEEDLINGS_PIP_MODEL` and `SEEDLINGS_INHABITANT_MODEL` default to `glm-5.3`. `SEEDLINGS_REASONING_EFFORT` splits into `SEEDLINGS_PIP_EFFORT` (default `high`) and `SEEDLINGS_INHABITANT_EFFORT` (default `low`); the old setting, when present, is used for inhabitants only. `max` becomes an allowed value. Strangers' sheets use the inhabitants' model and effort.
- The inhabitants' part of the day's share becomes 0.75, as a setting `SEEDLINGS_INHABITANT_SHARE`. **(call: a setting)** The rule that Pip has the whole share while alone stays.
- The population rule counts on 75 thoughts per inhabitant per real day instead of 200 **(call)**, so that nine inhabitants, and a newcomer or two, are still supported at the new price. The maximum of 12 stays.
- Expected pace, from today's calls plus longer prompts: Pip about 200 calls a day, inhabitants 80 to 100 each (about 180 now). The budget keeper paces from what calls really cost, so this is an estimate and not a rule.
- `SEEDLINGS_MAX_TOKENS` defaults to 16000, since reasoning counts against it and a reply cut off is paid for and lost.
- `npm run smoke` gains a full-sized turn at each tier's effort, replayed from the newest recorded turn when there is one, five calls a tier, and prints the cost of each and the calls a day it allows. If Pip would get fewer than 120 a day, set `SEEDLINGS_PIP_EFFORT=low`. **(call)** High effort has not been measured here.
- Request timeout 180 seconds (60 now), and Compose's stop grace period longer than that. The in-world clock must keep its pace while a call is slow: the cap that keeps the town from living through a suspended process must not swallow the time a call took.
- The README and `.env.example` follow.

### 5. Pip and the town

**What Pip sees.** A THE TOWN section in every turn, Pip only:

```
THE TOWN:
- No home: you, Pell Whistle, Sylwen, Marta Vell, Odri Vane, Erin, Maren Vasq, Marlow, Mira Solis
- Homes: The First Sleep, 1 bed, taken by Old Wren
- Slept in the open last night: Odri Vane, Marlow
- Unfinished: none. Broken: none.
- Room to build: north of The First Sleep (up to 3 wide), north of the pond (1 wide), …
It sits badly with you that eight others have no home.
```

The last line is there only while someone other than Pip has no home. `start_building`'s site choices show the width that fits; a site that is too small is refused with the sites that would do. The glossary says a home has one bed for each floor. `offer_home` and `create_inhabitant` say why they are not on offer when the reason is beds.

**Beds.**
- A finished, open, unbroken home has one bed per floor. A resident's bed is theirs. Beds without a resident go to whoever comes first. The hollow tree holds one sleeper.
- **Pip can claim a home** with a new move, `claim_home` (origin tier): a home with room, from anywhere on the plot. It becomes Pip's home as it would anyone's; claiming another gives up the first. Pip counts among a home's residents, and YOUR HOME is shown to Pip too. No mood change. **(call)**
- `sleep` offers the places with a bed this character may use, and always "the open ground", so nobody is ever stuck. A place whose bed is gone by the time they arrive: they sleep in the open beside it and are told why. A move that worked, not a refusal.
- The world records where each sleeper is.
- **Sleeping in the open:** rest returns at two thirds of the pace, half while it rains hard or storms. Waking lowers mood by 0.05 instead of raising it, by 0.15 if it rained hard or stormed at any time in that sleep, and leaves one memory per character, renewed in place each time ("I have slept in the open three nights now, the last in a storm."), so it cannot crowd out the rest. **(call: the numbers)** They still always wake rested, only later.
- A resident whose home is closed or broken sleeps like anyone without a bed, as decided in stage 3.
- A guest who is asleep in a free bed when it is given to a resident sleeps on until waking. **(call)**

**Pip's mood.** When Pip first wakes in an in-world day (or at 06:00, if awake then), and any inhabitant has no home (Pip's own lack of one does not count), its mood falls by 0.15 in place of the lift waking gives. Housing someone lifts it by 0.2 (0.1 now), and finishing a home by 0.4 (0.3 for anything else, as now). **(call: the numbers)**

**Pip's sheet.** "Building the town is something you want, not your whole self." becomes:

> Looking after the town falls to you: who sleeps where, what is broken, what is missing. Nobody else will do it if you do not. It is not your whole self, but it is yours.

Traits, values and fears stay. "That everyone has somewhere to be" is already among the values.

**Weather.** The hourly drift is weighted so that over time it is dry about 60% of hours, a thin rain 25%, raining hard 10% and a storm 5%, still moving one step at a time. It was dry 26% of hours in the saved town. Weather the owner sets holds as before.

### 6. The notice board

A third facility, kind `board`, "a notice board": somewhere to put up notes and posters for everyone to see. Footprint 1, always open. Pip builds one by purpose, or the owner places one. Nothing suggests using it.

| Move (inhabitant tier) | Settings | What happens |
|---|---|---|
| `pin_note` | `heading` (60), `text` (300), `answering` (a heading here, optional) | Goes up with the writer's name. An answer hangs under what it answers. 10 minutes. |
| `pin_poster` | `title` (40), `mood`, `line` (120, optional) | Painted by the same painter as the art place. One per character per in-world day. 45 minutes. |
| `read_notice` | `notice` (a heading or title here) | The reader gets it in full, with its answers, and a memory of who wrote it and the gist. 5 minutes. |
| `take_down` | `notice` | One's own; Pip any. Its answers come down with it. |

- **Sight:** within earshot (four tiles) of a board, a character sees the headings and who pinned them, with those new since it last stood at or passed the board marked. Reading in full takes standing there. The facility contract gains an optional "seen from nearby" beside today's "seen here".
- **Headings are unique on a board;** a repeat gets a number, as building names do.
- **Space and time:** 20 notices to a board, answers not counted, and six answers to a notice. Each stays five in-world days and then comes down, with its answers. When the board is full the oldest comes down to make room. **(call)** The town leaves about 23 loose notes a day, so a board that refused would be shut most of the time. When a board is pulled down everything on it goes.
- Pinning and taking down are town events ("Erin pinned a poster: Supper at the Hearth"). Reading is not. **(call)**
- **Loose notes stay,** with the new 400 characters.
- **Owner:** cannot pin. Everything ever pinned is kept in its own table with when and why it came down.
- **Watch page:** the Town tab shows each board's notices, answers indented, posters drawn small. Clicking a board on the map shows the same. Boards get a small drawing of their own showing that something hangs there.

### 7. Settling the saved town

A script, `npm run settle`, run once on the VPS with the town stopped and the new version in place.

- **Without `--apply`** it changes nothing. It prints what it would remove for each character: beliefs about speaking, eating, starting a building, building and other "keeps going wrong" beliefs; voice memories; open wants, worries, questions and promises about voices; loose notes on the ground that speak of a failing voice. The owner reads the list. Matching is by words and will catch some that only mention a voice ("I want his voice, not his shrug"), so each line has an id and `--keep <ids>` spares it.
- **With `--apply`** it copies the database first (SQLite's own backup, with the date in the name), removes what was listed, and then condenses: each character's remaining memories that are raw speech (`X said: "…"`; 1,211 of the 1,613 saved) go to one model call, which turns them into at most ten lasting memories in the character's words, told to leave out talk of failing voices. The raw ones are then dropped. About ten calls, recorded in the ledger. If a call fails, that character's memories are left as they are and the script says so and can be run again.
- **Diaries and turns are never touched.** Characters do not read their diaries.
- It refuses to run while the town is running. It can be run from the container: `docker compose run --rm seedlings node scripts/settle.ts`.
- The town starts and works on the saved world even if the script has never been run. Fields this stage adds get defaults on load.

### Record

- New tables: spoken lines, notices. Turns, diary and the rest keep their shape; a turn's observation gains the new sections.
- Trace on the watch page shows a turn's prompt as before, so threads and town facts are visible there.

## Build order (call)

One branch, one release, in this order of commits: speech and failure (1, 2); the rebuilt mind (3); models and budget (4); Pip and beds (5); the board (6); settling (7). The stand-in model learns each part, so a fake run shows all of it. The fake run and the full test suite pass before the release.

**Release:** before merging, the owner checks the `.env` on the VPS. Lines copied from the old `.env.example` would hold the town to the old models and effort, so the model lines are set to `glm-5.3`, `SEEDLINGS_REASONING_EFFORT` is replaced by the two new settings, and `SEEDLINGS_MAX_TOKENS` is raised. `npm run smoke` is run with the new settings. Merge to `main` deploys. Then the owner stops the town, runs `settle` without and with `--apply`, and starts it again.

## How to tell whether it worked

After a few real days, from the database: refused speech is close to none; no new voice memories appear; "first light" falls well below 36% of speech; Pip starts homes or plainly decides not to, with reasons in the trace; spending lies between 1.5 and 1.94 a day.

## Left to the builder

- Wording of prompts and messages, within the facts above.
- How near-sameness of mind items and the words of voice talk are judged.
- Layout of notices on the page, and the board's drawing.
- How the stand-in model uses beds, threads, boards and the new bedtime answer.

## Known risks

- **Everything changes at once,** so an odd turn in the town is harder to place. Mitigation: the measures above and the full record.
- **Voice talk could come back** through what others still remember or have said. Mitigation: the settling covers every character at once, and nothing feeds it any more.
- **Pip may still not build.** The stake is a reason, not an order. Option C remains open.
- **Homelessness may make the town gloomy** at first, with eight of nine sleeping out. That is the point, but the numbers are easy to change.
- **Costs are estimated.** If replies run longer than expected, everyone thinks less often; nothing is overspent. Pip at high effort is the least certain, hence the measured run before release.
- **The database grows about 30 MB a real day,** mostly prompts. Not addressed here.
