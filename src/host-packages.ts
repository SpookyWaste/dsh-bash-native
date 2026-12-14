/**
 * Locating and importing the harness packages a component mounts by name.
 *
 * A profile plugin cannot resolve `@deepseek-ai/dsh-*` by a bare specifier the way a harness-owned
 * package can: the harness installation may live in `app.asar`, outside the profile's `node_modules`,
 * and Node's resolver would fall through to an unrelated global copy (or nothing). A packaged desktop
 * answers from its own `app.asar` first; otherwise the launcher-owned package service answers the same
 * question its own rows are resolved with, then `DSH_INSTALL_DIR`; only on a plain Node host does the
 * ordinary module resolve remain, because on an Electron host that resolve can reach a global copy from
 * another harness line.
 *
 * Imports go through an absolute `file:` URL rather than a package name, because the path the service
 * returns is the authority: under Electron, `import()` reads it from `app.asar` like any other package
 * the harness loaded.
 * @module dsh-bash-native/host-packages
 */

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'

/** The package service the launcher mounts (the same one the shipped-preset reader uses). */
const PACKAGE_SERVICE = 'pluginPackages'

/** A Cordis plugin module's shape, either at the top level or under `default`. */
export interface HostPluginModule {
  /** The plugin's own name, as diagnostics show it. */
  readonly name?: string
  /** The plugin body. */
  readonly apply: (...args: never[]) => unknown
}

/** The slice of the launcher-owned package service this module uses. */
interface PackageLookup {
  /** The package owning a specifier, as the profile's runtime resolution answers it. */
  packageOf(specifier: string, parentURL: string): PackageDirectory | undefined
}

/** One package's location, in the two spellings the service has carried. */
interface PackageDirectory {
  /** Package root, when the service reports it directly. */
  readonly dir?: string
  /** `package.json` path, when the root has to be derived. */
  readonly manifestPath?: string
}

/**
 * A package's directory from a service answer.
 * @param found - the service's answer.
 * @returns the directory, or `undefined` when the answer named no location.
 */
function directoryOf(found: PackageDirectory | undefined): string | undefined {
  if (found === undefined) return undefined
  if (found.dir !== undefined && found.dir.length > 0) return found.dir
  if (found.manifestPath !== undefined && found.manifestPath.length > 0) return dirname(found.manifestPath)
  return undefined
}

/**
 * Locate a harness package directory.
 *
 * Order: the packaged desktop `app.asar` layout, the launcher package service, `DSH_INSTALL_DIR`, then —
 * only on a plain Node host — a module resolve. The packaged layout leads on Electron because it is the
 * one copy guaranteed to belong to the running harness line; the profile or a global install can carry a
 * different line. A service that throws is recorded and does not stop the non-packaged fallbacks.
 * @param ctx - the component's context.
 * @param specifier - the package name, e.g. `@deepseek-ai/dsh-terminal-panel`.
 * @param base - the resolution base; defaults to this module's URL.
 * @returns the package root.
 * @throws when every source fails, naming what each one answered.
 */
export function resolveHostPackageDir(ctx: Context, specifier: string, base: string = import.meta.url): string {
  const problems: string[] = []
  const segments = specifier.split('/')
  const electron = (process.versions as NodeJS.ProcessVersions & { electron?: string }).electron
  const desktopRoots = desktopPackageCandidates(segments)
  for (const candidate of desktopRoots) {
    if (existsSync(join(candidate, 'package.json'))) return candidate
  }
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  if (electron !== undefined && resources !== undefined && existsSync(join(resources, 'app.asar'))) {
    // The desktop is packaged, so app.asar is its complete harness installation. Falling through here
    // would let a profile or global copy from another line answer for the package, which is exactly the
    // skew this resolver exists to prevent; the component's caller turns this into the legacy fallback or
    // a clear "this DSH does not ship it" error.
    throw new Error(
      `dsh-bash-native: the packaged DSH installation at ${join(resources, 'app.asar')} does not carry ${specifier}. ` +
        'This component loads the terminal packages from the harness line that runs the profile, not from a global or profile copy.',
    )
  }
  const packages = ctx.get(PACKAGE_SERVICE) as PackageLookup | undefined
  try {
    const found = directoryOf(packages?.packageOf(specifier, base))
    if (found !== undefined) return found
    problems.push(packages === undefined ? `${PACKAGE_SERVICE} is not mounted` : `${PACKAGE_SERVICE}.packageOf found no ${specifier}`)
  } catch (error) {
    problems.push(`${PACKAGE_SERVICE}.packageOf threw: ${messageOf(error)}`)
  }

  const installed = process.env.DSH_INSTALL_DIR
  // DSH_INSTALL_DIR names `<node_modules>/@deepseek-ai/dsh`; the sibling package lives two levels up,
  // under the `node_modules` that already contains the scope directory.
  const candidates = installed === undefined || installed.length === 0 ? [] : [join(dirname(dirname(installed)), ...segments)]
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'package.json'))) return candidate
  }
  if (candidates.length > 0) problems.push(`no harness installation at ${candidates.join(', ')} carries ${specifier}`)

  if (electron === undefined) {
    try {
      return dirname(createRequire(base).resolve(`${specifier}/package.json`))
    } catch (error) {
      problems.push(`the module resolve could not resolve ${specifier}/package.json: ${messageOf(error)}`)
    }
  } else {
    problems.push('the plain module resolve is skipped on an Electron host so a global copy from another harness line cannot win')
  }
  throw new Error(`dsh-bash-native: cannot locate ${specifier} for this component: ${problems.join('; ')}`)
}

/**
 * The desktop installation layout under the Electron resources directory.
 * @param segments - the package name split into path segments.
 * @returns candidate package roots.
 */
function desktopPackageCandidates(segments: readonly string[]): readonly string[] {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  if (resources === undefined || resources.length === 0) return []
  return [join(resources, 'app.asar', 'dsh', 'node_modules', ...segments)]
}

/**
 * Import a harness package by name from the directory the host reports.
 * @param ctx - the component's context.
 * @param specifier - the package name.
 * @returns the module's plugin shape.
 * @throws when the package cannot be located, has no entry, or exports no `apply`.
 */
export async function importHostPlugin(ctx: Context, specifier: string): Promise<HostPluginModule> {
  const dir = resolveHostPackageDir(ctx, specifier)
  let entry = join(dir, 'lib', 'index.js')
  if (!existsSync(entry)) {
    let main = 'lib/index.js'
    try {
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { main?: unknown }
      if (typeof manifest.main === 'string' && manifest.main.length > 0) main = manifest.main
    } catch {
      // The package's manifest is the fallback's own input; without it the conventional entry below is
      // still tried, and the error names the package rather than the manifest.
    }
    entry = join(dir, main)
    if (!existsSync(entry)) {
      throw new Error(`dsh-bash-native: ${specifier} has no compiled entry at ${entry}; the installed package is incomplete.`)
    }
  }
  return importPluginUrl(pathToFileURL(entry).href, specifier)
}

/**
 * Import a plugin module from an absolute URL.
 * @param url - the entry's `file:` URL.
 * @param label - the package or entry name to use in diagnostics.
 * @returns the module's plugin shape.
 * @throws when the module cannot be imported or exposes no `apply`.
 */
export async function importPluginUrl(url: string, label: string = url): Promise<HostPluginModule> {
  let module: { default?: unknown; apply?: unknown }
  try {
    module = (await import(url)) as { default?: unknown; apply?: unknown }
  } catch (error) {
    throw new Error(`dsh-bash-native: cannot import ${label}: ${messageOf(error)}`, { cause: error })
  }
  const candidate = (typeof module.apply === 'function' ? module : module.default) as HostPluginModule | undefined
  if (candidate === undefined || typeof candidate.apply !== 'function') {
    throw new Error(`dsh-bash-native: "${label}" is not a Cordis plugin (it exports no apply function)`)
  }
  return candidate
}

/**
 * Whether a harness package can be located, without importing it.
 * @param ctx - the component's context.
 * @param specifier - the package name.
 * @returns whether the package root was found.
 */
export function hasHostPackage(ctx: Context, specifier: string): boolean {
  try {
    resolveHostPackageDir(ctx, specifier)
    return true
  } catch {
    // The caller only needs the answer; {@link resolveHostPackageDir} still throws its detailed message
    // when a caller actually imports the package.
    return false
  }
}

/**
 * @param error - a failed step. @returns its message, for one diagnostic line.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
