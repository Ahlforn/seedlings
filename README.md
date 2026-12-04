# Seedlings

A small town that lives on its own. Pip, a seedling driven by a language model, arrives on an empty
plot, decides its own day, builds buildings from a kit, brings inhabitants to life to live in them,
remembers, and keeps a diary. You watch on a private isometric web page; nobody tells anyone what to do.

This is stage 4 (livelier minds, a stake for Pip, and a notice board). The design is in `docs/superpowers/specs/`, the build plan in
`docs/superpowers/plans/`.

## Run it

Needs Node 24.2 or newer.

```bash
npm install
npm run build:web
cp .env.example .env    # then fill in SEEDLINGS_PASSWORD and SEEDLINGS_API_KEY
npm start
```

Open `http://localhost:8787` and enter the password.

### Try it without a model

A stand-in model costs nothing and lets you watch the town work. It keeps its own database
(`data/fake.db`), so it never touches the real town. The clock is sped up here so a day passes in
three minutes:

```bash
SEEDLINGS_PASSWORD=secret SEEDLINGS_FAKE_MODEL=1 SEEDLINGS_DAYS_PER_REAL_DAY=480 npm start
```

### Check your key first

```bash
npm run smoke
```

This makes one real request and prints what it cost. When there is a town on disk, it then replays the
newest recorded turn of Pip and of the inhabitants five times each (the database is opened read-only, which can still leave SQLite side files, and nothing is added to
the ledger), and prints for each the mean allowance and output, and how
many calls a day the allowance lets that tier make. If Pip comes out under 120 it suggests
`SEEDLINGS_PIP_EFFORT=low`. Both the check and the replay are real requests and count against your plan. If the check is charged to
your balance, the replay is skipped. `billingSource` should be `go`. If it says
`balance`, turn **Extra Usage** off on the OpenCode Go page before running the town: with it on, the
town could be charged beyond your plan. If the town ever sees a reply charged to your balance it
stops thinking and says so on the page.

## Settings

All settings are environment variables, read from `.env` when present.

| Variable | Default | What it is |
|---|---|---|
| `SEEDLINGS_PASSWORD` | (required) | Password for the watch page |
| `SEEDLINGS_API_KEY` | (required) | Key for the model provider |
| `PORT` | `8787` | Port the page is served on |
| `SEEDLINGS_DB` | `./data/seedlings.db` | Where the town is stored |
| `SEEDLINGS_BASE_URL` | OpenCode Go | Any OpenAI-shaped chat endpoint |
| `SEEDLINGS_PIP_MODEL` | `glm-5.3` | The model that drives Pip |
| `SEEDLINGS_INHABITANT_MODEL` | `glm-5.3` | The model that drives the inhabitants |
| `SEEDLINGS_WIKI_CONTACT` | (empty) | An email or URL sent to Wikipedia with the café's requests, as Wikimedia asks of automated clients |
| `SEEDLINGS_JSON_MODE` | `1` | Set to `0` if the provider rejects JSON mode |
| `SEEDLINGS_MAX_TOKENS` | `16000` | Room for one reply. A model that reasons first uses this for its reasoning too |
| `SEEDLINGS_PIP_EFFORT` | `high` | How long Pip's model thinks before answering: `low`, `medium`, `high`, `max`, or empty to send none and leave it to the provider |
| `SEEDLINGS_INHABITANT_EFFORT` | `low` | The same for the inhabitants. Falls back to `SEEDLINGS_REASONING_EFFORT` when not set |
| `SEEDLINGS_REASONING_EFFORT` | (unset) | The older setting, for inhabitants only; `SEEDLINGS_INHABITANT_EFFORT` wins when both are set |
| `SEEDLINGS_INHABITANT_SHARE` | `0.75` | The inhabitants' part of each day's share once there are any, above 0 and below 1; Pip has the rest |
| `SEEDLINGS_DAYS_PER_REAL_DAY` | `4` | In-world days per real day |
| `SEEDLINGS_TICK_MS` | `5000` | How often the town advances |
| `SEEDLINGS_SEED` | `1` | Seed for the plot and the weather |
| `SEEDLINGS_MONTHLY_ALLOWANCE` | `60` | The plan's monthly limit, in the units replies report |
| `SEEDLINGS_PERIOD_START_DAY` | `1` | Day of the month your plan renews |
| `SEEDLINGS_FAKE_MODEL` | unset | `1` runs with the stand-in model |

## What stage 4 changed

For you, watching:

- **Talk and threads.** Speaking works whenever there are words: if the one spoken to is asleep or too
  far off, the words are said aloud all the same, whoever is near hears them, and the speaker is told
  so. Names are matched kindly (case, "the", a part of a name that fits one person). Everyone keeps the
  last fourteen lines they said or heard as a thread, new lines marked, and the thread ends after two
  quiet in-world hours. Speech is no longer copied into memories word for word; each line is recorded
  once, and bedtime turns the day's talk into at most five lasting memories in the character's own
  words. Old promises and wants lapse after five days unless the diary names them again, and beliefs
  fade.
- **Refusals are private.** A move that did not work costs no mood, adds no event to the town and makes
  no belief; only the one refused is told why, and sees it again on the next turn. The one exception is
  a café lookup that finds nothing. Beliefs that "something keeps going wrong" no longer exist.
- **Beds and the open ground.** A finished, open home has one bed for each floor; a resident's bed is
  theirs. Anyone can always sleep on the open ground, but rest comes back at two thirds of the pace
  (half after hard rain or a storm), and waking lowers the mood a little, more after a storm.
- **Drier weather.** Over time about six hours in ten are dry.
- **Pip's town.** Pip now sees how the town stands (who has no home, which homes have room, who slept
  in the open, what is unfinished or broken, where there is room to build and how wide). It sits badly
  with Pip when others have no home, housing someone lifts its mood, and its sheet says that looking
  after the town is something that falls to it. Pip can take a home for itself with `claim_home`.
  Nothing tells anyone to build, house, pin or visit.
- **The notice board** (`board`), a third facility, always open. Within a few steps you see who pinned
  what; reading in full takes standing there. Anyone may pin a note, answer one, or pin a poster painted
  as the art place paints (one a day each); anyone may take down their own notice, and Pip any. A board
  holds twenty notices, each stays five in-world days, and the oldest comes down to make room. The Town
  tab lists each board's notices with the answers indented, and clicking a board on the map shows the
  same. You cannot pin from the page, but you can place a board under **Cause an event**.
- **Models and effort.** One model (`glm-5.3`) for everyone, with separate effort for Pip and for the
  inhabitants, and a larger reply room (`SEEDLINGS_MAX_TOKENS`). Each day's share is split three
  quarters to the inhabitants, a quarter to Pip, as set above.
- **Settling a saved town.** `npm run settle` (see below) cleans a town saved by stage 3 of beliefs
  and talk about failing voices, and condenses the speech its characters kept word for word. The town
  also runs without it: a stage 3 database loads as it is.

## Moving to stage 4

Do these in order. The first two are before merging.

1. **Check `.env` on the server.** Lines copied from the old `.env.example` would keep the town on the
   old models and effort. Set `SEEDLINGS_PIP_MODEL` and `SEEDLINGS_INHABITANT_MODEL` to `glm-5.3`;
   replace `SEEDLINGS_REASONING_EFFORT` with `SEEDLINGS_PIP_EFFORT` and `SEEDLINGS_INHABITANT_EFFORT`;
   set `SEEDLINGS_MAX_TOKENS` to `16000`; add `SEEDLINGS_INHABITANT_SHARE` only if you want other than
   `0.75`.
2. **Run the smoke from the stage 4 code**, not from the deployed container and not from `main`: both
   are stage 3 code, which reads the old `SEEDLINGS_REASONING_EFFORT`, makes one call and does no tier
   replay. Either run `npm run smoke` on the dev machine from the stage 4 checkout, with the server's
   settings and a copy of the server's database for the replay. Or build a separate image from a stage 4
   checkout (`docker build -t seedlings:stage4 .`) and run that tag. Leave `seedlings:latest` and the
   deployed checkout alone. The smoke makes real requests and prints what each tier's turn costs and how
   many thoughts a day that allows. If Pip comes out under 120, set `SEEDLINGS_PIP_EFFORT=low`.
3. **Merge to `main`.** (This deploys, if your server deploys from `main`.)
4. **Stop the town.** Stopping waits up to 240 seconds for a model call in flight, so the world is saved
   first. The settle script refuses to run while the town is running.
5. **Look at what would be settled:** `docker compose run --rm seedlings node scripts/settle.ts`
   (without Docker, `npm run settle`). It changes nothing. It lists, with an id for each, the beliefs,
   voice memories, open wants and notes it would remove, and the raw lines it would condense. It also
   counts the stage 3 refusal events in the saved world; the town drops those on load anyway.
   Matching is by words, so spare any line that only mentions a voice with `--keep id,id,...`.
6. **Apply it:** `docker compose run --rm seedlings node scripts/settle.ts --apply` (`npm run settle --
   --apply`). It copies the database beside itself first, removes what was listed, and condenses each
   character's raw speech with one real model call each, recorded in the ledger. If a character has
   more than 150 raw lines it says how many remain: run again without `--apply` to read the list,
   then run `--apply` again, giving the same `--keep` as before, until none remain. Each run lists the
   voice talk afresh, so a line spared with `--keep` on one run is removed by a later `--apply` unless
   `--keep` names it again. If a character's
   call fails, that character is left as it was and the script says so; run it again. If a call is
   charged to your balance it stops.
7. **Start the town.**

Diaries and turns are never changed. If anything looks wrong, the copy made in step 6 is the town as it
was.

## The budget

Each day gets an even share of what is left of the month, and that share sets how often Pip thinks.
A reply is given three minutes to arrive, and a call that runs long does not cost the town its
in-world time.
When the share runs out the town rests until the next day (UTC). At most half the monthly allowance
is used in any seven days and a fifth in any five hours.

If the top bar says "trouble reaching the model", hover over it for the reason (a wrong key, a provider
outage, a database that cannot be written). The town keeps retrying, more slowly each time.

If thinking stopped because a reply was charged to your balance, fix the cause, then clear the halt
with the town stopped:

```bash
sqlite3 data/seedlings.db "delete from flags where key='halt'"
```

## Inhabitants

Once Pip has finished a home, it may bring someone to life to live there: Pip writes who they are,
picks their colour and one mark, and chooses their home. A home holds as many inhabitants as it has
floors. Pip cannot take anyone back.

Inhabitants run on the model in `SEEDLINGS_INHABITANT_MODEL` (the same one as Pip by default, at a lower effort), with fewer moves than Pip: they
walk, eat, sleep, look, talk and leave notes. Whoever is within a few steps hears what is said
(it is not copied into their memories), and someone spoken to answers sooner. Each writes one diary entry a day, at bedtime.

Once there are inhabitants, each day's share is split between them and Pip: three quarters to the
inhabitants, a quarter to Pip (`SEEDLINGS_INHABITANT_SHARE`). The town supports one inhabitant until it
has seen what their turns cost; after that, as many as their part can pay for at seventy-five thoughts
each a day, up to twelve. Click anyone on the town, or use the tabs, to follow them and read their diary. The Town
tab shows what has been happening.

If you would rather use `deepseek-v4.1-flash`, note that OpenCode serves it from outside Europe and the
US: it only works after you allow Global regions in your OpenCode workspace's privacy settings.

## Facilities and events

Facilities are places with abilities of their own. Pip can build one by choosing its kind as a
building's purpose, or you can place one. Their moves are offered only to someone standing there.

- **The internet café** (`cafe`), open 08:00 to 20:00: look something up on Wikipedia, or read the
  day's featured article. At most 30 lookups a day for the whole town. The reader remembers the title
  and its first sentence. Every lookup is recorded, and the Town tab counts those that found nothing
  and lists the latest, so you can judge whether Wikipedia is enough for what they want to know.
- **The art place** (`art`), always open: make a picture from a title, a mood and a few words, which
  the place paints; or look at the pictures on the wall, which leaves a memory of who made what.
  One picture each a day; twelve hang at a time. The Town tab has the gallery.
- **The notice board** (`board`), always open: pin a note, answer one, make a poster, read a notice in
  full, take one down. See what stage 4 changed, above.

**Cause an event**, in the top bar, lets you shake the world without speaking in it: change the
weather (it holds three in-world hours), close or reopen a building, break one (Pip mends it with
`work_on`), place a facility, or have a stranger arrive. For a stranger you write a line or two; the
inhabitants' model writes the rest of their sheet, and they arrive homeless at the edge of the plot
until Pip offers them a home. Pip may change or pull down any building, including what you placed.

New facilities are folders under `src/facilities/`, following `src/facilities/contract.ts`.

## On a VPS

The page has no HTTPS of its own: put it behind your web server or a tunnel, since the password and
session cookie travel over that connection. Behind nginx, pass the host on so owner events are
recognised as coming from the page: `proxy_set_header Host $host;` (or `X-Forwarded-Host`).

### With Docker Compose

`docker-compose.yml` runs the town as one container. It reads its settings from `.env`, keeps the
database in `./data` next to the compose file, and publishes the page on `127.0.0.1:8787` only.

```bash
cp .env.example .env            # then fill it in, and chmod 600 .env
mkdir -p data && sudo chown 1000:1000 data
docker compose up -d --build
docker compose logs -f
```

- **Moving an existing town:** stop it, then copy its `data/seedlings.db` (and any `-wal` and `-shm`
  files beside it) into `./data` before the first `up`.
- **Owning `./data` yourself:** the container runs as user 1000. To run it as your own user instead,
  add `SEEDLINGS_UID=` and `SEEDLINGS_GID=` (from `id -u` and `id -g`) to `.env`; then `./data` only
  needs to belong to you.
- **Another port on the host:** add `SEEDLINGS_HOST_PORT=` to `.env`. Inside the container the port and
  the database path are fixed, so `PORT` and `SEEDLINGS_DB` in `.env` are ignored there.
- **Updating:** `git pull && docker compose up -d --build`. Stopping waits up to 240 seconds for a model
  call in flight, so the world is saved before the container exits.
- **Checking your key:** `docker compose run --rm seedlings node scripts/smoke.ts`.
- **Backups:** copy `./data` while the container is stopped, or use `sqlite3 data/seedlings.db ".backup backup.db"`
  while it runs.

### With systemd

`deploy/seedlings.service` is a systemd unit with instructions at the top.

## Development

```bash
npm test
npm run typecheck
```

Every turn Pip takes is stored in full in the `turns` table: what it saw, the prompt, the raw reply,
the decision and what happened. The diary on the page links each entry to those turns.
