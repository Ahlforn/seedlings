import { resolveName } from '../../src/shared/names.ts'
const people = ['anyone', 'Old Wren', 'Marta Vell', 'Maren Vasq']
test('a name is found whatever its case, article or punctuation, and by a part that fits one', () => {
  expect(resolveName('maren vasq.', people)).toEqual({ ok: true, name: 'Maren Vasq' })
  expect(resolveName('Wren', people)).toEqual({ ok: true, name: 'Old Wren' })
  expect(resolveName('the Wren!', people)).toEqual({ ok: true, name: 'Old Wren' })
})
test('a part that fits several, or none, is not guessed', () => {
  expect(resolveName('pond', ['north of the pond', 'east of the pond'])).toEqual({ ok: false, matches: ['north of the pond', 'east of the pond'] })
  expect(resolveName('Marta Vasq', people)).toEqual({ ok: false, matches: [] })
  expect(resolveName('', people)).toEqual({ ok: false, matches: [] })
})
// Review Focus 4
test('an exact match wins over parts', () => {
  expect(resolveName('wander', ['wander', 'The Wandering Signal'])).toEqual({ ok: true, name: 'wander' })
  expect(resolveName('Wren', ['Wren', 'Old Wren'])).toEqual({ ok: true, name: 'Wren' })
  expect(resolveName('Fen', ['Fen Lane', 'Old Fen'])).toEqual({ ok: false, matches: ['Fen Lane', 'Old Fen'] })
})
