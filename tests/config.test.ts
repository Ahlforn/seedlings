import { loadConfig } from '../src/config.ts'

test('defaults', () => {
  const c = loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_API_KEY: 'k' })
  expect(c).toMatchObject({ port: 8787, pipModel: 'glm-5.3', daysPerRealDay: 4, monthlyAllowance: 60,
    baseUrl: 'https://opencode.ai/inference/go/openai/v1', userAgent: 'seedlings-town/0.1', jsonMode: true })
})
test('names the missing variable', () => {
  expect(() => loadConfig({ SEEDLINGS_API_KEY: 'k' })).toThrow('SEEDLINGS_PASSWORD')
  expect(() => loadConfig({ SEEDLINGS_PASSWORD: 'p' })).toThrow('SEEDLINGS_API_KEY')
})
test('a fake model needs no key', () => {
  expect(loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_FAKE_MODEL: '1' }).fakeModel).toBe(true)
})

// Final review: settings that make no sense are refused by name.
test.each([
  ['SEEDLINGS_PERIOD_START_DAY', '0'], ['SEEDLINGS_PERIOD_START_DAY', '32'], ['SEEDLINGS_PERIOD_START_DAY', '1.5'],
  ['SEEDLINGS_TICK_MS', '0'], ['SEEDLINGS_DAYS_PER_REAL_DAY', '-1'], ['SEEDLINGS_MONTHLY_ALLOWANCE', '0'],
])('%s=%s is refused', (name, value) => {
  expect(() => loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_API_KEY: 'k', [name]: value })).toThrow(name)
})
test('a fake town keeps its own database unless told otherwise', () => {
  expect(loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_FAKE_MODEL: '1' }).dbPath).toBe('./data/fake.db')
  expect(loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_FAKE_MODEL: '1', SEEDLINGS_DB: './x.db' }).dbPath).toBe('./x.db')
  expect(loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_API_KEY: 'k' }).dbPath).toBe('./data/seedlings.db')
})

test('room for the model to think and answer', () => {
  expect(loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_API_KEY: 'k' }).maxTokens).toBe(16000)
  expect(loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_API_KEY: 'k', SEEDLINGS_MAX_TOKENS: '800' }).maxTokens).toBe(800)
  expect(() => loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_API_KEY: 'k', SEEDLINGS_MAX_TOKENS: '0' })).toThrow('SEEDLINGS_MAX_TOKENS')
})

test('effort by tier; the old setting speaks for inhabitants only', () => {
  const base = { SEEDLINGS_PASSWORD: 'p', SEEDLINGS_API_KEY: 'k' }
  expect(loadConfig(base)).toMatchObject({ pipModel: 'glm-5.3', inhabitantModel: 'glm-5.3', pipEffort: 'high', inhabitantEffort: 'low', inhabitantShare: 0.75, maxTokens: 16000 })
  expect(loadConfig({ ...base, SEEDLINGS_REASONING_EFFORT: 'medium' })).toMatchObject({ pipEffort: 'high', inhabitantEffort: 'medium' })
  expect(loadConfig({ ...base, SEEDLINGS_REASONING_EFFORT: 'low', SEEDLINGS_INHABITANT_EFFORT: '', SEEDLINGS_PIP_EFFORT: 'max' })).toMatchObject({ pipEffort: 'max', inhabitantEffort: '' })
  expect(loadConfig({ ...base, SEEDLINGS_PIP_EFFORT: '' })).toMatchObject({ pipEffort: '' })
  expect(() => loadConfig({ ...base, SEEDLINGS_PIP_EFFORT: 'huge' })).toThrow('SEEDLINGS_PIP_EFFORT')
  expect(() => loadConfig({ ...base, SEEDLINGS_REASONING_EFFORT: 'lots' })).toThrow('SEEDLINGS_REASONING_EFFORT')
  for (const bad of ['0', '1', '-1', 'x']) expect(() => loadConfig({ ...base, SEEDLINGS_INHABITANT_SHARE: bad })).toThrow('SEEDLINGS_INHABITANT_SHARE')
})

test('the inhabitant model is a setting', () => {
  expect(loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_FAKE_MODEL: '1' }).inhabitantModel).toBe('glm-5.3')
  expect(loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_FAKE_MODEL: '1', SEEDLINGS_INHABITANT_MODEL: 'tiny' }).inhabitantModel).toBe('tiny')
})

test('a contact for Wikipedia is an optional setting', () => {
  expect(loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_FAKE_MODEL: '1' }).wikiContact).toBe('')
  expect(loadConfig({ SEEDLINGS_PASSWORD: 'p', SEEDLINGS_FAKE_MODEL: '1', SEEDLINGS_WIKI_CONTACT: 'https://example.org' }).wikiContact).toBe('https://example.org')
})
