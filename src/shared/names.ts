/** Names match whatever their case, and with or without a leading "the", "a" or "an": models drop both. */

export const plain = (name: string) => name.trim().toLowerCase().replace(/^(the|an|a)\s+/, '')
export const same = (a: string, b: string) => plain(a) === plain(b)

/** "Mo", "Mo and Fen", "Mo, Fen and Dot". */
export function andList(names: string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

const wordsOf = (text: string): string[] => plain(text).match(/[\p{L}\p{N}]+/gu) ?? []

/**
 * Finds which choice a model meant. A whole name wins (case, article and trailing punctuation aside);
 * otherwise a choice fits when every word of what was given, each of three letters or more, is one of its words.
 * One fit is taken; several or none are returned for the caller to say, never guessed.
 */
export function resolveName(given: string, choices: string[]): { ok: true; name: string } | { ok: false; matches: string[] } {
  const whole = given.trim().replace(/[\s.,;:!?'"”’)\]]+$/, '')
  const exact = choices.find((choice) => same(choice, whole))
  if (exact !== undefined) return { ok: true, name: exact }
  const asked = wordsOf(whole).filter((word) => word.length >= 3)
  if (asked.length === 0) return { ok: false, matches: [] }
  const matches = [...new Set<string>(choices.filter((choice) => { const has = wordsOf(choice); return asked.every((word) => has.includes(word)) }))]
  return matches.length === 1 ? { ok: true, name: matches[0] } : { ok: false, matches }
}
