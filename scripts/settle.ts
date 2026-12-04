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
import { migrateWorld } from '../src/world/world.ts'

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

function printList(store: Store, world: World, found: Found[], keep: string[]): void {
  const whose = [...new Set([...world.characters.map((c) => c.id), ...found.map((f) => f.characterId)])]
  for (const id of whose) {
    const theirs = found.filter((f) => f.characterId === id)
    const raw = world.characters.some((c) => c.id === id) ? rawCount(store, id) : 0
    if (theirs.length === 0 && raw === 0) continue
    console.log(`\n${nameOf(world, id)} (${id})`)
    for (const f of theirs) console.log(`  ${keep.includes(f.id) ? 'KEEP ' : ''}[${f.id}] ${f.what}: ${f.text}`)
    console.log(`  raw lines to condense: ${raw}`)
  }
  const count = (what: Found['what']) => found.filter((f) => f.what === what && !keep.includes(f.id)).length
  const raw = world.characters.reduce((sum, c) => sum + rawCount(store, c.id), 0)
  console.log(`\nTo remove: ${plural(count('belief'), 'belief')}, ${plural(count('memory'), 'memory', 'memories')}, ${plural(count('on the mind'), 'thing')} on the mind, ${plural(count('note'), 'note')}. Kept: ${found.filter((f) => keep.includes(f.id)).length}.`)
  console.log(`Raw lines to condense: ${raw}, in ${world.characters.filter((c) => rawCount(store, c.id) > 0).length} calls.`)
  const unknown = keep.filter((id) => !found.some((f) => f.id === id))
  if (unknown.length) console.log(`Not in the list, so nothing to keep: ${unknown.join(', ')}`)
}

async function main(args: string[]): Promise<number> {
  const config = loadConfig(process.env)
  const apply = args.includes('--apply')
  const keep = keptIds(args)
  if (!existsSync(config.dbPath)) {
    console.error(`There is no town at ${config.dbPath}.`)
    return 1
  }
  const store = openStore(config.dbPath)
  try {
    if (stillRunning(store, Date.now())) {
      console.error('The town is running, or stopped less than ten minutes ago without saying so. Stop it first, then run this again.')
      return 1
    }
    const saved = store.loadWorld()
    if (!saved) {
      console.error(`The database at ${config.dbPath} holds no town.`)
      return 1
    }
    const world = migrateWorld(saved)
    const found = findVoiceTalk(store, world)
    printList(store, world, found, keep)
    if (!apply) {
      console.log('\nNothing was changed. To remove these and condense the raw lines: npm run settle -- --apply [--keep id,id,...]')
      return 0
    }

    const backup = backupPath(config.dbPath, new Date())
    try {
      await store.backup(backup)
    } catch (error) {
      console.error(`The database could not be copied to ${backup}, so nothing was changed:`, error instanceof Error ? error.message : error)
      return 1
    }
    console.log(`\nCopied the database to ${backup}.`)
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
      const condensed = 'failed' in result
        ? `condensing failed, so its raw lines are as they were: ${result.failed}`
        : result.raw === 0 ? 'no raw lines' : `${plural(result.raw, 'raw line')} became ${plural(result.kept, 'memory', 'memories')}`
      if ('failed' in result) failed = true
      console.log(`${c.name}: removed ${removed}; ${condensed}.`)
    }
    const others = found.filter((f) => !world.characters.some((c) => c.id === f.characterId) && !keep.includes(f.id)).length
    if (others) console.log(`Removed ${plural(others, 'note')} by those no longer in town.`)
    if (failed) console.log('\nRun it again with --apply to finish: what was removed stays removed, and only the raw lines left are condensed.')
    return failed ? 1 : 0
  } finally {
    store.close()
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2))
