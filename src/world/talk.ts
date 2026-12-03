/** A conversation thread: the last lines a character said or heard, which ends when things go quiet. */

import type { Character, TalkLine } from '../shared/types.ts'

/** Lines a thread keeps; the oldest go first. */
export const TALK_KEEP = 14
/** In-world minutes of quiet after which a thread has ended. */
export const TALK_GAP = 120

const ended = (c: Character, now: number) => c.talk.length === 0 || now - c.talk[c.talk.length - 1].minute > TALK_GAP

/** Adds a line. After a quiet spell it starts a fresh thread, so the next line is not tacked onto an old one. */
export function addTalk(c: Character, line: TalkLine): void {
  if (ended(c, line.minute)) c.talk = []
  c.talk.push(line)
  if (c.talk.length > TALK_KEEP) c.talk.splice(0, c.talk.length - TALK_KEEP)
}

/** The thread as it stands, empty once it has gone quiet. */
export function thread(c: Character, now: number): TalkLine[] {
  return ended(c, now) ? [] : c.talk
}

export function talkWords(line: TalkLine): string {
  const who = line.mine ? 'You' : line.from
  const to = line.toYou ? ' to you' : line.to ? ` to ${line.to}` : ''
  return `${who} said${to}: "${line.text}"`
}

/** The thread has now been seen on a turn. */
export function markRead(c: Character): void {
  for (const line of c.talk) line.fresh = false
}
