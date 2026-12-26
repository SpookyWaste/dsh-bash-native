/**
 * Windows prompt-marker readiness for terminals opened through the sidebar terminal controller.
 *
 * `@deepseek-ai/dsh-terminal-panel` decides a send is ready when the foreground process group is the
 * shell itself or waits on terminal input. The Windows subprocess provider cannot observe a foreground
 * group: it reports the shell's pid for every process, and its stdin-wait probe is always false
 * (`WindowsProcessInspector`), so the panel sees "shell at its prompt" after any `promptSilenceMs`
 * (300 ms by default) of quiet. A program such as `ssh` that waits for the remote command's output
 * therefore looks ready before that output arrives, and a send settles with an empty result.
 *
 * The tap in this module makes readiness follow the local shell's prompt instead:
 *
 * - every write to a tapped terminal clears the terminal's prompt state;
 * - output containing the private marker from `prompt-marker.ts` marks the terminal at its prompt;
 * - an Agent terminal whose shell has shown a marker reports a foreground group that is not the shell
 *   until the marker returns, so the panel waits for output silence (`idleSilenceMs`) instead of
 *   trusting the pseudo group while a foreground program is running.
 *
 * A terminal whose shell never emits the marker keeps the harness's behavior by default: the wrapper
 * changes readiness only after the first marker has been observed for that terminal. Callers that own the
 * shell profile can instead require the first prompt marker too, so panel startup does not finish while
 * the shell is still starting and before its first prompt exists.
 * @module dsh-bash-native/terminal-readiness
 */
/** The subprocess service slice the tap wraps. */
export interface PromptTapService {
    spawnTerminal?(spec: unknown): Promise<unknown>;
}
/** The service source the tap reads the subprocess service from. */
export interface PromptTapContext {
    get(name: string): unknown;
}
/** One installed prompt tap. */
export interface PromptTapInstallation {
    /** Whether new terminal handles are tapped. */
    readonly active: boolean;
    /** Why the tap is inactive; `''` when active. */
    readonly reason: string;
    /** Restore the subprocess provider and stop tapping new handles. */
    dispose(): void;
}
/** One observed foreground process group, as the terminal controller exposes it. */
export interface ForegroundLike {
    readonly processGroupId: number;
    readonly inputWaiting: boolean;
}
/** The Agent-terminal slice the panel drives. */
export interface AgentTerminalLike {
    readonly pid: number;
    inspectForeground(): Promise<ForegroundLike | undefined>;
}
/** The terminal-controller slice the readiness wrapper decorates. */
export interface TerminalControllerLike {
    openForAgent?(agent: unknown, request: unknown, signal: AbortSignal): Promise<AgentTerminalLike>;
}
/** One installed controller wrapper. */
export interface TerminalControllerWrap {
    /** Whether the controller is being wrapped. */
    readonly active: boolean;
    /** Why the wrapper is inactive; `''` when active. */
    readonly reason: string;
    /** Restore the controller's original `openForAgent`. */
    dispose(): void;
}
/**
 * Install prompt tracking on the host's subprocess provider.
 * @param ctx - the context carrying the subprocess service.
 * @param options - `platform` overrides `process.platform` for tests.
 * @returns the installation, including its restore action.
 */
export declare function installTerminalPromptTap(ctx: PromptTapContext, options?: {
    readonly platform?: NodeJS.Platform;
}): PromptTapInstallation;
/**
 * Decorate one Agent terminal so an unmarked foreground is not mistaken for the shell at its prompt.
 * @param terminal - the terminal handle the panel's backend received.
 * @param options - `requirePrompt` makes the marker mandatory before the first prompt too.
 * @returns the same handle with its foreground projection replaced.
 */
export declare function decorateAgentTerminal<T extends AgentTerminalLike>(terminal: T, options?: {
    readonly requirePrompt?: boolean;
}): T;
/**
 * Wrap the terminal controller's Agent-terminal opening with prompt-marker readiness.
 * @param controller - the host terminal controller.
 * @param options - `platform` overrides `process.platform` for tests.
 *   `requirePrompt` requires the marker before the first prompt as well; a function is read for each
 *   opened terminal so a controller whose shell profile changes stops requiring the marker.
 * @returns the wrapper, including its restore action.
 */
export declare function wrapTerminalController(controller: TerminalControllerLike, options?: {
    readonly platform?: NodeJS.Platform;
    readonly requirePrompt?: boolean | (() => boolean);
}): TerminalControllerWrap;
