import { readDecision } from '../../src/mind/decision.ts'

test('a plain decision', () => {
  expect(readDecision('{"consider":"hungry","do":[{"action":"eat","params":{"target":"the berry bush"}}],"because":"food"}'))
    .toEqual({ consider: 'hungry', moves: [{ action: 'eat', params: { target: 'the berry bush' } }], because: 'food', remember: null })
})
test('fences, prose, extra moves and odd values are tolerated', () => {
  const d = readDecision('Sure!\n```json\n{"do":[{"action":"wait"},{"action":"speak","params":{"text":5}},{"action":"wait"},{"action":"wait"},{"nope":1}],"remember":{"text":"cold pond","kind":"fact"}}\n```')
  expect(d!.moves).toHaveLength(3); expect(d!.moves[1].params.text).toBe('5')
  expect(d!.remember).toEqual({ text: 'cold pond', kind: 'fact' })
})
test.each(['', 'I think I will eat.', '{"do":[]}', '{"do":"eat"}', '[1,2]'])('unreadable: %s', (t) => {
  expect(readDecision(t)).toBeNull()
})
test('settings written beside the action are read as its params', () => {
  // The shape glm-5.3-flash often sends; dropping these left every speech empty.
  const d = readDecision('{"do":[{"action":"speak","to":"Pip","text":"Warm the oven slow."},{"action":"move_to","target":"The Berry Bench"},{"action":"wait","target":null}]}')
  expect(d!.moves).toEqual([
    { action: 'speak', params: { to: 'Pip', text: 'Warm the oven slow.' } },
    { action: 'move_to', params: { target: 'The Berry Bench' } },
    { action: 'wait', params: {} },
  ])
})
test('params win over a setting of the same name beside the action', () => {
  const d = readDecision('{"do":[{"action":"speak","to":"anyone","params":{"to":"Pip"},"text":"Hello"}]}')
  expect(d!.moves[0]).toEqual({ action: 'speak', params: { to: 'Pip', text: 'Hello' } })
})
test('a thought of 290 characters survives whole and one of 350 is cut to 300 at most', () => {
  const say = (n: number) => 'ab cd '.repeat(n).trim().slice(0, n)
  const d = (n: number) => readDecision(JSON.stringify({ consider: say(n), because: say(n), do: [{ action: 'wait' }], remember: { text: say(n), kind: 'fact' } }))!
  expect(d(290).consider).toBe(say(290)); expect(d(290).because).toBe(say(290)); expect(d(290).remember!.text).toBe(say(290))
  expect(d(350).consider.length).toBeLessThanOrEqual(300); expect(d(350).because.length).toBeLessThanOrEqual(300); expect(d(350).remember!.text.length).toBeLessThanOrEqual(300)
  expect(d(350).consider.length).toBeGreaterThan(250)
})
