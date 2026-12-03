import { createWorld, PIP_ID } from '../../src/world/world.ts'
import { manifest, observe } from '../../src/world/seam.ts'
import { systemPrompt, whatISee } from '../../src/mind/prompt.ts'
import { PIP_SHEET } from '../../src/mind/sheet.ts'

test('the sheet gives temperament and no interests', () => {
  expect(PIP_SHEET.you).toBe('a seedling')
  expect(PIP_SHEET.traits).toContain('quick to attach')
  expect(PIP_SHEET.fears).toContain('an empty town')
})
test('only moves on offer are in the prompt', () => {
  const o = observe(createWorld(1), PIP_ID); const p = systemPrompt(manifest('origin'), o, PIP_SHEET)
  expect(p).toContain('You are Pip, a seedling')
  expect(p).toContain('Nobody tells you what to do with your day.')
  expect(p).toContain('- start_building'); expect(p).not.toContain('work_on')
  expect(p).toContain(o.available.find(a => a.name === 'start_building')!.params.site[0])
})
test('empty sections are left out', () => {
  const o = observe(createWorld(1), PIP_ID); const text = whatISee(o, [], [], [], [])
  expect(text).toContain('THE TIME: 06:00, day 1'); expect(text).not.toContain('YOU REMEMBER')
  expect(text.trimEnd().endsWith('JSON only.')).toBe(true)
})

test('who is around, the conversation and notes appear in the scene, and empty ones do not', () => {
  const o = { ...observe(createWorld(1), PIP_ID), home: 'Your home is Burrow.', people: ['Pip, a few steps away, building'], conversation: ['Pip said to you: "Hi" (new)', 'You said to Pip: "Hello"'], notes: [] }
  const text = whatISee(o, [], [], [], [])
  expect(text).toContain('YOUR HOME: Your home is Burrow.'); expect(text).toContain('WHO IS AROUND:\n- Pip, a few steps away, building')
  expect(text).toContain('THE CONVERSATION:\n- Pip said to you: "Hi" (new)\n- You said to Pip: "Hello"'); expect(text).not.toContain('NOTES HERE')
  expect(text.indexOf('THE PLACE')).toBeLessThan(text.indexOf('YOUR HOME'))
  expect(text.indexOf('THE CONVERSATION')).toBeLessThan(text.indexOf('EARLIER') === -1 ? text.indexOf('YOUR BODY') : text.indexOf('EARLIER'))
  const quiet = whatISee(observe(createWorld(1), PIP_ID), [], [], [], [])
  expect(quiet).not.toContain('YOUR HOME'); expect(quiet).not.toContain('WHO IS AROUND'); expect(quiet).not.toContain('THE CONVERSATION'); expect(quiet).not.toContain('YOU HEARD')
  const noted = whatISee({ ...o, notes: ['A note at the pond from Pip: "Hi"'] }, [], [], [], [])
  expect(noted).toContain('NOTES HERE:\n- A note at the pond from Pip: "Hi"')
})

test('what is here comes right after the place', () => {
  const o = { ...observe(createWorld(1), PIP_ID), here: ['Pictures on the wall: "X" by Mo (calm)'] }
  const text = whatISee(o, [], [], [], [])
  expect(text).toContain('HERE:\n- Pictures on the wall: "X" by Mo (calm)')
  expect(text.indexOf('THE PLACE')).toBeLessThan(text.indexOf('HERE:')); expect(text.indexOf('HERE:')).toBeLessThan(text.indexOf('YOUR BODY'))
  expect(whatISee(observe(createWorld(1), PIP_ID), [], [], [], [])).not.toContain('HERE:')
})

test('the prompt leaves room for a thought', () => {
  const s = systemPrompt(manifest('origin'), observe(createWorld(1), PIP_ID), PIP_SHEET)
  expect(s).not.toContain('fifteen words'); expect(s).toContain('one to three sentences')
  expect(s).toContain('Only the things listed change the world. Saying or planning a thing does not do it.')
})
test('what you just did sits after who is around and before the conversation', () => {
  const o = { ...observe(createWorld(1), PIP_ID), people: ['Mo, near'], conversation: ['Mo: hi'] }
  const text = whatISee(o, [], [], [], ['Staying still: You stay.'])
  expect(text).toContain('WHAT YOU JUST DID:\n- Staying still: You stay.')
  expect(text.indexOf('WHO IS AROUND')).toBeLessThan(text.indexOf('WHAT YOU JUST DID'))
  expect(text.indexOf('WHAT YOU JUST DID')).toBeLessThan(text.indexOf('THE CONVERSATION'))
  expect(whatISee(o, [], [], [], [])).not.toContain('WHAT YOU JUST DID')
})
