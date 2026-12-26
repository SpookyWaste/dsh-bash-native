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
import type { Context } from '@deepseek-ai/cordis';
import Schema from '@deepseek-ai/schemastery';
import { type TerminalControllerLike } from './terminal-readiness.js';
/** Plugin name, as the Loader tree and its diagnostics show it. */
export declare const name = "bash-native-terminal";
/**
 * The bridge installs on the subprocess service at activation, and a Loader reload can mount this entry
 * while the service's provider is still reactivating; declaring the dependency makes the component wait
 * for the active provider instead of reading a transient `undefined` and failing startup.
 *
 * The executor this component mounts requires the sandbox, sandbox policy and system prompt services.
 * Waiting for them here keeps an early activation from mounting the executor while one of its services
 * is still pending, then reading a shell the executor has not registered yet.
 */
export declare const inject: string[];
/** The modes `mode` accepts. */
export type TerminalMode = 'auto' | 'visible' | 'legacy' | 'compat';
/** Registration switches of this component. */
export interface Config {
    /** Which stack to mount; see the module contract. */
    mode: TerminalMode;
    /** Whether one `terminal_send` may be handed off to a background job and collected later. */
    runInBackground: boolean;
    /**
     * Whether the sidebar's new-terminal shell profile is pointed at this bundle's bash.
     *
     * Only applies to `visible` mode: the terminal controller owns that profile, and this component sets it
     * only when the deployment has not configured one itself. User terminals and Agent terminals both use
     * it, so the sidebar shows the same bash and toolchain as the `bash` tool.
     */
    sidebarShell: boolean;
    /** Whether the visible stack also registers the two read-only user-terminal tools. */
    readUserTerminals: boolean;
    /**
     * Whether the Windows desktop ConPTY bridge is installed while this component is on.
     *
     * The bridge only changes how the sandbox runner is started for terminal sessions; it does not touch
     * one-shot `bash`, the sandbox policy or the ACL grants.
     */
    desktopPtyCompat: boolean;
    /** Explicit console Node for the bridge; empty discovers the desktop runtime's own `node.exe`. */
    nodePath: string;
}
export declare const Config: Schema<Config>;
/** The engine facts the controller needs to open this bundle's shell. */
export interface EngineShell {
    /** Absolute engine path. */
    readonly path: string;
    /** Interactive argv, including the generated rc file when one is needed. */
    readonly args: readonly string[];
}
/** The controller slice this component reads and, when allowed, configures. */
export interface ControllerLike extends TerminalControllerLike {
    /** Schemastery-resolved controller configuration; `shell` is the default profile. */
    config: {
        shell?: {
            path: string;
            name: string;
            args: string[];
        } | undefined;
    };
}
/** The source of mounted services, narrowed for mode selection tests. */
export interface ServiceSource {
    /** Resolve one service by name. */
    get(name: string): unknown;
}
/** What installing the sidebar shell profile did. */
export interface SidebarShellInstallation {
    /** Whether the profile was written. */
    readonly applied: boolean;
    /** Why it was not written; `''` when applied. */
    readonly reason: string;
    /** Restore the controller's previous state. */
    dispose(): void;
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
export declare function terminalControllerExpected(source: ServiceSource): boolean;
/**
 * Pick the stack a requested mode means on this host.
 * @param source - the context to read `terminalController` from.
 * @param requested - the configured mode.
 * @param expected - whether the composition declares a terminal controller, even if its service is still
 *   activating; defaults to the currently active service for direct callers.
 * @returns the concrete stack.
 * @throws when `visible` was asked for without a terminal controller, or for an unknown mode.
 */
export declare function chooseTerminalMode(source: ServiceSource, requested: TerminalMode, expected?: boolean): 'visible' | 'legacy' | 'compat';
/**
 * Read the engine path and interactive argv from the executor mounted on this scope.
 * @param scoped - the scope carrying the executor's `shell` service.
 * @returns the engine facts.
 * @throws when the executor is absent or reports no engine.
 */
export declare function readEngineShell(scoped: Context): EngineShell;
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
export declare function configureSidebarShell(controller: ControllerLike, engine: EngineShell): SidebarShellInstallation;
/**
 * Mount the component with the configured stack and, on Windows desktop, the ConPTY bridge.
 * @param ctx - the entry's host-plane context.
 * @param config - this component's registration switches.
 * @throws when the selected stack cannot be mounted, the requested mode is unavailable, or the
 *   component's own engine cannot be resolved.
 */
export declare function apply(ctx: Context, config: Config): Promise<void>;
