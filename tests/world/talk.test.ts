import { createWorld, character, PIP_ID } from '../../src/world/world.ts'
import { TALK_GAP, TALK_KEEP, addTalk, markRead, talkWords, thread } from '../../src/world/talk.ts'
import type { TalkLine } from '../../src/shared/types.ts'

const line = (over: Partial<TalkLine> = {}): TalkLine => ({ from: 'Mo', mine: false, to: null, toYou: false, text: 'hi', minute: 0, fresh: true, ...over })

test('the numbers are fourteen lines and two hours', () => {
  expect(TALK_KEEP).toBe(14); expect(TALK_GAP).toBe(120)
})
test('a thread keeps fourteen lines and ends after two quiet hours', () => {
  const w = createWorld(1); const c = character(w, PIP_ID)
  for (let i = 0; i < 16; i++) addTalk(c, line({ text: `${i}`, minute: i }))
  expect(thread(c, 20)).toHaveLength(14); expect(thread(c, 20)[0].text).toBe('2')
  expect(thread(c, 15 + 120)).toHaveLength(14); expect(thread(c, 15 + 121)).toEqual([])
  addTalk(c, line({ text: 'again', minute: 400 }))
  expect(thread(c, 400).map((l) => l.text)).toEqual(['again'])
  expect(c.talk).toHaveLength(1)
})
test('lines are worded by who said them and to whom', () => {
  expect(talkWords(line({ text: 'Hi' }))).toBe('Mo said: "Hi"')
  expect(talkWords(line({ text: 'Hi', toYou: true, to: 'Pip' }))).toBe('Mo said to you: "Hi"')
  expect(talkWords(line({ text: 'Hi', to: 'Fen' }))).toBe('Mo said to Fen: "Hi"')
  expect(talkWords(line({ from: 'Pip', mine: true, text: 'Hi' }))).toBe('You said: "Hi"')
  expect(talkWords(line({ from: 'Pip', mine: true, to: 'Mo', text: 'Hi' }))).toBe('You said to Mo: "Hi"')
})
test('marking read clears every new mark and nothing else', () => {
  const c = character(createWorld(1), PIP_ID)
  addTalk(c, line({ text: 'a' })); addTalk(c, line({ text: 'b', minute: 1 }))
  markRead(c)
  expect(c.talk.map((l) => [l.text, l.fresh])).toEqual([['a', false], ['b', false]])
})
