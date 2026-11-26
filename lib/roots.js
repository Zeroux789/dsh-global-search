/**
 * Where installed packages live, resolved without relying on shell-only
 * environment variables: the Host process launched by the Desktop app does not
 * inherit `DSH_PROFILE_DIR` or `DSH_INSTALL_DIR`.
 */
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** The harness home that owns sessions, caches, and profiles. */
export function dshHome() {
  const fromEnv = process.env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.length > 0) return fromEnv
  return join(homedir(), '.dsh')
}

/** `<...>/node_modules` of the running installation. */
function installRoots() {
  const roots = []
  const install = process.env.DSH_INSTALL_DIR
  if (typeof install === 'string' && install.length > 0) roots.push(dirname(dirname(install)))
  const resources = process.resourcesPath
    ?? (typeof process.execPath === 'string' ? join(dirname(process.execPath), 'resources') : undefined)
  if (typeof resources === 'string') {
    roots.push(join(resources, 'app.asar', 'dsh', 'node_modules'))
    roots.push(join(resources, 'app.asar', 'node_modules'))
    roots.push(join(resources, 'app', 'node_modules'))
  }
  roots.push(join(dirname(dirname(process.argv[1] ?? '')), 'node_modules'))
  return roots
}

/** `<...>/node_modules` of every profile. */
async function profileRoots() {
  const roots = []
  const explicit = process.env.DSH_PROFILE_DIR
  if (typeof explicit === 'string' && explicit.length > 0) roots.push(join(explicit, 'node_modules'))
  const profiles = join(dshHome(), 'profiles')
  let names = []
  try {
    names = await readdir(profiles)
  } catch {
    return roots
  }
  const active = process.env.DSH_PROFILE
  for (const name of names) {
    if (typeof active === 'string' && active.length > 0 && name !== active) continue
    roots.push(join(profiles, name, 'node_modules'))
  }
  return roots
}

/** Existing package roots, most specific first. */
export async function packageRoots() {
  const seen = new Set()
  for (const root of [...(await profileRoots()), ...installRoots()]) {
    if (typeof root !== 'string' || root.length === 0) continue
    if (!existsSync(root)) continue
    seen.add(root)
  }
  return [...seen]
}

/** Resolve one package directory by npm name across the roots. */
export function resolvePackageDir(roots, name) {
  const segments = String(name).split('/')
  for (const root of roots) {
    const candidate = join(root, ...segments)
    if (existsSync(join(candidate, 'package.json'))) return candidate
  }
  return undefined
}
