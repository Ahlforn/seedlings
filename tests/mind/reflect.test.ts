import { readReflection, shouldReflect, reflectionPrompt } from '../../src/mind/reflect.ts'
import { chooseLines, nearSame } from '../../src/mind/memory.ts'
import { PIP_SHEET } from '../../src/mind/sheet.ts'

test('when to reflect', () => {
  const base = { minutesSinceLast: 0, turnsSinceLast: 0, buildingFinished: false, goingToSleep: false, everyFewHours: true }
  expect(shouldReflect(base)).toBe(false)
  expect(shouldReflect({ ...base, goingToSleep: true, turnsSinceLast: 1 })).toBe(true)
  expect(shouldReflect({ ...base, buildingFinished: true })).toBe(true)
  expect(shouldReflect({ ...base, minutesSinceLast: 240, turnsSinceLast: 3 })).toBe(true)
  expect(shouldReflect({ ...base, minutesSinceLast: 240, turnsSinceLast: 2 })).toBe(false)
})
test('a reflection is read leniently and capped', () => {
  const r = readReflection('{"diary":"Built a wall.","memories":[{"text":"a","kind":"work"},{"text":"b","kind":"nonsense"},{"text":"c","kind":"fact"},{"text":"d","kind":"fact"},{"text":"e","kind":"fact"}],"mind":[{"kind":"want","text":"a door"}],"done":[4,"x"],"still":[2,2.5],"replaced":[1]}', false)
  expect(r).toEqual({ diary: 'Built a wall.', memories: [{ text: 'a', kind: 'work' }, { text: 'c', kind: 'fact' }, { text: 'd', kind: 'fact' }],
    mind: [{ kind: 'want', text: 'a door' }], done: [4], still: [2], replaced: [] })
  expect(readReflection('{"diary":""}', false)).toBeNull()
  const night = readReflection('{"diary":"Day.","memories":[{"text":"a","kind":"work"},{"text":"b","kind":"fact"},{"text":"c","kind":"fact"},{"text":"d","kind":"fact"},{"text":"e","kind":"fact"},{"text":"f","kind":"fact"}],"replaced":[3,"x"]}', true)!
  expect(night.memories).toHaveLength(5); expect(night.replaced).toEqual([3])
  expect(readReflection(`{"diary":"Day.","memories":[{"text":"${'z'.repeat(400)}","kind":"fact"}]}`, true)!.memories[0].text).toHaveLength(300)
})
test('the reflection prompt shows each turn and the open items with their ids', () => {
  const turn = { id: 1, characterId: 'pip', kind: 'turn' as const, realTs: 0, worldMinutes: 630, observation: '{}', systemPrompt: '',
    userPrompt: '', rawReply: '', model: 'm', allowance: 0, inputTokens: 0, outputTokens: 0,
    decision: JSON.stringify({ consider: 'peckish', moves: [{ action: 'eat', params: {} }], because: 'food', remember: null }),
    results: JSON.stringify([{ success: true, message: 'You eat until you are full.', moodDelta: 0.2, minutes: 20, label: 'eating at the berry bush' }]) }
  const p = reflectionPrompt({ sheet: PIP_SHEET, clock: '12:00, day 1', turns: [turn], earlier: {}, lines: [], known: [], characterId: 'pip', endOfDay: false, open: [{ id: 7, characterId: 'pip', kind: 'want', text: 'a roof', sinceMinutes: 0, keptMinutes: 0 }] })
  expect(p.system).toContain('You are Pip, a seedling')
  expect(p.user).toContain('10:30, day 1'); expect(p.user).toContain('peckish')
  expect(p.user).toContain('eating at the berry bush'); expect(p.user).toContain('You eat until you are full.')
  expect(p.user).toContain('[7] want: a roof')
})

test('an inhabitant writes only at the end of the day', () => {
  expect(shouldReflect({ minutesSinceLast: 600, turnsSinceLast: 9, buildingFinished: true, goingToSleep: false, everyFewHours: false })).toBe(false)
  expect(shouldReflect({ minutesSinceLast: 10, turnsSinceLast: 1, buildingFinished: false, goingToSleep: true, everyFewHours: false })).toBe(true)
  expect(shouldReflect({ minutesSinceLast: 10, turnsSinceLast: 0, buildingFinished: false, goingToSleep: true, everyFewHours: false })).toBe(false)
})

const said = (over = {}) => ({ speakerId: 'pip', speaker: 'Pip', toId: 'mo', hearers: ['mo'], text: 'Hello', place: 'the pond', minute: 10, realTs: 0, ...over })
const base = { sheet: PIP_SHEET, clock: '22:00, day 1', turns: [], earlier: {}, open: [], lines: [], known: [], characterId: 'pip' }
test('the bedtime prompt holds the day, what was said, and what is already known', () => {
  const known = [{ id: 7, characterId: 'pip', text: 'The pond is cold.', kind: 'fact' as const, strength: 1, recalled: 0, sinceMinutes: 0, lastRecalledMinutes: 0, lastMatchedMinutes: 0, strengthMinutes: 0, key: null }]
  const p = reflectionPrompt({ ...base, endOfDay: true, earlier: { walking: 9 }, known,
    lines: [said(), said({ speakerId: 'mo', speaker: 'Mo', toId: 'pip', hearers: ['pip'], text: 'Very cold.', minute: 11 })] })
  expect(p.user).toContain('WHAT WAS SAID TODAY:\n- You said to Mo: "Hello"\n- Mo said to you: "Very cold."')
  expect(p.user).toContain('WHAT YOU ALREADY KNOW:\n- [7] fact: The pond is cold.')
  expect(p.user).toContain('Earlier in the day you also did: walking (9).')
  expect(p.system).toContain('"replaced"'); expect(p.system).toContain('"still"')
  expect(p.system).toContain('Do not repeat a promise you have already noted.')
})
test('a daytime entry asks for no condensing', () => {
  const p = reflectionPrompt({ ...base, endOfDay: false, lines: [said()] })
  expect(p.user).not.toContain('WHAT WAS SAID TODAY'); expect(p.user).not.toContain('WHAT YOU ALREADY KNOW')
  expect(p.system).not.toContain('"replaced"'); expect(p.system).toContain('"still"')
})
test('lines to or by the one writing come first, sixty at most, in order', () => {
  const overheard = Array.from({ length: 100 }, (_, i) => said({ speakerId: 'a', toId: 'b', hearers: ['b', 'pip'], minute: 100 + i }))
  const own = Array.from({ length: 5 }, (_, i) => said({ minute: i }))
  const got = chooseLines([...own, ...overheard], 'pip', 60)
  expect(got).toHaveLength(60); expect(got.filter((l) => l.speakerId === 'pip')).toHaveLength(5)
  expect(got.map((l) => l.minute)).toEqual([...got.map((l) => l.minute)].sort((a, b) => a - b))
  expect(got.at(-1)!.minute).toBe(199)
})
test('nearly the same words count as the same', () => {
  expect(nearSame('Meet Mira at the well at first light', 'Meet Mira by the well at first light')).toBe(true)
  expect(nearSame('Meet Mira at the well', 'Build a roof over the pond')).toBe(false)
  expect(nearSame('go on', 'go on')).toBe(true); expect(nearSame('go on', 'to do')).toBe(false)
})
test('a line is told to whoever it was said to, even one who never speaks', () => {
  const p = reflectionPrompt({ ...base, endOfDay: true, names: { erin: 'Erin', fen: 'Fen' },
    lines: [said({ toId: 'erin', hearers: ['erin'] }), said({ speakerId: 'mo', speaker: 'Mo', toId: 'fen', hearers: ['fen', 'pip'], text: 'Hi', minute: 11 })] })
  expect(p.user).toContain('- You said to Erin: "Hello"\n- Mo said to Fen: "Hi"')
  const bare = reflectionPrompt({ ...base, endOfDay: true, lines: [said({ toId: 'erin' })] })
  expect(bare.user).toContain('- You said: "Hello"')
})
