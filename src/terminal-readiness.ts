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

import { AsyncLocalStorage } from 'node:async_hooks'
import { Buffer } from 'node:buffer'
import { PROMPT_MARKER } from './prompt-marker.js'

/** The marker encoded once for substring searches over output chunks. */
const MARKER_BYTES = Buffer.from(PROMPT_MARKER, 'utf8')

/** Prompt state for one terminal, keyed by the provider's top-level process id. */
interface PromptState {
  /** Whether the marker has been seen at least once, making marker readiness authoritative. */
  sawPrompt: boolean
  /** Whether the marker followed the latest input boundary. */
  promptReady: boolean
  /** The output tail kept to recognize a marker split across chunks. */
  tail: Buffer
}

/** Live terminal prompt states, shared by the output tap and the Agent-terminal decorator. */
const states = new Map<number, PromptState>()

/** Prompt state bound to the Agent-terminal object, independent of provider pids that can repeat. */
const terminalStates = new WeakMap<object, PromptState>()

/** The prompt state captured while one controller open creates its terminal. */
interface PromptOpenScope {
  state?: PromptState
}

/**
 * Correlate an open call with the provider terminal it creates. The Windows terminal provider can
 * report the same pid (including 0) for every ConPTY, so the Agent-terminal object cannot find its
 * state by pid alone when several terminals share one process id.
 */
const openScope = new AsyncLocalStorage<PromptOpenScope>()

/** The write side of the provider's terminal output stream. */
interface TerminalOutputStream {
  write(chunk: unknown, ...rest: unknown[]): boolean
}

/** One terminal handle as the tap reads it. */
interface TerminalHandleLike {
  readonly pid?: unknown
  readonly output?: unknown
  write?: (data: string) => unknown
  done?: unknown
}

/** The subprocess service slice the tap wraps. */
export interface PromptTapService {
  spawnTerminal?(spec: unknown): Promise<unknown>
}

/** The service source the tap reads the subprocess service from. */
export interface PromptTapContext {
  get(name: string): unknown
}

/** One installed prompt tap. */
export interface PromptTapInstallation {
  /** Whether new terminal handles are tapped. */
  readonly active: boolean
  /** Why the tap is inactive; `''` when active. */
  readonly reason: string
  /** Restore the subprocess provider and stop tapping new handles. */
  dispose(): void
}

/** One observed foreground process group, as the terminal controller exposes it. */
export interface ForegroundLike {
  readonly processGroupId: number
  readonly inputWaiting: boolean
}

/** The Agent-terminal slice the panel drives. */
export interface AgentTerminalLike {
  readonly pid: number
  inspectForeground(): Promise<ForegroundLike | undefined>
}

/** The terminal-controller slice the readiness wrapper decorates. */
export interface TerminalControllerLike {
  openForAgent?(agent: unknown, request: unknown, signal: AbortSignal): Promise<AgentTerminalLike>
}

/** One installed controller wrapper. */
export interface TerminalControllerWrap {
  /** Whether the controller is being wrapped. */
  readonly active: boolean
  /** Why the wrapper is inactive; `''` when active. */
  readonly reason: string
  /** Restore the controller's original `openForAgent`. */
  dispose(): void
}

/**
 * Scan one output chunk for the prompt marker, keeping a marker prefix split across chunks.
 * @param state - the terminal's prompt state.
 * @param chunk - one chunk the provider wrote to its output stream.
 */
function scanOutput(state: PromptState, chunk: unknown): void {
  let bytes: Buffer
  if (typeof chunk === 'string') bytes = Buffer.from(chunk, 'utf8')
  else if (chunk instanceof Uint8Array) bytes = Buffer.from(chunk)
  else return
  const data = state.tail.length === 0 ? bytes : Buffer.concat([state.tail, bytes])
  if (data.indexOf(MARKER_BYTES) !== -1) {
    state.sawPrompt = true
    state.promptReady = true
    state.tail = Buffer.alloc(0)
    return
  }
  const keep = MARKER_BYTES.length - 1
  state.tail = Buffer.from(keep === 0 || data.length <= keep ? data : data.subarray(data.length - keep))
}

/**
 * Attach prompt tracking to one provider terminal handle.
 *
 * The provider writes terminal output through `handle.output.write`; wrapping that method observes every
 * chunk without changing the stream's buffering or backpressure. Input writes are wrapped separately
 * because each one starts a new command line whose prompt has not been printed yet.
 * @param handle - the terminal handle returned by the subprocess provider.
 * @returns the terminal's prompt state, or undefined when the handle cannot be tapped.
 */
function attachPromptTap(handle: TerminalHandleLike): PromptState | undefined {
  if (typeof handle.pid !== 'number' || typeof handle.write !== 'function') return undefined
  const output = handle.output as TerminalOutputStream | undefined
  if (output === undefined || typeof output.write !== 'function') return undefined
  const pid = handle.pid
  const state: PromptState = { sawPrompt: false, promptReady: false, tail: Buffer.alloc(0) }
  states.set(pid, state)
  const outputWrite = output.write
  try {
    output.write = function (this: unknown, chunk: unknown, ...rest: unknown[]): boolean {
      scanOutput(state, chunk)
      return Reflect.apply(outputWrite, output, [chunk, ...rest]) as boolean
    } as TerminalOutputStream['write']
  } catch (_outputWriteFrozen) {
    // A provider that exposes a frozen stream cannot be tapped; its terminal keeps the harness behavior.
    states.delete(pid)
    return undefined
  }
  const inputWrite = handle.write
  try {
    handle.write = function (this: unknown, data: string): unknown {
      state.promptReady = false
      return Reflect.apply(inputWrite, handle, [data])
    }
  } catch (_inputWriteFrozen) {
    // Restore the output wrapper when the input half cannot be installed, so no half-tapped state stays.
    try {
      output.write = outputWrite
    } catch (_outputWriteRestoreFailed) {
      // The wrapper scans into a state no lookup can reach; leaving it installed is harmless.
    }
    states.delete(pid)
    return undefined
  }
  const done = handle.done
  if (done !== undefined && typeof (done as Promise<unknown>).then === 'function') {
    const remove = (): void => {
      if (states.get(pid) === state) states.delete(pid)
    }
    void (done as Promise<unknown>).then(remove, remove)
  }
  return state
}

/**
 * Install prompt tracking on the host's subprocess provider.
 * @param ctx - the context carrying the subprocess service.
 * @param options - `platform` overrides `process.platform` for tests.
 * @returns the installation, including its restore action.
 */
export function installTerminalPromptTap(
  ctx: PromptTapContext,
  options: { readonly platform?: NodeJS.Platform } = {},
): PromptTapInstallation {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32') {
    return { active: false, reason: `not Windows (${platform})`, dispose: () => undefined }
  }
  const service = ctx.get('subprocess') as PromptTapService | undefined
  if (service === undefined || typeof service.spawnTerminal !== 'function') {
    return { active: false, reason: 'the subprocess service provides no spawnTerminal', dispose: () => undefined }
  }
  const original = service.spawnTerminal
  const hadOwn = Object.prototype.hasOwnProperty.call(service, 'spawnTerminal')
  let disposed = false
  const wrapped = async function (spec: unknown): Promise<unknown> {
    const handle = await original.call(service, spec)
    if (!disposed) {
      const state = attachPromptTap(handle as TerminalHandleLike)
      const scope = openScope.getStore()
      if (state !== undefined && scope !== undefined && scope.state === undefined) scope.state = state
    }
    return handle
  }
  service.spawnTerminal = wrapped
  return {
    active: true,
    reason: '',
    dispose: () => {
      if (disposed) return
      disposed = true
      if (service.spawnTerminal !== wrapped) return
      if (hadOwn) service.spawnTerminal = original
      else delete service.spawnTerminal
    },
  }
}

/**
 * Decorate one Agent terminal so an unmarked foreground is not mistaken for the shell at its prompt.
 * @param terminal - the terminal handle the panel's backend received.
 * @param options - `requirePrompt` makes the marker mandatory before the first prompt too.
 * @returns the same handle with its foreground projection replaced.
 */
export function decorateAgentTerminal<T extends AgentTerminalLike>(
  terminal: T,
  options: { readonly requirePrompt?: boolean } = {},
): T {
  const requirePrompt = options.requirePrompt === true
  const original = terminal.inspectForeground.bind(terminal)
  terminal.inspectForeground = async (): Promise<ForegroundLike | undefined> => {
    const state = terminalStates.get(terminal) ?? states.get(terminal.pid)
    if (state === undefined || state.promptReady) return original()
    if (!state.sawPrompt && !requirePrompt) return original()
    // The harness's Windows pseudo group reports the shell pid for every foreground program. A group id
    // that cannot be the shell makes `waitsForInput` false without inventing a signal target: this
    // decorator is only handed to the panel backend, whose readiness check compares the id to `pid`.
    return { processGroupId: -1, inputWaiting: false }
  }
  return terminal
}

/**
 * Wrap the terminal controller's Agent-terminal opening with prompt-marker readiness.
 * @param controller - the host terminal controller.
 * @param options - `platform` overrides `process.platform` for tests.
 *   `requirePrompt` requires the marker before the first prompt as well; a function is read for each
 *   opened terminal so a controller whose shell profile changes stops requiring the marker.
 * @returns the wrapper, including its restore action.
 */
export function wrapTerminalController(
  controller: TerminalControllerLike,
  options: {
    readonly platform?: NodeJS.Platform
    readonly requirePrompt?: boolean | (() => boolean)
  } = {},
): TerminalControllerWrap {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32') {
    return { active: false, reason: `not Windows (${platform})`, dispose: () => undefined }
  }
  const original = controller.openForAgent
  if (typeof original !== 'function') {
    return { active: false, reason: 'the terminal controller exposes no openForAgent', dispose: () => undefined }
  }
  let disposed = false
  const wrapped = async function (agent: unknown, request: unknown, signal: AbortSignal): Promise<AgentTerminalLike> {
    const scope: PromptOpenScope = {}
    const terminal = await openScope.run(scope, () => original.call(controller, agent, request, signal))
    if (scope.state !== undefined) terminalStates.set(terminal, scope.state)
    const requirePrompt = typeof options.requirePrompt === 'function' ? options.requirePrompt() : options.requirePrompt === true
    return disposed ? terminal : decorateAgentTerminal(terminal, { requirePrompt })
  }
  controller.openForAgent = wrapped
  return {
    active: true,
    reason: '',
    dispose: () => {
      if (disposed) return
      disposed = true
      if (controller.openForAgent === wrapped) controller.openForAgent = original
    },
  }
}
