/**
 * The notice board: anyone may pin a note, an answer under a notice, or a poster the art place's painter paints.
 * Within hearing it is seen who pinned what; reading in full takes standing at it. Nothing stays for good.
 */

import { MOODS, paint } from '../../shared/picture.ts'
import { andList, same } from '../../shared/names.ts'
import { cleanText, cutText } from '../../shared/recipe.ts'
import type { Building, Character, Notice, World } from '../../shared/types.ts'
import type { NoticeDown, Store } from '../../store/store.ts'
import { countUse, usesToday } from '../uses.ts'
import type { Facility } from '../contract.ts'

/** Notices on a board, answers not counted, and answers under one notice. */
const NOTICES_MAX = 20
const ANSWERS_MAX = 6
/** How long a notice stays up, in world minutes: five days. */
const NOTICE_MINUTES = 5 * 1440
const HEADING_MAX = 60
const TEXT_MAX = 300
const TITLE_MAX = 40
const LINE_MAX = 120
const GIST_MAX = 100

const onBoard = (world: World, boardId: string) => world.notices.filter((n) => n.boardId === boardId)
/** What hangs on a board in its own right, oldest first; answers hang under these. */
const tops = (world: World, boardId: string) => onBoard(world, boardId).filter((n) => n.answering === null)
const answersTo = (world: World, notice: Notice) => world.notices.filter((n) => n.answering === notice.id)
/** Pip may take down any notice but not someone else's answer; anyone else only what they pinned themselves. */
const mayTakeDown = (c: Character, n: Notice) => n.by === c.id || (c.tier === 'origin' && n.answering === null)
/** The number in a notice id, which only ever rises: "pn12" is 12. */
const numberOf = (n: Notice) => Number(n.id.slice(2))
const seenKey = (boardId: string, characterId: string) => `${boardId}:${characterId}`
const posterKey = (characterId: string) => `poster:${characterId}`
const nameOf = (n: Notice, c: Character) => (n.by === c.id ? 'you' : n.byName)

/** A heading already up on this board, whatever its case, gets a number, as building names do. */
function uniqueHeading(world: World, boardId: string, wanted: string): string {
  let heading = wanted
  for (let n = 2; onBoard(world, boardId).some((other) => same(other.heading, heading)); n++) heading = `${wanted} ${n}`
  return heading
}

/** Takes notices down for good: recorded first, so that one the store could not record is still up to try again. */
function bringDown(world: World, store: Store, notices: Notice[], why: NoticeDown): void {
  for (const n of notices) store.noticeDown(n.id, world.minutes, why)
  const down = new Set(notices.map((n) => n.id))
  world.notices = world.notices.filter((n) => !down.has(n.id))
}
const withAnswers = (world: World, n: Notice) => [n, ...answersTo(world, n)]

/** Pins a notice. A full board lets its oldest go, with its answers, to make room; that one is returned. */
function pin(world: World, store: Store, c: Character, building: Building, notice: Omit<Notice, 'id' | 'boardId' | 'by' | 'byName' | 'minute'>): Notice | null {
  const up = tops(world, building.id)
  const oldest = notice.answering === null && up.length >= NOTICES_MAX ? up[0] : null
  const pinned: Notice = { id: `pn${world.nextId++}`, boardId: building.id, by: c.id, byName: c.name, minute: world.minutes, ...notice }
  store.addNotice(pinned)
  // The oldest comes down only once the new one is safely recorded.
  if (oldest) bringDown(world, store, withAnswers(world, oldest), 'no room')
  world.notices.push(pinned)
  return oldest
}
const madeRoom = (oldest: Notice | null) => (oldest ? ` "${oldest.heading}" came down to make room.` : '')

export const BOARD: Facility = {
  kind: 'board',
  name: 'a notice board',
  about: 'somewhere to put up notes and posters for everyone to see',
  look: { footprint: 1, floors: 1, wall: 'brown', roof: 'pitched', roofColour: 'brown', door: false, windows: 0, sign: 'NOTICES', extras: [] },
  hours: null,
  moves: [
    {
      spec: {
        name: 'pin_note', label: 'pinning a note', tier: 'inhabitant',
        description: 'Pin a note to the board for everyone to see, or an answer under a notice already there.',
        params: {
          heading: { hint: `a few words, at most ${HEADING_MAX} characters; an answer may leave it out` },
          text: { role: 'words', hint: `what the note says, at most ${TEXT_MAX} characters` },
          answering: { hint: 'the heading of a notice here, to answer it; or leave it out', optional: true },
        },
      },
      offer({ world, building }): Record<string, string[]> {
        const headings = tops(world, building.id).map((n) => n.heading)
        return headings.length === 0 ? {} : { answering: headings }
      },
      perform({ world, c, building, services }, params) {
        const asked = cleanText(params.answering ?? '', HEADING_MAX)
        const under = asked === '' ? null : tops(world, building.id).find((n) => same(n.heading, asked))
        // Offered only while there is something to answer, so a heading that is gone is caught here.
        if (under === undefined) return { ok: false, reason: `There is nothing called "${asked}" on ${building.name} to answer.` }
        if (under && answersTo(world, under).length >= ANSWERS_MAX) return { ok: false, reason: `There is no room under "${under.heading}" for another answer.` }
        const wanted = cutText(params.heading ?? '', HEADING_MAX) || (under ? cutText(`Re: ${under.heading}`, HEADING_MAX) : '')
        if (wanted === '') return { ok: false, reason: 'A note needs a heading. Put a few words in "heading".' }
        const text = cutText(params.text ?? '', TEXT_MAX)
        if (text === '') return { ok: false, reason: 'A note needs words. Put them in "text".' }
        const heading = uniqueHeading(world, building.id, wanted)
        const oldest = pin(world, services.store, c, building, { kind: 'note', heading, text, mood: null, shapes: [], answering: under?.id ?? null })
        if (under) {
          return {
            ok: true, message: `You pin your answer under "${under.heading}" on ${building.name}.`, minutes: 10, moodDelta: 0,
            label: 'pinning a note', event: `${c.name} pinned an answer to ${under.heading}`,
            leaves: [{ characterId: c.id, text: `I answered ${under.by === c.id ? 'my own' : `${under.byName}'s`} ${under.kind} ${under.heading} on ${building.name}.`, kind: 'moment' }],
          }
        }
        return {
          ok: true, message: `You pin a note called "${heading}" on ${building.name}.${madeRoom(oldest)}`, minutes: 10, moodDelta: 0,
          label: 'pinning a note', event: `${c.name} pinned a note: ${heading}`,
          leaves: [{ characterId: c.id, text: `I put up a note called ${heading} on ${building.name}.`, kind: 'moment' }],
        }
      },
    },
    {
      spec: {
        name: 'pin_poster', label: 'making a poster', tier: 'inhabitant',
        description: 'Make a poster from a title, a mood and, if you like, a line of words. It is painted as the art place paints, and pinned to the board.',
        params: {
          title: { hint: 'a few words' },
          mood: { values: MOODS },
          line: { hint: `a line of words on it, at most ${LINE_MAX} characters, or leave it out`, optional: true },
        },
      },
      offer: ({ world, c }) => (usesToday(world, posterKey(c.id)) >= 1 ? 'you have already made a poster today' : { mood: MOODS }),
      perform({ world, c, building, services }, params) {
        const title = cutText(params.title ?? '', TITLE_MAX)
        if (title === '') return { ok: false, reason: 'A poster needs a title.' }
        // Stored as the painter names it: the model may have written "Joyful".
        const mood = MOODS.find((m) => same(m, params.mood ?? ''))!
        const line = cutText(params.line ?? '', LINE_MAX)
        const heading = uniqueHeading(world, building.id, title)
        // Painted from what is kept, so that the same poster can always be painted again.
        const oldest = pin(world, services.store, c, building, { kind: 'poster', heading, text: line, mood, shapes: paint(heading, mood, line), answering: null })
        countUse(world, posterKey(c.id))
        return {
          ok: true, message: `You make a poster called "${heading}" and pin it on ${building.name}.${madeRoom(oldest)}`, minutes: 45, moodDelta: 0.1,
          label: 'making a poster', event: `${c.name} pinned a poster: ${heading}`,
          leaves: [{ characterId: c.id, text: `I put up a poster called ${heading} on ${building.name}.`, kind: 'moment' }],
        }
      },
    },
    {
      spec: {
        name: 'read_notice', label: 'reading a notice', tier: 'inhabitant',
        description: 'Read a notice on the board in full, with any answers under it.',
        params: { notice: { hint: 'the heading of a notice here' } },
      },
      offer({ world, building }) {
        const headings = tops(world, building.id).map((n) => n.heading)
        return headings.length === 0 ? 'there is nothing on the board' : { notice: headings }
      },
      perform({ world, c, building }, params) {
        const notice = tops(world, building.id).find((n) => same(n.heading, params.notice ?? ''))
        if (!notice) return { ok: false, reason: `There is nothing called "${cleanText(params.notice ?? '', HEADING_MAX)}" on ${building.name}.` }
        const by = nameOf(notice, c)
        const head = notice.kind === 'poster'
          ? `"${notice.heading}", a ${notice.mood} poster by ${by}.${notice.text ? ` ${notice.text}` : ''}`
          : `"${notice.heading}" by ${by}: ${notice.text}`
        const answers = answersTo(world, notice).map((a) => `${nameOf(a, c)}: "${a.text}"`)
        const gist = notice.text ? `: ${cutText(notice.text, GIST_MAX)}` : ''
        const what = notice.kind === 'poster' ? `a poster called ${notice.heading}, ${notice.mood}` : `a note called ${notice.heading}`
        // Reading is not a town event: it is the reader's own business.
        return {
          ok: true, message: `${head}${answers.length ? ` Answers: ${answers.join('; ')}` : ''}`, minutes: 5, moodDelta: 0, label: 'reading a notice',
          leaves: notice.by === c.id ? [] : [{ characterId: c.id, text: `${notice.byName} put up ${what}${gist}`, kind: 'person' }],
        }
      },
    },
    {
      spec: {
        name: 'take_down', label: 'taking down a notice', tier: 'inhabitant',
        description: 'Take a notice down from the board. Any answers under it come down with it.',
        params: { notice: { hint: 'the heading of a notice here' } },
      },
      offer({ world, c, building }) {
        const up = onBoard(world, building.id)
        const headings = up.filter((n) => mayTakeDown(c, n)).map((n) => n.heading)
        if (headings.length > 0) return { notice: headings }
        return up.length === 0 ? 'there is nothing on the board' : 'there is nothing of yours on the board'
      },
      perform({ world, c, building, services }, params) {
        const notice = onBoard(world, building.id).find((n) => mayTakeDown(c, n) && same(n.heading, params.notice ?? ''))
        if (!notice) return { ok: false, reason: `There is nothing called "${cleanText(params.notice ?? '', HEADING_MAX)}" on ${building.name} that you may take down.` }
        const down = withAnswers(world, notice)
        bringDown(world, services.store, down, 'taken down')
        const whose = notice.by === c.id ? `a ${notice.kind}` : `${notice.byName}'s ${notice.kind}`
        return {
          ok: true, message: `You take down "${notice.heading}".${down.length > 1 ? ' Its answers come down with it.' : ''}`, minutes: 5, moodDelta: 0,
          label: 'taking down a notice', event: `${c.name} took down ${whose}: ${notice.heading}`,
        }
      },
    },
  ],
  near(world, building, c) {
    // A stored value that is not a number (an old dev run kept minutes here) counts as nothing seen.
    const stored = world.noticesSeen[seenKey(building.id, c.id)]
    const seen = typeof stored === 'number' && Number.isFinite(stored) ? stored : -1
    return tops(world, building.id).reverse().map((n) => {
      const answers = answersTo(world, n)
      const fresh = [n, ...answers].some((x) => x.by !== c.id && numberOf(x) > seen)
      const answered = answers.length ? `, answered by ${andList([...new Set(answers.map((a) => nameOf(a, c)))])}` : ''
      return `On ${building.name}: "${n.heading}", a ${n.kind} by ${nameOf(n, c)}${answered}${fresh ? ' (new)' : ''}`
    })
  },
  noticed(world, building, c) {
    // The highest notice number seen, not the minute: two things pinned in one minute are told apart by their numbers.
    const highest = Math.max(-1, ...onBoard(world, building.id).map(numberOf))
    if (highest >= 0) world.noticesSeen[seenKey(building.id, c.id)] = highest
  },
  tidy(world, { store }) {
    const boards = new Set(world.buildings.filter((b) => b.facility === 'board').map((b) => b.id))
    bringDown(world, store, world.notices.filter((n) => !boards.has(n.boardId)), 'the board is gone')
    for (const key of Object.keys(world.noticesSeen)) if (!boards.has(key.slice(0, key.indexOf(':')))) delete world.noticesSeen[key]
    for (const n of world.notices.filter((n) => n.answering === null && world.minutes > n.minute + NOTICE_MINUTES)) {
      bringDown(world, store, withAnswers(world, n), 'its time was up')
    }
  },
}
