import { readdirSync, readFileSync } from 'node:fs'

// Review Focus 5: text written by a model must never be inserted into the page as HTML.
test('the page never inserts text as HTML', () => {
  const files = readdirSync('web').filter(n => n.endsWith('.ts'))
  expect(files.length).toBeGreaterThan(0)
  for (const f of files) {
    expect(readFileSync(`web/${f}`, 'utf8')).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/)
  }
})

// Notice words (headings, notes, answers, names) reach the page only through textContent, as the gallery's do.
test('notice words are set only with textContent', () => {
  const panel = readFileSync('web/panel.ts', 'utf8')
  const start = panel.indexOf('function showBoards')
  expect(start).toBeGreaterThan(0)
  const body = panel.slice(start, panel.indexOf('\nfunction ', start + 1))
  expect(body).toContain("el('strong', n.heading)")
  expect(body).toContain('a.text')
  // every node is made by el(), which sets text with textContent; nothing appends a raw string or a model's words directly
  expect(body).not.toMatch(/\.append\(\s*['"`]/)
  expect(body).not.toMatch(/\.append\(\s*[na]\./)
  expect(panel).toMatch(/node\.textContent = text/)
})
