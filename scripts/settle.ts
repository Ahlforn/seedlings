/**
 * Settles a town saved by stage 3, once, with the town stopped: removes beliefs that something keeps going wrong
 * and talk of a failing voice, then condenses the speech each character kept word for word.
 * Run with: npm run settle (lists what it would do and changes nothing), then npm run settle -- --apply.
 * Add --keep id,id,... to spare lines of the list. In the container: docker compose run --rm seedlings node scripts/settle.ts
 * Diaries and turns are never touched. With --apply the database is copied beside itself first.
 */

import { existsSync } from 'node:fs'
import { DEFAULT_PACING, createBudgetKeeper } from '../src/budget/keeper.ts'
import { loadConfig } from '../src/config.ts'
import { openAiClient } from '../src/model/client.ts'
import { wanderingClient } from '../src/model/scripted.ts'
import { openStore } from '../src/store/store.ts'
import type { Store } from '../src/store/store.ts'
import { condense, findVoiceTalk, isRawSpeech, removeFound, stillRunning } from '../src/town/settle.ts'
import type { Found } from '../src/town/settle.ts'
import type { World } from '../src/shared/types.ts'
import { STAGE3_REFUSAL, migrateWorld } from '../src/world/world.ts'

/** --keep a,b or --keep=a,b, given once or more. */
function keptIds(args: string[]): string[] {
  const keep: string[] = []
  args.forEach((arg, i) => {
    if (arg === '--keep') keep.push(...(args[i + 1] ?? '').split(','))
    else if (arg.startsWith('--keep=')) keep.push(...arg.slice('--keep='.length).split(','))
  })
  return keep.map((id) => id.trim()).filter(Boolean)
}

/** The backup's name: the database's own, then the time in UTC, as <db>.YYYY-MM-DD-HHmmss.bak. */
function backupPath(dbPath: string, at: Date): string {
  const stamp = at.toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '')
  return `${dbPath}.${stamp}.bak`
}

const nameOf = (world: World, id: string) => world.characters.find((c) => c.id === id)?.name ?? id
const rawCount = (store: Store, id: string) => store.memories(id).filter((memory) => isRawSpeech(memory.text)).length
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

type Say = (text: string) => void

function printList(store: Store, world: World, found: Found[], keep: string[], say: Say): void {
  const whose = [...new Set([...world.characters.map((c) => c.id), ...found.map((f) => f.characterId)])]
  for (const id of whose) {
    const theirs = found.filter((f) => f.characterId === id)
    const raw = world.characters.some((c) => c.id === id) ? rawCount(store, id) : 0
    if (theirs.length === 0 && raw === 0) continue
    say(`\n${nameOf(world, id)} (${id})`)
    for (const f of theirs) say(`  ${keep.includes(f.id) ? 'KEEP ' : ''}[${f.id}] ${f.what}: ${f.text}`)
    say(`  raw lines to condense: ${raw}`)
  }
  const count = (what: Found['what']) => found.filter((f) => f.what === what && !keep.includes(f.id)).length
  const raw = world.characters.reduce((sum, c) => sum + rawCount(store, c.id), 0)
  say(`\nTo remove: ${plural(count('belief'), 'belief')}, ${plural(count('memory'), 'memory', 'memories')}, ${plural(count('on the mind'), 'thing')} on the mind, ${plural(count('note'), 'note')}. Kept: ${found.filter((f) => keep.includes(f.id)).length}.`)
  say(`Raw lines to condense: ${raw}, in ${world.characters.filter((c) => rawCount(store, c.id) > 0).length} calls of at most 150 lines each.`)
  const unknown = keep.filter((id) => !found.some((f) => f.id === id))
  if (unknown.length) say(`Not in the list, so nothing to keep: ${unknown.join(', ')}`)
}

/** What one character's condensing came to, in words. */
function told(result: Awaited<ReturnType<typeof condense>>): string {
  if ('failed' in result) return `not condensed, so its raw lines are as they were: ${result.failed}`
  if (result.raw === 0) return 'no raw lines'
  const done = `${plural(result.raw, 'raw line')} became ${plural(result.kept, 'memory', 'memories')}`
  return result.left ? `${done}; ${plural(result.left, 'raw line')} remain: run again without --apply to read the list, then run --apply again, giving the same --keep, to finish them` : done
}

/** The whole run. Returns the exit code. Tests call it with their own environment and output. */
export async function settle(args: string[], env: NodeJS.ProcessEnv, say: Say = console.log, warn: Say = console.error): Promise<number> {
  const config = loadConfig(env)
  const apply = args.includes('--apply')
  const keep = keptIds(args)
  if (!existsSync(config.dbPath)) {
    warn(`There is no town at ${config.dbPath}.`)
    return 1
  }
  const store = openStore(config.dbPath)
  try {
    if (stillRunning(store, Date.now())) {
      warn('The town is running, or stopped less than ten minutes ago without saying so. Stop it first, then run this again.')
      return 1
    }
    const saved = store.loadWorld()
    if (!saved) {
      warn(`The database at ${config.dbPath} holds no town.`)
      return 1
    }
    // Counted before migrating, which drops them: the town drops them on load anyway, and --apply saves that.
    const refusals = saved.events.filter((event) => STAGE3_REFUSAL.test(event.text)).length
    const world = migrateWorld(saved)
    const found = findVoiceTalk(store, world)
    printList(store, world, found, keep, say)
    say(`Stage 3 refusal events in the saved world: ${refusals}.`)
    if (!apply) {
      say('\nNothing was changed. To remove these and condense the raw lines: npm run settle -- --apply [--keep id,id,...]')
      return 0
    }

    const backup = backupPath(config.dbPath, new Date())
    try {
      await store.backup(backup)
    } catch (error) {
      warn(`The database could not be copied to ${backup}, so nothing was changed: ${error instanceof Error ? error.message : String(error)}`)
      return 1
    }
    say(`\nCopied the database to ${backup}.`)
    removeFound(store, world, found, keep)

    const model = config.fakeModel
      ? wanderingClient()
      : openAiClient({ baseUrl: config.baseUrl, apiKey: config.apiKey, userAgent: config.userAgent, jsonMode: config.jsonMode })
    const budget = createBudgetKeeper(
      store,
      { monthlyAllowance: config.monthlyAllowance, periodStartDay: config.periodStartDay, ...DEFAULT_PACING, inhabitantShare: config.inhabitantShare },
      Date.now,
      () => world.characters.filter((c) => c.tier === 'inhabitant').length,
    )
    let failed = false
    for (const c of world.characters) {
      const removed = found.filter((f) => f.characterId === c.id && !keep.includes(f.id)).length
      const result = await condense({ store, world, model, budget, config, now: Date.now }, c.id)
      if ('failed' in result) failed = true
      say(`${c.name}: removed ${removed}; ${told(result)}.`)
    }
    const others = found.filter((f) => !world.characters.some((c) => c.id === f.characterId) && !keep.includes(f.id)).length
    if (others) say(`Removed ${plural(others, 'note')} by those no longer in town.`)
    if (failed) say('\nTo finish: run again without --apply to read the list, then run --apply again with the same --keep as before. What was removed stays removed, and only the raw lines left are condensed.')
    return failed ? 1 : 0
  } finally {
    store.close()
  }
}

if (import.meta.main) process.exitCode = await settle(process.argv.slice(2), process.env)
