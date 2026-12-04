/** Stand-in models. They cost nothing and let the town run in tests and fake runs. */

import { ModelError } from './client.ts'
import type { ModelClient, ModelRequest } from './client.ts'
import { OPEN_GROUND } from '../world/beds.ts'

export type Scripted = string | Error | ((req: ModelRequest) => string)

/** Replays a list of replies in order. Throws when an entry is an Error, or when the script runs out. */
export function scriptedClient(replies: Scripted[], loop = false): ModelClient & { requests: ModelRequest[] } {
  const requests: ModelRequest[] = []
  let next = 0
  return {
    requests,
    async complete(req) {
      requests.push(req)
      if (next >= replies.length) {
        if (!loop || replies.length === 0) throw new ModelError('The script has run out of replies.')
        next = 0
      }
      const reply = replies[next++]
      if (reply instanceof Error) throw reply
      return {
        text: typeof reply === 'function' ? reply(req) : reply,
        usage: { allowance: 0.01, inputTokens: 100, outputTokens: 20, billingSource: 'go' },
        finishReason: 'stop',
      }
    },
  }
}

type Offered = Map<string, Map<string, string[]>>

/** Reads the moves on offer, and their choices, back out of a system prompt. */
function movesOnOffer(system: string): Offered {
  const offered: Offered = new Map()
  const section = system.split('WHAT YOU CAN DO:')[1]?.split('RESPOND WITH JSON ONLY:')[0] ?? ''
  let current: Map<string, string[]> | null = null
  for (const row of section.split('\n')) {
    const move = /^- (\w+):/.exec(row)
    if (move) {
      current = new Map()
      offered.set(move[1], current)
      continue
    }
    const setting = /^ {4}(\w+): one of (.+)$/.exec(row)
    if (setting && current) {
      const choices = setting[2].split(' | ')
      choices[choices.length - 1] = choices[choices.length - 1].split('. ')[0]
      current.set(setting[1], choices)
    }
  }
  return offered
}

/**
 * A stand-in that reads the moves listed in the prompt and picks a plausible one, so a fake run
 * shows Pip eating, sleeping, building and bringing inhabitants to life, and the inhabitants
 * talking, answering each other, pinning to the board and taking a home. It reports an allowance of 0, so a fake town never runs out of budget.
 */
export function wanderingClient(): ModelClient {
  const walls = ['cream', 'blue', 'sand', 'white', 'yellow', 'brick']
  const roofs = ['pitched', 'pyramid', 'flat', 'dome']
  // Somewhere to live and eat first, then the facilities, then anything.
  const purposes = ['home', 'food', 'art', 'cafe', 'other']
  const strangers = ['Bram', 'Wren', 'Hollis', 'Tamsin']
  const titles = ['First Light', 'The Pond at Noon', 'Rain Again', 'Home', 'Someone Waving']
  const descriptions = ['a sun over the pond', 'a tree and a bird', 'rain on the road', 'a house with a heart on the door', '']
  const topics = ['moths', 'bread', 'lighthouses', 'nothing in particular', 'the sea']
  let arrived = 0
  let painted = 0
  const names = ['Mo', 'Fen', 'Dot', 'Ash', 'Bree', 'Kit', 'Lu', 'Nim', 'Oz', 'Pell', 'Rue', 'Tam']
  let turn = 0
  let built = 0
  let made = 0
  // Turns spent standing at a board, so that its moves come round in turn.
  let atBoard = 0

  /** What to do at a notice board, one thing after another; nothing when the turn is not the board's. */
  function board(req: ModelRequest): { consider: string; move: { action: string; params: Record<string, string> } } | null {
    const offered = movesOnOffer(req.system)
    if (!offered.has('pin_note')) return null
    const headings = offered.get('pin_note')?.get('answering') ?? []
    const step = atBoard++ % 6
    // An answer goes only under a notice not yet answered by me, with room left for one more.
    const open = headings.filter((heading) => {
      const line = req.user.split('\n').find((row) => row.includes(`"${heading}", a `))
      const answered = /answered by (.+?)(?: \(new\))?$/.exec(line ?? '')?.[1] ?? ''
      return !/\byou\b/.test(answered) && answered.split(/, | and /).filter(Boolean).length < 5
    })
    const read = offered.get('read_notice')?.get('notice')?.[0]
    if (step === 0 && read) return { consider: 'What is up on the board?', move: { action: 'read_notice', params: { notice: read } } }
    if (step === 1 && open.length) return { consider: 'I have something to say to that.', move: { action: 'pin_note', params: { text: 'I saw this and I agree.', answering: open[0] } } }
    if (step === 1 || step === 2) return { consider: 'Others might want to know.', move: { action: 'pin_note', params: { heading: `Note ${atBoard}`, text: 'The pond is lovely at noon.' } } }
    const mood = offered.get('pin_poster')?.get('mood')?.[atBoard % 4]
    if (step === 3 && mood) return { consider: 'A poster would brighten it.', move: { action: 'pin_poster', params: { title: `Poster ${atBoard}`, mood, line: 'Come by.' } } }
    const mine = offered.get('take_down')?.get('notice')?.[0]
    if (step === 4 && mine && atBoard % 12 === 5) return { consider: 'This has had its time.', move: { action: 'take_down', params: { notice: mine } } }
    return null
  }

  function decide(req: ModelRequest): { consider: string; move: { action: string; params: Record<string, string> } } {
    const offered = movesOnOffer(req.system)
    const body = /YOUR BODY: (.*)/.exec(req.user)?.[1] ?? ''
    const night = /THE TIME: [^\n]*Night/.test(req.user)
    const first = (move: string, setting: string) => offered.get(move)?.get(setting)?.[0]
    turn += 1

    // A bed is better than the ground, but with none on offer the open ground will do.
    const beds = offered.get('sleep')?.get('target') ?? []
    const bed = beds.find((place) => place !== OPEN_GROUND) ?? beds[0]
    if (bed && (night || /rest (strong|urgent)/.test(body))) return { consider: 'I can hardly keep my leaves up.', move: { action: 'sleep', params: { target: bed } } }
    const food = first('eat', 'target')
    if (food && /hunger/.test(body)) return { consider: 'Something to eat first.', move: { action: 'eat', params: { target: food } } }
    const homeless = first('offer_home', 'who')
    const room = first('offer_home', 'home')
    if (homeless && room) return { consider: 'They need somewhere to sleep.', move: { action: 'offer_home', params: { who: homeless, home: room } } }
    // Only someone without a home claims one: claiming again would give the first up.
    const claimable = first('claim_home', 'home')
    if (claimable && /You have no home\./.test(req.user)) return { consider: 'I could live there.', move: { action: 'claim_home', params: { home: claimable } } }
    const atTheBoard = board(req)
    if (atTheBoard) return atTheBoard
    const moods = offered.get('make_a_picture')?.get('mood') ?? []
    if (moods.length && turn % 4 === 0) {
      painted += 1
      return {
        consider: 'I want to make something.',
        move: { action: 'make_a_picture', params: { title: titles[painted % titles.length], mood: moods[painted % moods.length], description: descriptions[painted % descriptions.length] } },
      }
    }
    const hanging = first('look_at_picture', 'picture')
    if (hanging && turn % 5 === 0) return { consider: 'What is on the wall?', move: { action: 'look_at_picture', params: { picture: hanging } } }
    if (offered.has('look_up') && turn % 3 === 0) return { consider: 'I wonder about something.', move: { action: 'look_up', params: { topic: topics[turn % topics.length] } } }
    if (offered.has('read_the_paper') && turn % 7 === 0) return { consider: 'What is in the paper?', move: { action: 'read_the_paper', params: {} } }
    // Any named place but wandering: over time everyone finds the facilities, whatever they are called.
    const places = (offered.get('move_to')?.get('target') ?? []).filter((t) => t !== 'wander' && !/^(the|a) /.test(t))
    if (places.length && turn % 6 === 0) return { consider: 'Let me go and see.', move: { action: 'move_to', params: { target: places[turn % places.length] } } }
    const home = first('create_inhabitant', 'home')
    // Names already in the town are skipped, as someone starting on a saved town would find them taken.
    while (made < names.length && new RegExp(`\\b${names[made]}\\b`).test(req.user)) made += 1
    if (home && turn % 4 === 0 && made < names.length) {
      const pick = (setting: string) => {
        const choices = offered.get('create_inhabitant')?.get(setting) ?? []
        return choices[made % Math.max(1, choices.length)] ?? ''
      }
      const name = names[made]
      const params = {
        name, kind: 'a small creature', who: `${name} is new here and curious about everything.`, traits: 'curious, quiet',
        cares_about: 'company', fears: 'the dark', colour: pick('colour'), mark: pick('mark'), home,
      }
      made += 1
      return { consider: 'Someone should live here.', move: { action: 'create_inhabitant', params } }
    }
    const site = first('work_on', 'target')
    if (site) return { consider: 'It will not build itself.', move: { action: 'work_on', params: { target: site } } }
    const plot = first('start_building', 'site')
    if (plot && turn % 2 === 0) {
      built += 1
      return {
        consider: 'This spot wants something on it.',
        move: {
          action: 'start_building',
          params: {
            site: plot,
            purpose: purposes[(built - 1) % purposes.length],
            name: `House ${built}`,
            about: 'somewhere to be',
            floors: String(1 + (built % 2)),
            wall: walls[built % walls.length],
            roof: roofs[built % roofs.length],
            roof_colour: built % 2 ? 'red' : 'grey',
            windows: String(1 + (built % 2)),
            sign: built % 3 === 0 ? 'PIP' : '',
          },
        },
      }
    }
    const things = (offered.get('look_at')?.get('target') ?? [])
    if (things.length && turn % 3 === 0) return { consider: 'What is that, again?', move: { action: 'look_at', params: { target: things[turn % things.length] } } }
    const heard = [...req.user.matchAll(/^- (.+?) said( to you)?: "/gm)].map((line) => line[1]).filter((who) => who !== 'You').pop()
    const hearing = offered.get('speak')?.get('to') ?? []
    if (heard && hearing.includes(heard)) return { consider: `${heard} spoke to me.`, move: { action: 'speak', params: { to: heard, text: `I heard you, ${heard}. Thank you.` } } }
    const someone = hearing.find((name) => name !== 'anyone')
    if (someone && turn % 3 === 0) return { consider: 'I should say hello.', move: { action: 'speak', params: { to: someone, text: `Hello, ${someone}.` } } }
    if (offered.has('leave_note') && turn % 7 === 0) return { consider: 'Someone might come by.', move: { action: 'leave_note', params: { text: 'Was here.' } } }
    if (offered.has('speak') && turn % 5 === 0) return { consider: 'It is quiet here.', move: { action: 'speak', params: { text: 'This will be a town one day.' } } }
    return { consider: 'I wonder what is over there.', move: { action: 'move_to', params: { target: 'wander' } } }
  }

  return {
    async complete(req) {
      const usage = { allowance: 0, inputTokens: 0, outputTokens: 0, billingSource: 'fake' }
      if (req.system.includes('character sheet')) {
        const name = strangers[arrived++ % strangers.length]
        return {
          text: JSON.stringify({ name, kind: 'a traveller', who: `${name} has walked a long way and is glad to stop.`, traits: 'tired, kind', cares_about: 'a warm place', fears: 'being turned away', colour: 'brown', mark: 'scarf' }),
          usage,
        }
      }
      if (req.system.includes('You keep a diary')) {
        return { text: JSON.stringify({ diary: 'Another stretch of the day. I got some things done and I am pleased with them.', memories: [], mind: [], done: [], still: [], replaced: [] }), usage }
      }
      if (req.system.includes('Leave out any talk of a failing voice')) {
        // Settling the saved town: one plain memory for each of the first few people heard.
        const speakers = [...new Set([...req.user.matchAll(/^- (.+?) said( to me)?: "/gm)].map((heard) => heard[1]))].slice(0, 10)
        const memories = speakers.map((name) => ({ text: `${name} has had a good deal to say to me.`, kind: 'person' }))
        return { text: JSON.stringify({ memories: memories.length ? memories : [{ text: 'The town has been talkative.', kind: 'fact' }] }), usage }
      }
      const { consider, move } = decide(req)
      return { text: JSON.stringify({ consider, do: [move], because: 'it felt right' }), usage }
    },
  }
}
