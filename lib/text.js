/**
 * Text primitives shared by the session, file, and catalog searchers.
 * Pure functions only: no Context, no I/O.
 */

/** Collapse every whitespace run to one space and trim. */
export function collapse(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

/** Lowercase for matching; CJK is unchanged by this. */
export function lower(text) {
  return String(text ?? '').toLowerCase()
}

/** Split a raw user query into its searchable parts. */
export function parseQuery(raw) {
  const text = collapse(raw)
  const terms = text.split(' ').filter(Boolean)
  return {
    text,
    lower: lower(text),
    lowerTerms: [...new Set(terms.map(term => lower(term)))],
    empty: text.length === 0,
  }
}

/** Count non-overlapping occurrences without an unbounded scan. */
export function countOccurrences(haystack, needle, cap = 40) {
  if (needle.length === 0) return 0
  let count = 0
  let from = 0
  while (count < cap) {
    const at = haystack.indexOf(needle, from)
    if (at < 0) break
    count += 1
    from = at + needle.length
  }
  return count
}

/** Every match range in the original text, bounded. */
export function findRanges(haystackLower, needleLower, limit = 32) {
  const ranges = []
  if (needleLower.length === 0) return ranges
  let from = 0
  while (ranges.length < limit) {
    const at = haystackLower.indexOf(needleLower, from)
    if (at < 0) break
    ranges.push([at, at + needleLower.length])
    from = at + Math.max(1, needleLower.length)
  }
  return ranges
}

/** Keep a window of text inside a surrogate pair. */
function safeIndex(text, index, direction) {
  let at = Math.max(0, Math.min(text.length, index))
  if (direction < 0 && at > 0 && at < text.length) {
    const code = text.charCodeAt(at)
    if (code >= 0xdc00 && code <= 0xdfff) at -= 1
  }
  if (direction > 0 && at > 0 && at < text.length) {
    const code = text.charCodeAt(at - 1)
    if (code >= 0xd800 && code <= 0xdbff) at += 1
  }
  return at
}

/**
 * Build a snippet around the first match, returning offsets relative to the
 * returned string so a renderer highlights without re-searching.
 */
export function buildSnippet(text, ranges, options = {}) {
  const before = options.before ?? 46
  const after = options.after ?? 170
  if (!text) return { text: '', ranges: [] }
  if (ranges.length === 0) {
    const to = safeIndex(text, after + before, 1)
    return { text: text.slice(0, to) + (to < text.length ? '…' : ''), ranges: [] }
  }
  const [start, end] = ranges[0]
  const from = safeIndex(text, start - before, -1)
  const to = safeIndex(text, end + after, 1)
  const prefix = from > 0 ? '…' : ''
  const body = text.slice(from, to)
  const offset = from - prefix.length
  const inner = []
  for (const [a, b] of ranges) {
    if (b <= from || a >= to) continue
    inner.push([Math.max(prefix.length, a - offset), Math.min(prefix.length + body.length, b - offset)])
  }
  return { text: prefix + body + (to < text.length ? '…' : ''), ranges: inner }
}

/**
 * Score one document against a parsed query.
 * A literal phrase hit dominates; otherwise the terms must all appear.
 */
export function scoreText(haystackLower, query) {
  if (query.lower.length === 0) return { score: 0, hits: 0 }
  const phraseHits = countOccurrences(haystackLower, query.lower)
  if (phraseHits > 0) {
    const hits = phraseHits
    return { score: 100 + Math.min(60, hits * 12), hits }
  }
  let score = 0
  let matched = 0
  for (const term of query.lowerTerms) {
    const occurrences = countOccurrences(haystackLower, term)
    if (occurrences === 0) return { score: 0, hits: 0 }
    matched += 1
    score += 24 + Math.min(12, occurrences * 3)
  }
  if (matched === 0) return { score: 0, hits: 0 }
  return { score: Math.min(95, score), hits: matched }
}

/** Light recency nudge so equal scores prefer fresher content. */
export function recencyBonus(time, now = Date.now()) {
  if (typeof time !== 'number' || !Number.isFinite(time)) return 0
  const days = Math.max(0, (now - time) / 86_400_000)
  return Math.max(0, 24 - days) / 8
}
