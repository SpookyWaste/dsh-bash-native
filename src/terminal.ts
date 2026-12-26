/**
 * The visible persistent-terminal component for `dsh-bash-native`.
 *
 * One Loader entry, independently switchable from the presets entry beside it in
 * `cordis.patch.yml` and off by default. It contributes a terminal stack over this bundle's own rubash
 * engine: the harness's terminal registry, the harness's sidebar terminal backend and its six
 * `terminal_*` tools, plus the two read-only tools for terminals the person opened. Every agent terminal
 * therefore opens as a sidebar tab the person can watch, take over and hand back, and a new sidebar
 * terminal starts this bundle's bash with the packaged toolchain on `PATH`.
 *
 * `mode` decides what the switch mounts:
 *
 * - `visible` — the sidebar stack. Requires a composition that mounts `terminalController` (Web and
 *   Desktop do) and a harness line that ships `@deepseek-ai/dsh-terminal-panel`.
 * - `legacy` — the pre-0.3 stack (`dsh-terminal-bash` plus the six tools) with no sidebar view. This is
 *   the fallback for single-agent surfaces and for a harness that predates the panel package.
 * - `compat` — no tools at all. Only the Windows desktop ConPTY bridge is installed, so the component can
 *   sit beside the harness's own Persistent terminals bundle and fix its `workspace-write` launches.
 * - `auto` (default) — `visible` when the composition mounts a terminal controller entry (even if its
 *   service is still activating) and the panel package resolves, `legacy` otherwise.
 *
 * The desktop bridge is installed only while this component is on, and only rewrites terminal spawns
 * that name the Windows ACL runner. One-shot `bash` calls go through `spawn()` and are never touched.
 *
 * In `visible` mode on Windows, the component also taps terminal output for the private prompt marker
 * the generated interactive startup file appends to `PROMPT_COMMAND`, and decorates the terminal
 * controller's Agent terminals so the panel's readiness check follows that marker instead of the
 * Windows provider's pseudo foreground group; see `terminal-readiness.ts`.
 *
 * The component is deliberately not a preset: a preset's rows belong to the realm its own group
 * declares, and the registry exposes no way to amend a registered definition. A separately switchable
 * component has to be a composition of its own — and it is mutually exclusive with the harness's own
 * `@deepseek-ai/dsh-experimental-terminal-bundle` in `visible`/`legacy` mode, because both register the
 * same six tool names globally.
 * @module dsh-bash-native/terminal
 */

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { SELF_ENTRY } from './entries.js'
import { installDesktopPtyBridge } from './desktop-pty.js'
import { hasHostPackage, importHostPlugin, importPluginUrl, type HostPluginModule } from './host-packages.js'
import { installTerminalPromptTap, wrapTerminalController, type TerminalControllerLike } from './terminal-readiness.js'

/** Plugin name, as the Loader tree and its diagnostics show it. */
export const name = 'bash-native-terminal'

/**
 * The bridge installs on the subprocess service at activation, and a Loader reload can mount this entry
 * while the service's provider is still reactivating; declaring the dependency makes the component wait
 * for the active provider instead of reading a transient `undefined` and failing startup.
 *
 * The executor this component mounts requires the sandbox, sandbox policy and system prompt services.
 * Waiting for them here keeps an early activation from mounting the executor while one of its services
 * is still pending, then reading a shell the executor has not registered yet.
 */
export const inject = ['subprocess', 'sandbox', 'sandboxPolicy', 'systemPrompt']

/** The sidebar stack's harness packages; all three come from the host installation. */
const PANEL_PACKAGE = '@deepseek-ai/dsh-terminal-panel'
const REGISTRY_PACKAGE = '@deepseek-ai/dsh-terminal'
const TOOL_PACKAGE = '@deepseek-ai/dsh-tool-terminal'
const LEGACY_BACKEND_PACKAGE = '@deepseek-ai/dsh-terminal-bash'
const CONTROLLER_PACKAGE = '@deepseek-ai/dsh-api-terminal-controller'

/**
 * The executor configuration this component mounts: confined, verified before it serves a shell, and
 * contributing no prompt section.
 *
 * The section an executor contributes is about a `bash` tool, while this component mounts the harness's
 * `terminal_*` tools; and a section registers in the mounting context's scope, so a root-plane component
 * would put it in the global layer every preset reads. The executor here exists to resolve the engine,
 * write the interactive rc file and hand the controller that shell profile, so it keeps the section off.
 */
const EXECUTOR_CONFIG = { confine: true, requireEngineOnLoad: true, promptSection: false } as const

/** How long one legacy terminal send may wait for readiness before it settles as a timeout. */
const SEND_TIMEOUT_MS = 300_000

/** The terminal registry backend type both stacks register and the six tools open. */
const BACKEND_TYPE = 'shell'

/** The `shell` isolate the executor and the legacy backend share. */
const SHELL_SCOPE = Symbol('bash-native-terminal-shell')

/** The `terminals` isolate the visible stack owns. */
const TERMINALS_SCOPE = Symbol('bash-native-terminal-terminals')

/** The name the sidebar shows for this bundle's shell in the new-terminal menu and tab title. */
const SHELL_NAME = 'Native Bash (Windows)'

/** The modes `mode` accepts. */
export type TerminalMode = 'auto' | 'visible' | 'legacy' | 'compat'

/** Registration switches of this component. */
export interface Config {
  /** Which stack to mount; see the module contract. */
  mode: TerminalMode
  /** Whether one `terminal_send` may be handed off to a background job and collected later. */
  runInBackground: boolean
  /**
   * Whether the sidebar's new-terminal shell profile is pointed at this bundle's bash.
   *
   * Only applies to `visible` mode: the terminal controller owns that profile, and this component sets it
   * only when the deployment has not configured one itself. User terminals and Agent terminals both use
   * it, so the sidebar shows the same bash and toolchain as the `bash` tool.
   */
  sidebarShell: boolean
  /** Whether the visible stack also registers the two read-only user-terminal tools. */
  readUserTerminals: boolean
  /**
   * Whether the Windows desktop ConPTY bridge is installed while this component is on.
   *
   * The bridge only changes how the sandbox runner is started for terminal sessions; it does not touch
   * one-shot `bash`, the sandbox policy or the ACL grants.
   */
  desktopPtyCompat: boolean
  /** Explicit console Node for the bridge; empty discovers the desktop runtime's own `node.exe`. */
  nodePath: string
}

export const Config: Schema<Config> = Schema.object({
  mode: Schema.union([Schema.const('auto'), Schema.const('visible'), Schema.const('legacy'), Schema.const('compat')]).default('auto'),
  runInBackground: Schema.boolean().default(true),
  sidebarShell: Schema.boolean().default(true),
  readUserTerminals: Schema.boolean().default(true),
  desktopPtyCompat: Schema.boolean().default(true),
  nodePath: Schema.string().default(''),
})

/** The engine facts the controller needs to open this bundle's shell. */
export interface EngineShell {
  /** Absolute engine path. */
  readonly path: string
  /** Interactive argv, including the generated rc file when one is needed. */
  readonly args: readonly string[]
}

/** The controller slice this component reads and, when allowed, configures. */
export interface ControllerLike extends TerminalControllerLike {
  /** Schemastery-resolved controller configuration; `shell` is the default profile. */
  config: { shell?: { path: string; name: string; args: string[] } | undefined }
}

/** The source of mounted services, narrowed for mode selection tests. */
export interface ServiceSource {
  /** Resolve one service by name. */
  get(name: string): unknown
}

/** One Loader entry, narrowed to the facts the mode choice reads. */
interface LoaderEntryLike {
  /** The entry's raw options; `name` is the package or local module the row mounts. */
  readonly options?: { readonly name?: string }
  /** Whether the entry, or an owning group, is switched off. */
  readonly disabled?: boolean
}

/** The Loader slice used to detect a terminal controller that is still activating. */
interface LoaderLike {
  /** Every entry in the Loader tree, including nested groups. */
  entries?(): Iterable<LoaderEntryLike>
}

/** One child to mount, in activation order. */
interface Child {
  /** The harness package, or this package's own entry. */
  readonly name: string
  /** The child's configuration. */
  readonly config?: unknown
}

/** One mounted child, held only for the cleanup this component's disposal runs. */
interface MountedChild {
  /** Unload the child and everything it registered. */
  dispose(): Promise<void>
}

/** What installing the sidebar shell profile did. */
export interface SidebarShellInstallation {
  /** Whether the profile was written. */
  readonly applied: boolean
  /** Why it was not written; `''` when applied. */
  readonly reason: string
  /** Restore the controller's previous state. */
  dispose(): void
}

/**
 * Whether this composition has a terminal controller to mount the visible stack over.
 *
 * The controller is a Loader entry whose fiber may still be activating while this entry runs. Reading only
 * the service would treat that transient absence as "no controller" and mount the legacy stack forever;
 * the Loader tree is the composition's own declaration of whether a controller is coming.
 * @param source - the context to read `terminalController` and `loader` from.
 * @returns whether the visible stack should wait for a controller.
 */
export function terminalControllerExpected(source: ServiceSource): boolean {
  if (source.get('terminalController') !== undefined) return true
  const loader = source.get('loader') as LoaderLike | undefined
  if (loader === undefined || typeof loader.entries !== 'function') return false
  for (const entry of loader.entries()) {
    if (entry.options?.name !== CONTROLLER_PACKAGE) continue
    let disabled = false
    try {
      disabled = entry.disabled === true
    } catch {
      // A throwing `disabled` expression is a disabled entry for the Loader's own audit; skip it here too.
      disabled = true
    }
    if (!disabled) return true
  }
  return false
}

/**
 * Pick the stack a requested mode means on this host.
 * @param source - the context to read `terminalController` from.
 * @param requested - the configured mode.
 * @param expected - whether the composition declares a terminal controller, even if its service is still
 *   activating; defaults to the currently active service for direct callers.
 * @returns the concrete stack.
 * @throws when `visible` was asked for without a terminal controller, or for an unknown mode.
 */
export function chooseTerminalMode(
  source: ServiceSource,
  requested: TerminalMode,
  expected = source.get('terminalController') !== undefined,
): 'visible' | 'legacy' | 'compat' {
  if (requested === 'compat') return 'compat'
  if (requested === 'legacy') return 'legacy'
  if (requested === 'visible') {
    if (!expected) {
      throw new Error(
        'dsh-bash-native: the terminal component\'s mode "visible" needs a composition that mounts terminalController ' +
          '(Web and Desktop do); use mode "legacy" on a single-agent surface, or "auto".',
      )
    }
    return 'visible'
  }
  if (requested !== 'auto') throw new Error(`dsh-bash-native: unknown terminal mode ${JSON.stringify(requested)}`)
  return expected ? 'visible' : 'legacy'
}

/**
 * Read the engine path and interactive argv from the executor mounted on this scope.
 * @param scoped - the scope carrying the executor's `shell` service.
 * @returns the engine facts.
 * @throws when the executor is absent or reports no engine.
 */
export function readEngineShell(scoped: Context): EngineShell {
  const shell = scoped.get('shell') as { enginePath?: unknown; engineArgs?: unknown } | undefined
  if (shell === undefined) throw new Error('dsh-bash-native: the executor did not register a shell on the component\'s scope')
  if (typeof shell.enginePath !== 'string' || shell.enginePath.length === 0) {
    throw new Error('dsh-bash-native: the executor resolved no engine path, so the terminal component cannot name a shell')
  }
  const args = shell.engineArgs
  if (!Array.isArray(args) || args.some(argument => typeof argument !== 'string')) {
    throw new Error('dsh-bash-native: the executor reported no interactive argv, so the terminal component cannot start its shell')
  }
  return { path: shell.enginePath, args: [...args] }
}

/**
 * Point the terminal controller's default shell profile at this bundle's engine, unless the deployment
 * already configured one.
 *
 * The profile is what both the sidebar's new-terminal menu and an Agent terminal without a preferred
 * shell resolve, so writing it here is what makes the sidebar show native bash. A deployment that set
 * `shell` on the controller row keeps its choice.
 * @param controller - the terminal controller service.
 * @param engine - the engine path and interactive argv.
 * @returns the installation, including the restore action.
 */
export function configureSidebarShell(controller: ControllerLike, engine: EngineShell): SidebarShellInstallation {
  const config = controller.config
  if (config === undefined) {
    return { applied: false, reason: 'the terminal controller exposes no configuration object', dispose: () => undefined }
  }
  if (config.shell !== undefined) {
    return { applied: false, reason: 'the terminal controller already configures a shell', dispose: () => undefined }
  }
  const shell = sidebarShellProfile(engine)
  try {
    config.shell = shell
  } catch (error) {
    return { applied: false, reason: messageOf(error), dispose: () => undefined }
  }
  return {
    applied: true,
    reason: '',
    dispose: () => {
      if (config.shell !== undefined && sameShell(config.shell, shell)) config.shell = undefined
    },
  }
}

/**
 * The controller shell profile that points the sidebar at this bundle's engine.
 * @param engine - the engine path and interactive argv.
 * @returns the profile, including the display name.
 */
function sidebarShellProfile(engine: EngineShell): { path: string; name: string; args: string[] } {
  return { path: engine.path, name: SHELL_NAME, args: [...engine.args] }
}

/**
 * The child that owns the controller's default shell profile while the controller service is active.
 *
 * Its `terminalController` dependency makes the profile wait for a controller that is still activating and
 * re-apply it after a controller reload. The parent's one-shot apply cannot do either: it must choose the
 * stack before the controller exists, and it stays active when the controller service is replaced.
 */
const SHELL_PROFILE_PLUGIN = {
  name: 'bash-native-terminal-shell-profile',
  inject: ['terminalController'],
  apply(scoped: Context, engine: EngineShell): void {
    const controller = scoped.get('terminalController') as ControllerLike
    const sidebar = configureSidebarShell(controller, engine)
    if (sidebar.applied) {
      scoped.effect(() => () => sidebar.dispose(), 'dsh-bash-native: sidebar shell profile')
      scoped.logger.info(`dsh-bash-native: sidebar terminals default to ${engine.path}`)
      return
    }
    scoped.logger.info(`dsh-bash-native: leaving the terminal controller shell unchanged (${sidebar.reason})`)
  },
}

/**
 * The child that waits for the terminal controller and installs prompt-marker readiness.
 *
 * The marker is mandatory from the first prompt while the controller resolves this bundle's shell profile,
 * because that profile's startup file emits it. A controller with another shell keeps the harness fallback
 * until a marker is actually seen. The parent mounts this beside the panel backend so the wrapper follows
 * the controller's activation and is removed with this component.
 */
const TERMINAL_READINESS_PLUGIN = {
  name: 'bash-native-terminal-readiness',
  inject: ['terminalController'],
  apply(scoped: Context, engine: EngineShell): void {
    if (process.platform !== 'win32') return
    const controller = scoped.get('terminalController') as ControllerLike | undefined
    if (controller === undefined) return
    const expected = sidebarShellProfile(engine)
    const wrapped = wrapTerminalController(controller, {
      requirePrompt: () => {
        const current = controller.config?.shell
        // The startup file emits the marker only when the interactive argv selects it.
        return current !== undefined && sameShell(current, expected) && expected.args.includes('--rcfile')
      },
    })
    if (!wrapped.active) {
      scoped.logger.warn(`dsh-bash-native: Windows terminal prompt readiness is unavailable (${wrapped.reason})`)
      return
    }
    scoped.effect(() => () => wrapped.dispose(), 'dsh-bash-native: Windows terminal prompt readiness')
    scoped.logger.info('dsh-bash-native: Windows terminal readiness follows the shell prompt marker')
  },
}

/**
 * Whether a controller shell profile is the one this component wrote.
 * @param current - the current profile.
 * @param ours - the profile this component installed.
 * @returns whether the two name the same executable, display name and argv.
 */
function sameShell(current: NonNullable<ControllerLike['config']['shell']>, ours: NonNullable<ControllerLike['config']['shell']>): boolean {
  return current.path === ours.path
    && current.name === ours.name
    && current.args.length === ours.args.length
    && current.args.every((argument, index) => argument === ours.args[index])
}

/**
 * Mount one child under a scope.
 * @param ctx - the component's context, used to locate harness packages.
 * @param scoped - the scope the child should register in.
 * @param child - the child to mount.
 * @returns the mounted child, whose disposal unloads it.
 * @throws when the package cannot be imported or the child does not activate.
 */
async function mountChild(ctx: Context, scoped: Context, child: Child): Promise<MountedChild> {
  const plugin: HostPluginModule = child.name === SELF_ENTRY
    ? await importPluginUrl(SELF_ENTRY, 'dsh-bash-native')
    : await importHostPlugin(ctx, child.name)
  const fiber = scoped.plugin(plugin as Parameters<typeof scoped.plugin>[0], child.config)
  await fiber
  return { dispose: () => fiber.dispose() }
}

/**
 * Mount the component's children, cleaning up every child already mounted on failure.
 * @param ctx - the component's context.
 * @param scoped - the scope the children register in.
 * @param children - the children, in activation order.
 * @returns the mounted children.
 * @throws when a child cannot be imported or does not activate, after unloading the earlier ones.
 */
async function mountChildren(ctx: Context, scoped: Context, children: readonly Child[]): Promise<MountedChild[]> {
  const mounted: MountedChild[] = []
  try {
    for (const child of children) mounted.push(await mountChild(ctx, scoped, child))
    return mounted
  } catch (error) {
    for (const child of mounted.reverse()) await child.dispose().catch(() => undefined)
    throw error
  }
}

/**
 * Turn a child-mount failure into the actionable message this component owes its user.
 * @param error - the failure.
 * @param mode - the stack that was being mounted.
 * @returns the error to throw.
 */
function explainMountFailure(error: unknown, mode: 'visible' | 'legacy' | 'compat'): Error {
  const message = messageOf(error)
  if (/already registered|Duplicate registration|duplicate tool/iu.test(message) && /terminal_/u.test(message)) {
    return new Error(
      'dsh-bash-native: the terminal component cannot register the six terminal_* tool names because another component already ' +
        'owns them. The harness\'s Persistent terminals bundle (@deepseek-ai/dsh-experimental-terminal-bundle) registers the same ' +
        'names; turn one of them off. To fix that bundle\'s workspace-write launches instead, set this component\'s mode to "compat".',
      { cause: error },
    )
  }
  if (isMissingModule(error)) {
    return new Error(
      `dsh-bash-native: the terminal component (mode "${mode}") could not load a harness package: ${message}. ` +
        'The visible stack needs @deepseek-ai/dsh-terminal-panel, @deepseek-ai/dsh-terminal and @deepseek-ai/dsh-tool-terminal ' +
        'from the same harness line that runs this profile. Update DSH, use mode "legacy" on a line that predates the panel ' +
        'package, or leave the component off.',
      { cause: error },
    )
  }
  return error instanceof Error ? error : new Error(message)
}

/**
 * Mount the component with the configured stack and, on Windows desktop, the ConPTY bridge.
 * @param ctx - the entry's host-plane context.
 * @param config - this component's registration switches.
 * @throws when the selected stack cannot be mounted, the requested mode is unavailable, or the
 *   component's own engine cannot be resolved.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const bridge = installDesktopPtyBridge(ctx, { enabled: config.desktopPtyCompat, nodePath: config.nodePath })
  const cleanup: Array<() => void> = [() => bridge.dispose()]
  const mounted: MountedChild[] = []
  let mountedMode: 'visible' | 'legacy' | 'compat' = 'compat'
  try {
    const chosen = chooseTerminalMode(ctx, config.mode, terminalControllerExpected(ctx))
    if (chosen === 'compat') {
      mountedMode = 'compat'
      if (!bridge.active) {
        throw new Error(
          `dsh-bash-native: the terminal component's mode "compat" only installs the Windows desktop ConPTY bridge, but the ` +
            `bridge is inactive here (${bridge.reason}). Enable mode "auto" or "visible" to mount a terminal stack, or leave the ` +
            'component off.',
        )
      }
      ctx.logger.info('dsh-bash-native: terminal component mounted in compat-only mode (ConPTY bridge, no tools)')
    } else {
      let mode = chosen
      if (mode === 'visible' && !hasHostPackage(ctx, PANEL_PACKAGE)) {
        if (config.mode === 'visible') {
          throw new Error(
            'dsh-bash-native: the terminal component\'s mode "visible" needs @deepseek-ai/dsh-terminal-panel, which this harness ' +
              'installation does not carry. Update DSH, use mode "legacy", or set mode "auto".',
          )
        }
        ctx.logger.warn(
          'dsh-bash-native: this harness line does not ship @deepseek-ai/dsh-terminal-panel, so the component is mounting the ' +
            'registry-only terminal instead of the sidebar stack. Update DSH for visible terminals, or set mode "legacy" to make ' +
            'the choice explicit.',
        )
        mode = 'legacy'
      }
      mountedMode = mode
      const shellScope = ctx.isolate('shell', SHELL_SCOPE)
      mounted.push(await mountChild(ctx, shellScope, { name: SELF_ENTRY, config: EXECUTOR_CONFIG }))
      const engine = readEngineShell(shellScope)
      if (mode === 'visible') {
        if (process.platform === 'win32') {
          const tap = installTerminalPromptTap(ctx)
          if (tap.active) cleanup.push(() => tap.dispose())
          else ctx.logger.warn(
            `dsh-bash-native: the Windows terminal prompt tap is inactive (${tap.reason}); terminal sends keep the harness readiness`,
          )
        }
        if (config.sidebarShell) {
          // The child waits for terminalController, so a controller that is still activating at this point
          // is not treated as absent. The controller's default shell profile is what the sidebar's
          // new-terminal menu and an Agent terminal without a preferred shell resolve, so the child owns it
          // for exactly one controller activation.
          const profile = shellScope.plugin(SHELL_PROFILE_PLUGIN, engine)
          mounted.push({ dispose: () => profile.dispose() })
        }
        const terminalsScope = shellScope.isolate('terminals', TERMINALS_SCOPE)
        mounted.push(...await mountChildren(ctx, terminalsScope, [{ name: REGISTRY_PACKAGE }]))
        // The wrapper waits for the controller and follows its reloads; it must be in place before the
        // panel's backend opens an Agent terminal, because a send reads the decorated handle once.
        const readiness = terminalsScope.plugin(TERMINAL_READINESS_PLUGIN, engine)
        await readiness
        mounted.push({ dispose: () => readiness.dispose() })
        mounted.push(...await mountChildren(ctx, terminalsScope, [
          { name: PANEL_PACKAGE, config: { preferredShells: [], readUserTerminals: config.readUserTerminals } },
          { name: TOOL_PACKAGE, config: { enableRunInBackground: config.runInBackground } },
        ]))
        ctx.logger.info('dsh-bash-native: visible terminal mounted (sidebar tabs, user hand-back, native bash profile)')
      } else {
        mounted.push(...await mountChildren(ctx, shellScope, [
          { name: REGISTRY_PACKAGE },
          {
            name: LEGACY_BACKEND_PACKAGE,
            config: {
              backendType: BACKEND_TYPE,
              shellDialect: 'bash',
              shellPath: engine.path,
              shellArgs: [...engine.args],
              timeoutMs: SEND_TIMEOUT_MS,
            },
          },
          { name: TOOL_PACKAGE, config: { enableRunInBackground: config.runInBackground } },
        ]))
        ctx.logger.info('dsh-bash-native: registry terminal mounted (no sidebar view on this harness line)')
      }
    }
    ctx.effect(() => () => {
      for (const child of [...mounted].reverse()) void child.dispose()
      for (const action of [...cleanup].reverse()) action()
    }, 'dsh-bash-native: terminal component children')
  } catch (error) {
    for (const child of mounted.reverse()) await child.dispose().catch(() => undefined)
    for (const action of cleanup.reverse()) action()
    throw explainMountFailure(error, mountedMode)
  }
}

/**
 * Whether a failure is Node reporting that a module could not be resolved at all.
 * @param error - the failure to inspect.
 * @returns whether it reports an unresolvable package or subpath.
 */
function isMissingModule(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  if (code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND' || code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') return true
  const message = error instanceof Error ? error.message : ''
  return /Cannot find (?:package|module)|is not defined by "exports"|cannot locate @deepseek-ai\//u.test(message)
}

/**
 * @param error - a failed step. @returns its message, for one diagnostic line.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
