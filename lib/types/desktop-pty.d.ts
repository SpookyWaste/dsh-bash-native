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
import type { Context } from '@deepseek-ai/cordis';
/** The argv shape the correction needs to read and replace. */
export interface DesktopPtySpawnSpec {
    /** Program and arguments the subprocess provider will start. */
    readonly argv: readonly string[];
    /** Extra fields the provider owns; spread through unchanged. */
    readonly [key: string]: unknown;
}
/** The launch the bridge will perform, for one terminal spawn. */
export interface DesktopPtyBridgePlan {
    /** Console-subsystem Node runtime that receives the ConPTY handles. */
    readonly node: string;
    /** Shipped bridge module the console runtime executes. */
    readonly bridge: string;
    /** Replacement argv: the bridge, then the original Electron runner invocation. */
    readonly argv: readonly string[];
}
/** Inputs of the pure bridge decision, injectable for tests. */
export interface DesktopPtyBridgeOptions {
    /** Host platform; defaults to `process.platform`. */
    readonly platform?: NodeJS.Platform;
    /** Electron version string when the host is Electron; defaults to `process.versions.electron`. */
    readonly electron?: string;
    /** Harness executable; defaults to `process.execPath`. */
    readonly execPath?: string;
    /** Electron resources directory, whose runtime carries the console Node; defaults to `process.resourcesPath`. */
    readonly resourcesPath?: string;
    /** Explicit console Node path from component configuration. */
    readonly nodePath?: string;
    /** Bridge module path; defaults to the file compiled beside this module. */
    readonly bridgePath?: string;
    /** File probe; defaults to `existsSync`. */
    readonly exists?: (path: string) => boolean;
}
/** One installed correction, or a non-active reason that is useful in the component log. */
export interface DesktopPtyBridgeInstallation {
    /** Whether terminal spawns are being rewritten. */
    readonly active: boolean;
    /** Why the correction is inactive; `''` when active. */
    readonly reason: string;
    /** Remove the rewrite when the owning component disposes. */
    dispose(): void;
}
/**
 * Whether an argv is the Windows ACL runner invocation.
 *
 * The runner is passed either as the second argument or after a source-mode `--import` pair, so the
 * first few arguments are inspected rather than one fixed position.
 * @param argv - the terminal spawn's argv.
 * @param platform - the host platform.
 * @returns whether the argv names the ACL runner.
 */
export declare function isWindowsAclRunnerArgv(argv: readonly string[], platform?: NodeJS.Platform): boolean;
/**
 * Resolve the console-subsystem Node runtime the bridge runs on.
 * @param options - host paths and the configured override.
 * @returns the first existing candidate, or `undefined`.
 */
export declare function resolveConsoleNode(options?: DesktopPtyBridgeOptions): string | undefined;
/**
 * Decide whether one terminal spawn needs the bridge and build its replacement argv.
 *
 * The function is pure: it never starts a process and reads only the injected paths.
 * @param argv - the terminal spawn's argv.
 * @param options - host paths and the configured override.
 * @returns the bridge plan, or `undefined` when this spawn should be left alone.
 */
export declare function planDesktopPtyBridge(argv: readonly string[], options?: DesktopPtyBridgeOptions): DesktopPtyBridgePlan | undefined;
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
export declare function installDesktopPtyBridge(ctx: Context, settings: {
    readonly enabled: boolean;
    readonly nodePath: string;
}): DesktopPtyBridgeInstallation;
