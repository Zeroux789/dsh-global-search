/**
 * Settings-surface text extracted from Client plugin bundles.
 *
 * Shipped Client packages keep `locale/*.json` for their manifest metadata
 * only; the real UI dictionary is compiled into the bundle and registered
 * through `ctx.locale.register(NS, { zh, en, ... })`. A settings page has no
 * Host-side enumeration API, so this module reads the dictionaries straight
 * out of the bundles of the packages that register settings slots.
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { collapse, lower } from './text.js'

const MAX_BUNDLE_BYTES = 4 * 1024 * 1024
const MAX_ITEMS_PER_PACKAGE = 420
const MAX_ITEMS_ROW_ONLY = 70
const MAX_TOTAL_ITEMS = 4000
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
/** A sentence-shaped value is a message, not an option label. */
const SENTENCE = /[。！？；…，,]|\.\.\.$|[;]$/
const ROW_LABEL_MAX = 20

/** A settings surface is a bundle that registers into a `settings.*` slot. */
const SETTINGS_SLOT = /(?:name|inject)\s*:\s*[`'"]settings\.|slots\.inject\(\s*[`'"]settings\./
/** A bundle that owns a settings PAGE rather than a single row inside one. */
const SETTINGS_PAGE = /settings\.(?:section|launcher|trigger)/

/** A dictionary pair: quoted or bare identifier key, quoted value. */
const PAIR = /(?:[`"']([A-Za-z][\w.\-]{1,60})[`"']|([A-Za-z_$][\w$]{1,60}))\s*:\s*[`"']([^`"'\n]{1,300})[`"']/g

/**
 * Slice the object literal assigned to `const zh = {...}` / `const zh={...}`.
 * Scanning one region instead of the whole bundle keeps code strings out.
 */
function localeRegion(text, lang) {
  const match = new RegExp(`(?:^|[^\\w$.])${lang}\\s*=\\s*\\{`, 'm').exec(text)
  if (match === null) return undefined
  const start = match.index + match[0].length - 1
  let depth = 0
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (char === '{') {
      depth += 1
      continue
    }
    if (char === '}') {
      depth -= 1
      if (depth === 0) return text.slice(start, index + 1)
      continue
    }
    if (char === '`' || char === '"' || char === "'") {
      const quote = char
      index += 1
      while (index < text.length && text[index] !== quote) {
        if (text[index] === '\\') index += 1
        index += 1
      }
    }
  }
  return undefined
}

/** `key -> text` pairs of one dictionary region. */
function pairsOf(region) {
  const out = new Map()
  if (region === undefined) return out
  PAIR.lastIndex = 0
  let match
  while ((match = PAIR.exec(region)) !== null) {
    const key = match[1] ?? match[2]
    const text = collapse(match[3])
    if (key === undefined || text.length === 0 || text.length > 200) continue
    if (!out.has(key)) out.set(key, text)
  }
  return out
}

/** Namespace a bundle registers its dictionary under. */
function namespaceOf(text, fallback) {
  const direct = /(?:const|let)\s+NS\s*=\s*[`"']([^`"']+)[`"']/.exec(text)
  if (direct !== null) return direct[1]
  const register = /locale\.register\(\s*[`"']([^`"']+)[`"']/.exec(text)
  if (register !== null) return register[1]
  return fallback
}

async function listPackages(roots) {
  const packages = []
  const seen = new Set()
  const push = (name, dir) => {
    if (seen.has(name)) return
    seen.add(name)
    packages.push({ name, dir })
  }
  for (const root of roots) {
    let entries = []
    try {
      entries = await readdir(root, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      if (!entry.name.startsWith('@')) {
        push(entry.name, join(root, entry.name))
        continue
      }
      let inner = []
      try {
        inner = await readdir(join(root, entry.name), { withFileTypes: true })
      } catch {
        continue
      }
      for (const child of inner) {
        if (child.isDirectory() || child.isSymbolicLink()) push(`${entry.name}/${child.name}`, join(root, entry.name, child.name))
      }
    }
  }
  return packages
}

/** Exports may be a condition object; resolve the first usable path. */
function exportPath(value) {
  if (typeof value === 'string') return value
  if (value === null || typeof value !== 'object') return undefined
  for (const key of ['default', 'import', 'browser', 'require', 'node']) {
    const nested = exportPath(value[key])
    if (nested !== undefined) return nested
  }
  return undefined
}

async function clientEntry(packageDir) {
  const manifestPath = join(packageDir, 'package.json')
  let manifest
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  } catch {
    return undefined
  }
  if (manifest?.dsh?.client === undefined) return undefined
  const exported = exportPath(manifest?.exports?.['./client'])
  if (typeof exported !== 'string') return undefined
  const path = join(packageDir, exported)
  try {
    const info = await stat(path)
    if (!info.isFile() || info.size > MAX_BUNDLE_BYTES) return undefined
  } catch {
    return undefined
  }
  return { path, name: manifest.name ?? packageDir, dir: packageDir, dsh: manifest.dsh }
}

/** Manifest metadata of one package, used as its settings-page entry. */
async function packageMeta(dir) {
  for (const locale of ['zh', 'en']) {
    try {
      const parsed = JSON.parse(await readFile(join(dir, 'locale', `${locale}.json`), 'utf8'))
      const meta = parsed?.meta
      if (meta && typeof meta.title === 'string') {
        return { title: meta.title, description: typeof meta.description === 'string' ? meta.description : '' }
      }
    } catch {
      // Try the next locale, then give up: metadata is optional.
    }
  }
  return undefined
}

/**
 * Build searchable settings-surface entries.
 * @param options.roots - `node_modules` roots whose packages are scanned.
 * @param options.logger - optional Cordis logger.
 */
export async function buildClientSettings(options) {
  const items = []
  const seenItems = new Set()
  const packages = await listPackages(options.roots ?? [])
  const scanned = []
  for (const entry of packages) {
    if (items.length >= MAX_TOTAL_ITEMS) break
    const client = await clientEntry(entry.dir)
    if (client === undefined) continue
    let text
    try {
      text = await readFile(client.path, 'utf8')
    } catch {
      continue
    }
    if (!SETTINGS_SLOT.test(text)) continue
    const ns = namespaceOf(text, client.name)
    const zh = pairsOf(localeRegion(text, 'zh'))
    const en = pairsOf(localeRegion(text, 'en'))
    const source = zh.size > 0 ? zh : en
    if (source.size === 0) continue
    // Packages that only add a row to the General page ship a whole UI
    // dictionary; keep their option-shaped labels instead of every message.
    const ownsPage = SETTINGS_PAGE.test(text) || /(^|\/)dsh-client-ui-settings(-|$)/.test(client.name)
    const rowLimit = ownsPage ? MAX_ITEMS_PER_PACKAGE : MAX_ITEMS_ROW_ONLY
    let added = 0
    const meta = await packageMeta(client.dir)
    if (meta !== undefined) {
      const pageId = `ui:${client.name}#meta`
      if (!seenItems.has(pageId)) {
        seenItems.add(pageId)
        items.push({
          kind: 'setting-ui',
          id: pageId,
          plugin: client.name,
          namespace: ns,
          key: '',
          title: meta.title,
          english: undefined,
          description: meta.description,
          disabled: false,
          fields: [
            { key: 'package', value: client.name },
            { key: 'namespace', value: ns },
            { key: 'kind', value: 'settings page' },
          ],
          body: meta.description,
          lowerTitle: lower(meta.title),
          lowerDescription: lower(`${meta.description} ${client.name} ${ns}`),
          lowerBody: lower(meta.description),
        })
        added += 1
      }
    }
    for (const [key, value] of source) {
      if (added >= rowLimit) break
      if (zh.size > 0 && !CJK.test(value)) continue
      if (!ownsPage && (value.length > ROW_LABEL_MAX || SENTENCE.test(value))) continue
      const id = `ui:${client.name}#${ns}.${key}`
      if (seenItems.has(id)) continue
      seenItems.add(id)
      const english = zh.size > 0 ? en.get(key) : undefined
      items.push({
        kind: 'setting-ui',
        id,
        plugin: client.name,
        namespace: ns,
        key,
        title: value,
        english,
        description: `${ns}.${key}`,
        disabled: false,
        fields: [
          { key: 'package', value: client.name },
          { key: 'namespace', value: ns },
          { key: 'key', value: key },
        ],
        body: english ?? '',
        lowerTitle: lower(`${value} ${key} ${ns}`),
        lowerDescription: lower(`${client.name} ${ns}.${key} ${english ?? ''}`),
        lowerBody: lower(english ?? ''),
      })
      added += 1
    }
    if (added > 0) scanned.push({ package: client.name, namespace: ns, zh: zh.size, en: en.size, added })
  }
  if (options.logger?.debug) {
    options.logger.debug('global-search: settings text from %d client packages (%d entries)', scanned.length, items.length)
  }
  return { items, packages: scanned.length, details: scanned }
}

/** Directories that hold installed packages for this profile. */
export function scopeDirectories({ profileDir, installDir }) {
  const dirs = []
  if (typeof installDir === 'string') dirs.push(dirname(installDir))
  if (typeof profileDir === 'string') dirs.push(join(profileDir, 'node_modules'))
  return dirs
}
