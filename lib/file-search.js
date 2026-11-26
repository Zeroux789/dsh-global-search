/**
 * Workspace file search: name matches plus literal content matches under every
 * registered workspace directory, bounded by a deadline so a keystroke never
 * waits on a huge tree.
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, extname, join, relative, resolve, sep } from 'node:path'
import { buildSnippet, collapse, findRanges, lower, parseQuery, scoreText } from './text.js'

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'target',
  '.next', '.nuxt', '.output', '.turbo', '.cache', '__pycache__', '.venv',
  'venv', '.idea', 'coverage', '.pnpm', 'vendor', '.gradle', '.mypy_cache',
])

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.tiff', '.psd',
  '.pdf', '.zip', '.gz', '.zst', '.zstd', '.7z', '.rar', '.tar', '.exe', '.dll',
  '.so', '.dylib', '.bin', '.wasm', '.class', '.jar', '.woff', '.woff2', '.ttf',
  '.otf', '.eot', '.mp3', '.mp4', '.mov', '.avi', '.mkv', '.wav', '.flac',
  '.sqlite', '.db', '.pyc', '.node', '.asar', '.lockb',
])

const MAX_ENTRIES = 20000
const MAX_FILE_BYTES = 384 * 1024
const MAX_FILES = 24
const MAX_LINES_PER_FILE = 3
const DEADLINE_MS = 1600

const CODE_EXT = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.rs', '.go', '.java',
  '.c', '.h', '.cc', '.cpp', '.hpp', '.cs', '.rb', '.php', '.swift', '.kt',
  '.sh', '.ps1', '.bat', '.sql', '.vue', '.svelte', '.lua', '.dart', '.m',
])
const DOC_EXT = new Set(['.md', '.mdx', '.txt', '.rst', '.adoc', '.org', '.tex'])
const CONFIG_EXT = new Set([
  '.json', '.jsonc', '.yaml', '.yml', '.toml', '.ini', '.env', '.conf',
  '.properties', '.xml', '.csv', '.lock', '.gitignore', '.editorconfig',
])

function fileKindOf(name) {
  const ext = extname(name).toLowerCase()
  if (CODE_EXT.has(ext)) return 'code'
  if (DOC_EXT.has(ext)) return 'doc'
  if (CONFIG_EXT.has(ext)) return 'config'
  return undefined
}

function isBinaryExtension(name) {
  return BINARY_EXTENSIONS.has(extname(name).toLowerCase())
}

/** Sniff for NUL bytes in the head of a candidate text file. */
function looksBinary(buffer) {
  const limit = Math.min(buffer.length, 4096)
  for (let index = 0; index < limit; index += 1) {
    if (buffer[index] === 0) return true
  }
  return false
}

async function walkFiles(root, visit, state) {
  const stack = [{ dir: root, depth: 0 }]
  while (stack.length > 0) {
    if (state.entries > MAX_ENTRIES || Date.now() > state.deadline) {
      state.truncated = true
      return
    }
    const current = stack.pop()
    let entries
    try {
      entries = await readdir(current.dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (state.entries > MAX_ENTRIES || Date.now() > state.deadline) {
        state.truncated = true
        return
      }
      const full = join(current.dir, entry.name)
      if (entry.isDirectory()) {
        if (current.depth >= 12) continue
        if (IGNORED_DIRS.has(entry.name)) continue
        if (entry.name.startsWith('.')) continue
        stack.push({ dir: full, depth: current.depth + 1 })
        continue
      }
      if (!entry.isFile()) continue
      state.entries += 1
      if (await visit(full, entry.name)) return
    }
  }
}

/**
 * Search every workspace root.
 * @param roots - `{ id, title, path }` workspace rows.
 * @param rawQuery - the user query.
 */
export async function searchFiles(roots, rawQuery, options = {}) {
  const query = parseQuery(rawQuery)
  if (query.empty) return { files: [], truncated: false, scanned: 0 }
  // Case folding only matters when the needle itself has ASCII letters; a
  // pure-CJK query can match the raw text and skip a full lowercase copy.
  const foldCase = /[a-z]/i.test(query.lower)
  const results = []
  const state = { entries: 0, deadline: Date.now() + (options.deadlineMs ?? DEADLINE_MS), truncated: false }
  const filters = options.filters ?? {}
  const wantedKinds = Array.isArray(filters.fileKinds) && filters.fileKinds.length > 0
    ? new Set(filters.fileKinds)
    : undefined
  const since = Number.isFinite(filters.sinceMs) ? Number(filters.sinceMs) : undefined
  const until = Number.isFinite(filters.untilMs) ? Number(filters.untilMs) : undefined
  for (const root of roots) {
    if (filters.workspaceId !== undefined && root.id !== filters.workspaceId) continue
    if (typeof root.path !== 'string' || root.path.length === 0) continue
    if (results.length >= MAX_FILES) break
    try {
      const info = await stat(root.path)
      if (!info.isDirectory()) continue
    } catch {
      continue
    }
    await walkFiles(root.path, async (full, name) => {
      if (results.length >= MAX_FILES) return true
      if (wantedKinds !== undefined) {
        const kind = fileKindOf(name)
        if (kind === undefined || !wantedKinds.has(kind)) return false
      }
      let info
      try {
        info = await stat(full)
      } catch {
        return false
      }
      // A time range narrows files by modification time, the only clock a file
      // has.
      if (since !== undefined && info.mtimeMs < since) return false
      if (until !== undefined && info.mtimeMs > until) return false
      const pathLower = lower(full)
      const nameLower = lower(name)
      const pathScore = nameLower.includes(query.lower) ? 150 : scoreText(pathLower, query).score
      let bestContent
      let contentScore = 0
      if (!isBinaryExtension(name)) {
        try {
          if (info.size <= MAX_FILE_BYTES && info.size > 0) {
            const buffer = await readFile(full)
            if (!looksBinary(buffer)) {
              const text = buffer.toString('utf8')
              const scanned = scanContent(text, query, foldCase)
              if (scanned !== undefined) {
                bestContent = scanned
                contentScore = scanned.score
              }
            }
          }
        } catch {
          // Unreadable files are skipped; the rest of the tree still searches.
        }
      }
      const total = pathScore + contentScore
      if (total <= 0) return false
      const relPath = relative(root.path, full).split(sep).join('/')
      const snippet = bestContent
        ? buildSnippet(bestContent.line, bestContent.ranges, { before: 30, after: 150 })
        : { text: relPath, ranges: [] }
      results.push({
        kind: 'file',
        workspaceId: root.id,
        workspace: root.title,
        path: full,
        relPath,
        name,
        dir: relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '',
        line: bestContent?.lineNumber,
        matchIn: bestContent ? 'content' : 'path',
        matches: bestContent?.hits ?? 1,
        snippet: snippet.text,
        ranges: snippet.ranges,
        score: Math.round(total),
      })
      return false
    }, state)
  }
  results.sort((a, b) => b.score - a.score || a.relPath.localeCompare(b.relPath))
  return {
    files: results.slice(0, options.limit ?? MAX_FILES),
    truncated: state.truncated,
    scanned: state.entries,
  }
}

/** Find the best matching lines inside one file's text. */
function scanContent(text, query, foldCase) {
  const haystack = foldCase ? lower(text) : text
  const ranges = findRanges(haystack, query.lower, 64)
  let hits = ranges.length
  let anchor = ranges[0]
  if (anchor === undefined) {
    for (const term of query.lowerTerms) {
      const found = findRanges(haystack, term, 8)
      if (found.length === 0) continue
      hits += found.length
      anchor = found[0]
      break
    }
  }
  if (anchor === undefined) return undefined
  // Slice the containing line by offsets instead of splitting the whole file:
  // a 384 KB file would otherwise allocate thousands of line strings per scan.
  const lineStart = text.lastIndexOf('\n', anchor[0]) + 1
  const newline = text.indexOf('\n', anchor[0])
  const lineText = text.slice(lineStart, newline < 0 ? text.length : newline)
  let lineNumber = 1
  for (let at = text.indexOf('\n'); at >= 0 && at < lineStart; at = text.indexOf('\n', at + 1)) lineNumber += 1
  // Ranges come from the same collapsed string the snippet is cut from, so a
  // line with leading or repeated whitespace cannot shift the highlight.
  const collapsed = collapse(lineText)
  const lineLower = lower(collapsed)
  const lineRanges = findRanges(lineLower, query.lower, 8)
  const useRanges = lineRanges.length > 0
    ? lineRanges
    : query.lowerTerms.flatMap(term => findRanges(lineLower, term, 4)).sort((a, b) => a[0] - b[0])
  return {
    line: collapsed,
    lineNumber,
    ranges: useRanges,
    hits,
    score: 60 + Math.min(60, hits * 6),
  }
}

/** True when `target` resolves inside one of the workspace roots. */
export function isInsideRoots(roots, target) {
  const absolute = resolve(target)
  return roots.some((root) => {
    if (typeof root.path !== 'string' || root.path.length === 0) return false
    const base = resolve(root.path)
    return absolute === base || absolute.startsWith(base.endsWith(sep) ? base : `${base}${sep}`)
  })
}

/** Read a bounded preview of a file that lives inside one of the roots. */
export async function readPreview(roots, target, limit = 120_000) {
  const absolute = resolve(target)
  if (!isInsideRoots(roots, absolute)) return undefined
  if (isBinaryExtension(absolute)) return { path: absolute, binary: true, text: '' }
  try {
    const info = await stat(absolute)
    if (!info.isFile()) return undefined
    const buffer = await readFile(absolute)
    if (looksBinary(buffer)) return { path: absolute, binary: true, text: '' }
    const text = buffer.toString('utf8')
    const clipped = text.length > limit ? `${text.slice(0, limit)}\n…` : text
    return { path: absolute, binary: false, text: clipped, bytes: info.size, name: basename(absolute) }
  } catch {
    return undefined
  }
}
