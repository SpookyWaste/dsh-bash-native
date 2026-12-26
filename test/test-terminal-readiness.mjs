// The Windows prompt-marker readiness spec.
//
// The harness's sidebar terminal backend decides a send is ready when the foreground process group is
// the shell. The Windows subprocess provider reports the shell pid for every process, so without this
// layer a program such as ssh is taken for a shell at its prompt and a send settles after 300 ms of
// silence, before the program has produced its output. This spec drives the tap and the Agent-terminal
// decorator with in-memory handles: a write clears readiness, a marker split across output chunks
// restores it, a shell that never emits the marker keeps the harness behavior, and an owned shell
// profile requires the first prompt marker so startup cannot finish before the shell is ready.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { spawnSync } from "node:child_process";
import { packageRoot } from "../lib/artifact.js";
import { PROMPT_MARKER } from "../lib/prompt-marker.js";
import { installTerminalPromptTap, wrapTerminalController } from "../lib/terminal-readiness.js";
import { rcFileContents } from "../lib/toolchain.js";

let passed = 0;
function pass(name) {
  passed += 1;
  console.log("PASS  " + name);
}

const MARKER = Buffer.from(PROMPT_MARKER, "utf8");
const ORIGINAL_FOREGROUND = { processGroupId: 4242, inputWaiting: false };
const NOT_READY = { processGroupId: -1, inputWaiting: false };

/** One provider handle whose output the test writes directly, as node-pty does. */
function handleOf(pid) {
  const settled = Promise.withResolvers();
  const output = new PassThrough();
  const written = [];
  const handle = {
    pid,
    output,
    write(data) {
      written.push(data);
      return Promise.resolve();
    },
    done: settled.promise,
  };
  return { handle, output, written, settle: (outcome) => settled.resolve(outcome) };
}

/** One Agent terminal over the handle, with the provider's Windows pseudo foreground. */
function terminalOf(pid) {
  return {
    pid,
    async inspectForeground() {
      return ORIGINAL_FOREGROUND;
    },
  };
}

// 1. The generated startup file appends the marker without discarding an inherited PROMPT_COMMAND.
{
  const contents = rcFileContents(["C:\\tools\\bin"], ";");
  assert.ok(contents.includes("PROMPT_COMMAND="));
  assert.match(contents, /PROMPT_COMMAND="\$\{PROMPT_COMMAND:\+\$PROMPT_COMMAND; \}printf '/);
  assert.match(contents, /\\033\]6973;dsh-bash-native-ready\\007/);
  pass("the startup file appends the private prompt marker to PROMPT_COMMAND");
}

// 2. The bundled engine actually emits the marker before its prompt when it reads that file.
if (process.platform === "win32") {
  const engine = join(packageRoot(), "engine", "win32-x64", "rubash.exe");
  if (!existsSync(engine)) {
    console.log("SKIP  the packaged rubash engine is not present, so the shell-side marker is not exercised here");
  } else {
    const root = mkdtempSync(join(tmpdir(), "dsh-bash-native-marker-"));
    try {
      const rc = join(root, "rc.sh");
      writeFileSync(rc, rcFileContents([], ";"));
      const result = spawnSync(engine, ["--noprofile", "--rcfile", rc, "-i"], {
        input: "exit\n",
        encoding: "utf8",
        windowsHide: true,
        timeout: 10_000,
      });
      if (result.error !== undefined) {
        console.log(`SKIP  this session cannot start the engine for the prompt-marker check (${result.error.code ?? result.error.message})`);
      } else {
        assert.ok(`${result.stdout}${result.stderr}`.includes(PROMPT_MARKER), `the interactive shell emitted the marker: ${JSON.stringify(`${result.stdout}${result.stderr}`)}`);
        pass("the engine emits the prompt marker from the generated startup file");
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
}

// 3. The tap and the Agent-terminal decorator turn marker state into Windows foreground readiness.
{
  const { handle, output, written, settle } = handleOf(4242);
  const service = {
    async spawnTerminal() {
      return handle;
    },
  };
  const originalSpawn = service.spawnTerminal;
  const terminal = terminalOf(4242);
  const controller = {
    async openForAgent() {
      return terminal;
    },
  };
  const originalOpen = controller.openForAgent;
  const tap = installTerminalPromptTap({ get: (name) => (name === "subprocess" ? service : undefined) }, { platform: "win32" });
  const wrap = wrapTerminalController(controller, { platform: "win32" });
  assert.equal(tap.active, true, "the tap replaces the Windows subprocess provider's spawnTerminal");
  assert.equal(wrap.active, true, "the wrapper replaces the terminal controller's openForAgent");
  assert.equal(service.spawnTerminal !== originalSpawn, true);
  assert.equal(controller.openForAgent !== originalOpen, true);

  const spawned = await service.spawnTerminal({ argv: [] });
  assert.equal(spawned, handle, "the tap returns the provider's handle unchanged");
  const decorated = await controller.openForAgent(null, {}, new AbortController().signal);
  assert.equal(decorated, terminal, "the controller wrapper decorates the handle in place");

  assert.deepEqual(await decorated.inspectForeground(), ORIGINAL_FOREGROUND, "a shell without a marker keeps the harness foreground facts");
  output.write(MARKER.subarray(0, 4));
  assert.deepEqual(await decorated.inspectForeground(), ORIGINAL_FOREGROUND, "a partial marker is not a prompt");
  output.write(MARKER.subarray(4));
  assert.deepEqual(await decorated.inspectForeground(), ORIGINAL_FOREGROUND, "the prompt marker restores shell readiness");

  await handle.write("echo one\r");
  assert.deepEqual(written, ["echo one\r"], "the tap forwards input unchanged");
  assert.deepEqual(await decorated.inspectForeground(), NOT_READY, "input clears prompt readiness");
  output.write(MARKER.subarray(0, MARKER.length - 1));
  assert.deepEqual(await decorated.inspectForeground(), NOT_READY, "the marker can arrive in two chunks");
  output.write(MARKER.subarray(MARKER.length - 1));
  assert.deepEqual(await decorated.inspectForeground(), ORIGINAL_FOREGROUND, "a split marker is recognized");

  settle({ exitCode: 0, signal: null });
  tap.dispose();
  wrap.dispose();
  assert.equal(service.spawnTerminal, originalSpawn, "disposal restores the provider method");
  assert.equal(controller.openForAgent, originalOpen, "disposal restores the controller method");
  pass("the tap clears readiness on input and recognizes split prompt markers");
}

// 4. An owned shell profile requires the first prompt marker; the default fallback stays unchanged.
{
  const { handle, output, settle } = handleOf(4243);
  const service = {
    async spawnTerminal() {
      return handle;
    },
  };
  const terminal = terminalOf(4243);
  const controller = {
    async openForAgent() {
      return terminal;
    },
  };
  const tap = installTerminalPromptTap({ get: (name) => (name === "subprocess" ? service : undefined) }, { platform: "win32" });
  const wrap = wrapTerminalController(controller, { platform: "win32", requirePrompt: true });
  await service.spawnTerminal({ argv: [] });
  const decorated = await controller.openForAgent(null, {}, new AbortController().signal);
  assert.deepEqual(await decorated.inspectForeground(), NOT_READY, "startup waits for the first prompt marker on an owned shell");
  output.write(MARKER.subarray(0, MARKER.length - 1));
  assert.deepEqual(await decorated.inspectForeground(), NOT_READY, "a partial first marker is not a prompt");
  output.write(MARKER.subarray(MARKER.length - 1));
  assert.deepEqual(await decorated.inspectForeground(), ORIGINAL_FOREGROUND, "the first complete marker completes startup");
  await handle.write("echo two\r");
  assert.deepEqual(await decorated.inspectForeground(), NOT_READY, "input after startup clears prompt readiness");
  output.write(MARKER);
  assert.deepEqual(await decorated.inspectForeground(), ORIGINAL_FOREGROUND, "the next prompt restores it");
  settle({ exitCode: 0, signal: null });
  tap.dispose();
  wrap.dispose();
  pass("an owned shell profile requires the first prompt marker before startup completes");
}

// 5. Terminals that share one provider pid still keep independent prompt readiness.
{
  const spawned = [];
  const service = {
    async spawnTerminal() {
      const next = handleOf(0);
      spawned.push(next);
      return next.handle;
    },
  };
  const controller = {
    async openForAgent() {
      const handle = await service.spawnTerminal({ argv: [] });
      return {
        pid: handle.pid,
        async inspectForeground() {
          return ORIGINAL_FOREGROUND;
        },
      };
    },
  };
  const tap = installTerminalPromptTap({ get: (name) => (name === "subprocess" ? service : undefined) }, { platform: "win32" });
  const wrap = wrapTerminalController(controller, { platform: "win32", requirePrompt: true });
  const first = await controller.openForAgent(null, {}, new AbortController().signal);
  const second = await controller.openForAgent(null, {}, new AbortController().signal);
  const [firstHandle, secondHandle] = spawned;
  assert.deepEqual(await first.inspectForeground(), NOT_READY, "the first terminal starts unready");
  assert.deepEqual(await second.inspectForeground(), NOT_READY, "the second terminal starts unready");
  firstHandle.output.write(MARKER);
  assert.deepEqual(await first.inspectForeground(), ORIGINAL_FOREGROUND, "the marker reaches the terminal that printed it");
  assert.deepEqual(await second.inspectForeground(), NOT_READY, "another terminal with the same pid stays unready");
  secondHandle.output.write(MARKER);
  assert.deepEqual(await second.inspectForeground(), ORIGINAL_FOREGROUND, "the second terminal becomes ready on its own marker");
  await firstHandle.handle.write("echo one\r");
  assert.deepEqual(await first.inspectForeground(), NOT_READY, "input clears only the terminal that received it");
  assert.deepEqual(await second.inspectForeground(), ORIGINAL_FOREGROUND, "the other terminal stays ready");
  firstHandle.settle({ exitCode: 0, signal: null });
  secondHandle.settle({ exitCode: 0, signal: null });
  tap.dispose();
  wrap.dispose();
  pass("terminals sharing one provider pid keep independent prompt readiness");
}

// 6. Non-Windows platforms and providers without the terminal methods are left alone.
{
  const service = { async spawnTerminal() { return undefined; } };
  const originalSpawn = service.spawnTerminal;
  const controller = { async openForAgent() { return undefined; } };
  const originalOpen = controller.openForAgent;
  const tap = installTerminalPromptTap({ get: (name) => (name === "subprocess" ? service : undefined) }, { platform: "linux" });
  const wrap = wrapTerminalController(controller, { platform: "linux" });
  assert.equal(tap.active, false);
  assert.equal(wrap.active, false);
  assert.equal(service.spawnTerminal, originalSpawn);
  assert.equal(controller.openForAgent, originalOpen);
  const noMethods = {};
  const noOpen = installTerminalPromptTap({ get: () => noMethods }, { platform: "win32" });
  const noController = wrapTerminalController({}, { platform: "win32" });
  assert.equal(noOpen.active, false);
  assert.equal(noController.active, false);
  pass("platform and capability gates leave unsupported hosts untouched");
}

console.log(`\n${passed} 项通过`);
