/**
 * The Windows/Desktop ConPTY bridge for sandboxed terminal launches.
 *
 * Desktop Harness runs from a GUI-subsystem executable (`DeepSeek Harness.exe`). `dsh-sandbox-local`
 * starts its Windows ACL runner with `process.execPath`, so under ConPTY the runner is a GUI-subsystem
 * child: Windows does not give it standard handles, its `GetStdHandle(STD_INPUT_HANDLE)` returns null,
 * and the runner fails closed with exit 127 before the shell exists. The visible symptom is
 * `PTY shell exited during startup` for every terminal opened under `workspace-write`, while one-shot
 * commands (launched over pipes) and `danger-full-access` (no runner) keep working.
 *
 * This module installs a narrow correction on the subprocess service: when a terminal spawn's argv is
 * the ACL runner, it launches a shipped console-subsystem bridge with the desktop's own Node runtime
 * instead. The bridge passes the ConPTY handles to the same Electron runner with
 * `ELECTRON_RUN_AS_NODE=1` and inherited stdio, so confinement is unchanged and only the process that
 * starts the runner differs. `spawn()` — the path every one-shot `bash` call uses — is never wrapped.
 *
 * The correction is scoped to one component and off by default with that component; when the component
 * is disabled nothing here is loaded.
 * @module dsh-bash-native/desktop-pty
 */

import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'

/** The argv shape the correction needs to read and replace. */
export interface DesktopPtySpawnSpec {
  /** Program and arguments the subprocess provider will start. */
  readonly argv: readonly string[]
  /** Extra fields the provider owns; spread through unchanged. */
  readonly [key: string]: unknown
}

/** The launch the bridge will perform, for one terminal spawn. */
export interface DesktopPtyBridgePlan {
  /** Console-subsystem Node runtime that receives the ConPTY handles. */
  readonly node: string
  /** Shipped bridge module the console runtime executes. */
  readonly bridge: string
  /** Replacement argv: the bridge, then the original Electron runner invocation. */
  readonly argv: readonly string[]
}

/** Inputs of the pure bridge decision, injectable for tests. */
export interface DesktopPtyBridgeOptions {
  /** Host platform; defaults to `process.platform`. */
  readonly platform?: NodeJS.Platform
  /** Electron version string when the host is Electron; defaults to `process.versions.electron`. */
  readonly electron?: string
  /** Harness executable; defaults to `process.execPath`. */
  readonly execPath?: string
  /** Electron resources directory, whose runtime carries the console Node; defaults to `process.resourcesPath`. */
  readonly resourcesPath?: string
  /** Explicit console Node path from component configuration. */
  readonly nodePath?: string
  /** Bridge module path; defaults to the file compiled beside this module. */
  readonly bridgePath?: string
  /** File probe; defaults to `existsSync`. */
  readonly exists?: (path: string) => boolean
}

/** One installed correction, or a non-active reason that is useful in the component log. */
export interface DesktopPtyBridgeInstallation {
  /** Whether terminal spawns are being rewritten. */
  readonly active: boolean
  /** Why the correction is inactive; `''` when active. */
  readonly reason: string
  /** Remove the rewrite when the owning component disposes. */
  dispose(): void
}

/** The runner entry the Windows ACL sandbox starts: the only argv this module touches. */
const ACL_RUNNER = /[\\/]dsh-sandbox-windows-acl[\\/][^\\/]*[\\/]runner\.(?:js|ts)$/iu

/**
 * Whether an argv is the Windows ACL runner invocation.
 *
 * The runner is passed either as the second argument or after a source-mode `--import` pair, so the
 * first few arguments are inspected rather than one fixed position.
 * @param argv - the terminal spawn's argv.
 * @param platform - the host platform.
 * @returns whether the argv names the ACL runner.
 */
export function isWindowsAclRunnerArgv(argv: readonly string[], platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'win32' && argv.slice(1, 5).some(argument => ACL_RUNNER.test(argument))
}

/**
 * Candidate console Node runtimes for the desktop layout.
 * @param options - host paths and the configured override.
 * @returns candidates in preference order, without duplicates.
 */
function runtimeNodeCandidates(options: DesktopPtyBridgeOptions): readonly string[] {
  const execPath = options.execPath ?? process.execPath
  const resources = options.resourcesPath ?? (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const candidates = [
    options.nodePath ?? '',
    ...resources === undefined ? [] : [join(resources, 'runtime', 'primary-runtime', 'dependencies', 'node', 'bin', 'node.exe')],
    join(dirname(execPath), 'resources', 'runtime', 'primary-runtime', 'dependencies', 'node', 'bin', 'node.exe'),
    join(dirname(execPath), 'runtime', 'primary-runtime', 'dependencies', 'node', 'bin', 'node.exe'),
    join(dirname(execPath), 'resources', 'runtime', 'bin', 'node.exe'),
  ]
  return [...new Set(candidates.filter(candidate => candidate.length > 0))]
}

/**
 * Resolve the console-subsystem Node runtime the bridge runs on.
 * @param options - host paths and the configured override.
 * @returns the first existing candidate, or `undefined`.
 */
export function resolveConsoleNode(options: DesktopPtyBridgeOptions = {}): string | undefined {
  const exists = options.exists ?? existsSync
  return runtimeNodeCandidates(options).find(candidate => exists(candidate))
}

/**
 * The bridge module compiled beside this file.
 * @returns the absolute bridge path.
 */
function defaultBridgePath(): string {
  return fileURLToPath(new URL('./desktop-pty-bridge.js', import.meta.url))
}

/**
 * Decide whether one terminal spawn needs the bridge and build its replacement argv.
 *
 * The function is pure: it never starts a process and reads only the injected paths.
 * @param argv - the terminal spawn's argv.
 * @param options - host paths and the configured override.
 * @returns the bridge plan, or `undefined` when this spawn should be left alone.
 */
export function planDesktopPtyBridge(
  argv: readonly string[],
  options: DesktopPtyBridgeOptions = {},
): DesktopPtyBridgePlan | undefined {
  const platform = options.platform ?? process.platform
  const electron = options.electron ?? (process.versions as NodeJS.ProcessVersions & { electron?: string }).electron
  if (electron === undefined || electron.length === 0) return undefined
  if (!isWindowsAclRunnerArgv(argv, platform)) return undefined
  if (argv[0] === undefined || argv[0].length === 0) return undefined
  const node = resolveConsoleNode(options)
  if (node === undefined) return undefined
  const bridge = options.bridgePath ?? defaultBridgePath()
  const exists = options.exists ?? existsSync
  if (!exists(bridge)) return undefined
  return { node, bridge, argv: [node, bridge, argv[0], ...argv.slice(1)] }
}

/** One service slice the correction needs; the provider owns the rest of the contract. */
interface SpawnTerminalService {
  /** Start one terminal process. */
  spawnTerminal(spec: DesktopPtySpawnSpec): Promise<unknown>
}

/**
 * Install the ConPTY bridge on the host subprocess service.
 *
 * Inactive on every surface where the runner already is a console process (Web/CLI) and on non-Windows
 * hosts. A configured `nodePath` that does not exist is a load error rather than a silent skip, because
 * the operator asked for a specific runtime; auto-discovery failure only warns and leaves terminals on
 * their previous behavior.
 * @param ctx - the owning component's context.
 * @param settings - whether the correction is wanted and the configured Node override.
 * @returns the installation, whose `dispose` restores the provider.
 * @throws when the component is active on Windows Electron but the bridge artifact is missing, when an
 *   explicitly configured Node path cannot be resolved, or when no `subprocess` provider is active at
 *   activation. Callers must declare that dependency so a Loader reload cannot race its provider.
 */
export function installDesktopPtyBridge(
  ctx: Context,
  settings: { readonly enabled: boolean; readonly nodePath: string },
): DesktopPtyBridgeInstallation {
  const inactive = (reason: string): DesktopPtyBridgeInstallation => ({ active: false, reason, dispose: () => undefined })
  if (!settings.enabled) return inactive('disabled by configuration')
  const platform = process.platform
  const electron = (process.versions as NodeJS.ProcessVersions & { electron?: string }).electron
  if (platform !== 'win32') return inactive(`not Windows (${platform})`)
  if (electron === undefined || electron.length === 0) return inactive('not an Electron host')
  const options: DesktopPtyBridgeOptions = settings.nodePath.length > 0 ? { nodePath: settings.nodePath } : {}
  const node = resolveConsoleNode(options)
  if (node === undefined) {
    if (settings.nodePath.length > 0) {
      throw new Error(
        `dsh-bash-native: the terminal component's nodePath ${JSON.stringify(settings.nodePath)} does not exist. ` +
          'It must name the desktop runtime\'s console node.exe (resources/runtime/primary-runtime/dependencies/node/bin/node.exe) ' +
          'so the sandbox runner can receive ConPTY handles.',
      )
    }
    ctx.logger.warn(
      'dsh-bash-native: no console Node runtime was found for the Windows desktop ConPTY bridge; persistent terminals under ' +
        'workspace-write will keep failing with "PTY shell exited during startup". Set the terminal component\'s nodePath to the ' +
        'desktop runtime\'s node.exe.',
    )
    return inactive('no console Node runtime found')
  }
  const bridge = defaultBridgePath()
  if (!existsSync(bridge)) {
    throw new Error(
      `dsh-bash-native: the ConPTY bridge is missing at ${bridge}; the package is incomplete. Reinstall dsh-bash-native.`,
    )
  }
  const subprocess = ctx.get('subprocess') as unknown as SpawnTerminalService | undefined
  if (subprocess === undefined || typeof subprocess.spawnTerminal !== 'function') {
    throw new Error('dsh-bash-native: the ConPTY bridge needs the subprocess service, and this composition does not provide it.')
  }
  const service = subprocess
  const original = service.spawnTerminal
  const hadOwn = Object.prototype.hasOwnProperty.call(service, 'spawnTerminal')
  const planOptions: DesktopPtyBridgeOptions = { platform, electron, nodePath: node, bridgePath: bridge }
  const wrapped = function (spec: DesktopPtySpawnSpec): Promise<unknown> {
    const plan = planDesktopPtyBridge(spec.argv, planOptions)
    return plan === undefined ? original.call(service, spec) : original.call(service, { ...spec, argv: plan.argv })
  }
  service.spawnTerminal = wrapped as SpawnTerminalService['spawnTerminal']
  ctx.logger.info(`dsh-bash-native: Windows desktop ConPTY bridge active through ${node}`)
  let disposed = false
  return {
    active: true,
    reason: '',
    dispose: () => {
      if (disposed) return
      disposed = true
      if (service.spawnTerminal !== wrapped as SpawnTerminalService['spawnTerminal']) {
        ctx.logger.warn('dsh-bash-native: another provider replaced spawnTerminal after the ConPTY bridge; leaving it in place')
        return
      }
      if (hadOwn) service.spawnTerminal = original
      else delete (service as Partial<SpawnTerminalService>).spawnTerminal
    },
  }
}
