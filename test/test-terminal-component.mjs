// The visible-terminal component's composition spec.
//
// With no terminal controller in the test composition, the component's default `auto` mode takes the
// legacy stack: this bundle's executor, the harness's terminal registry, its `dsh-terminal-bash` backend
// and its six `terminal_*` tools, in one isolated `shell` realm. What this spec pins is the part the
// patch file cannot show — that mounting the entry produces a registry carrying a `shell` backend and a
// runtime that receives all six tool names, and that disposal takes both away again — because a
// component that mounts without contributing them would present to the user as a switch that silently
// does nothing. The visible stack and the sidebar shell profile are decided without a PTY and are pinned
// as pure functions at the end of this file.
//
// It needs no PTY, so unlike `test-terminal-pty.mjs` it runs everywhere, a confined session included.
import assert from "node:assert/strict";
import { Context } from "@deepseek-ai/cordis";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import LocalSandboxProvider from "@deepseek-ai/dsh-sandbox-local";
import SandboxPolicy from "@deepseek-ai/dsh-sandbox-policy";
import SessionProjectionRegistry from "@deepseek-ai/dsh-session-projection";
import LocalSubprocessRuntime from "@deepseek-ai/dsh-subprocess-local";
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import ToolRuntime from "@deepseek-ai/dsh-tools";
import { TERMINAL_TOOL_NAMES } from "../lib/entries.js";
import { findEngine } from "../scripts/engine-harness.mjs";
import * as component from "../lib/terminal.js";
import { chooseTerminalMode, configureSidebarShell, terminalControllerExpected } from "../lib/terminal.js";

let passed = 0;
function pass(name) {
  passed += 1;
  console.log("PASS  " + name);
}

let PersistedSessionDataService = null;
try {
  PersistedSessionDataService = (await import("@deepseek-ai/dsh-session-data-persisted")).default;
} catch (_absentSessionData) {
  // DSH 0.4 added this provider; older harness lines do not ship it and their services do not inject it.
}

/** Let a fiber's registrations settle, the way the sibling integration specs do. */
const settle = (ms = 400) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Minimal working-directory service for compositions that never open a Terminal through it.
 *
 * The shipped terminal backend and terminal tool inject `ctx.workingDirectory`; the real provider also
 * needs a filesystem service, which these composition checks do not exercise.
 */
const WorkingDirectory = {
  name: "test-working-directory",
  apply(scoped) {
    scoped.provide("workingDirectory", {
      ensure: async () => process.cwd(),
      get: () => process.cwd(),
      host: () => undefined,
    });
  },
};

/**
 * Mount the component on a host plane that carries only a tool runtime.
 *
 * Everything else the children need (`sandboxPolicy`, `subprocess`, `workingDirectory`) is inherited
 * from the root scope in a real deployment, and the component must not depend on being handed any of
 * them here: the point of the isolate is that the component brings its own `shell`.
 * @returns the live context, the tool names the runtime accepted, and the fiber to dispose; or `null`
 *   when a child cannot be resolved in this checkout.
 */
async function compose() {
  const ctx = new Context();
  // The host plane this component is written against: the prompt service the tool runtime injects, and
  // the three services the PTY backend injects that a real deployment keeps on the root plane. Nothing
  // the component owns is provided here.
  if (PersistedSessionDataService !== null) ctx.plugin(PersistedSessionDataService);
  ctx.plugin(SessionProjectionRegistry);
  ctx.plugin(WorkingDirectory);
  ctx.plugin(SystemPrompt);
  ctx.plugin(ToolRuntime);
  ctx.plugin(LocalSubprocessRuntime);
  ctx.plugin(LocalSandboxProvider, { workspaceRoot: process.cwd() });
  ctx.plugin(SandboxPolicy, { mode: "workspace-write", workspaceRoot: process.cwd() });
  await settle();

  const tools = ctx.get("tools");
  assert.notEqual(tools, undefined, "the tool runtime is composed");
  const seen = [];
  const original = tools.register.bind(tools);
  tools.register = (definition) => {
    seen.push(definition.name);
    return original(definition);
  };

  try {
    const fiber = ctx.plugin(component, { runInBackground: true });
    await fiber;
    await settle();
    return { ctx, seen, fiber };
  } catch (error) {
    // A checkout whose install skipped one of the harness packages says so rather than failing as if the
    // component were broken; `test-terminal-pty.mjs` covers the same backend where those packages exist.
    const reason = error instanceof Error ? error.message : String(error);
    if (/Cannot find package|ERR_MODULE_NOT_FOUND/.test(reason)) {
      console.log(`SKIP  the interactive terminal component's children are not installed here: ${reason.split("\n")[0]}`);
      return null;
    }
    throw error;
  }
}

// Decide the mode and the sidebar shell profile without a controller or a PTY. These are the parts a
// Web/Desktop composition exercises; the mount below covers the fallback this checkout can run.
{
  assert.deepEqual(
    component.inject,
    ["subprocess", "sandbox", "sandboxPolicy", "systemPrompt"],
    "the component waits for the subprocess provider and the executor's services instead of racing their activation",
  );
  pass("the component declares the dependencies the desktop bridge and its executor install on");

  assert.equal(chooseTerminalMode({ get: () => undefined }, "auto"), "legacy", "auto falls back to the registry stack without a controller");
  assert.equal(chooseTerminalMode({ get: () => ({}) }, "auto"), "visible", "auto chooses the sidebar stack when the controller is present");
  assert.equal(chooseTerminalMode({ get: () => ({}) }, "legacy"), "legacy", "an explicit legacy mode is honoured");
  assert.equal(chooseTerminalMode({ get: () => undefined }, "compat"), "compat", "compat does not need a controller");
  assert.equal(chooseTerminalMode({ get: () => undefined }, "auto", true), "visible", "auto waits for a declared controller instead of falling back while it activates");
  assert.equal(chooseTerminalMode({ get: () => undefined }, "visible", true), "visible", "visible accepts a declared controller that is still activating");
  assert.equal(chooseTerminalMode({ get: () => undefined }, "auto", false), "legacy", "auto still falls back when the composition declares no controller");
  assert.throws(
    () => chooseTerminalMode({ get: () => undefined }, "visible"),
    /needs a composition that mounts terminalController/,
    "visible fails loudly when the composition has no controller",
  );
  assert.throws(
    () => chooseTerminalMode({ get: () => undefined }, "visible", false),
    /needs a composition that mounts terminalController/,
    "an explicit visible still fails when the composition declares no controller",
  );
  pass("mode selection waits for a declared controller, falls back without one, and refuses visible when none is declared");

  const controllerEntry = { options: { name: "@deepseek-ai/dsh-api-terminal-controller" }, disabled: false };
  const withLoader = (entries) => ({ get: (name) => (name === "loader" ? { entries: () => entries } : undefined) });
  assert.equal(terminalControllerExpected(withLoader([controllerEntry])), true, "an enabled controller entry is expected before its service is active");
  assert.equal(terminalControllerExpected(withLoader([{ ...controllerEntry, disabled: true }])), false, "a disabled controller entry is not expected");
  assert.equal(terminalControllerExpected(withLoader([])), false, "a composition without a controller entry is legacy");
  assert.equal(terminalControllerExpected({ get: (name) => (name === "terminalController" ? {} : undefined) }), true, "an already active controller is expected");
  assert.equal(terminalControllerExpected({ get: () => undefined }), false, "a direct caller with no Loader sees no controller");
  pass("the controller expectation follows the Loader's controller entry rather than a service that is still activating");

  const engine = { path: "C:\\plugins\\dsh-bash-native\\engine\\win32-x64\\rubash.exe", args: ["--noprofile", "--norc", "-i"] };
  const fresh = { config: {} };
  const installed = configureSidebarShell(fresh, engine);
  assert.equal(installed.applied, true, "the sidebar profile is written when the controller has none");
  assert.deepEqual(fresh.config.shell, { path: engine.path, name: "Native Bash (Windows)", args: engine.args });
  installed.dispose();
  assert.equal(fresh.config.shell, undefined, "disposal restores the controller's unset profile");

  const configured = { config: { shell: { path: "C:\\Windows\\System32\\cmd.exe", name: "cmd", args: [] } } };
  const kept = configureSidebarShell(configured, engine);
  assert.equal(kept.applied, false, "a deployment's own shell profile wins");
  assert.equal(configured.config.shell.path, "C:\\Windows\\System32\\cmd.exe");
  kept.dispose();
  assert.equal(configured.config.shell.path, "C:\\Windows\\System32\\cmd.exe", "disposal does not clear someone else's profile");

  const frozen = Object.freeze({ config: Object.freeze({}) });
  const refused = configureSidebarShell(frozen, engine);
  assert.equal(refused.applied, false, "a frozen controller configuration is reported, not thrown");
  pass("the sidebar shell profile respects the controller, restores on disposal and refuses safely");
}

// The Loader creates entries before their services are active. Mounting this component while its terminal
// controller is still pending used to see `terminalController === undefined` and permanently choose the
// registry-only legacy stack. The composition's Loader entry has to make auto choose the visible stack and
// hold it until the controller activates; the shell profile is owned by a child that waits too.
{
  // A host installation this checkout can resolve without a desktop app.asar: the component's visible mode
  // imports the panel from it, and the panel's own `terminalController` dependency is the wait under test.
  const hostRoot = mkdtempSync(join(tmpdir(), "dsh-bash-native-loader-"));
  const previousInstall = process.env.DSH_INSTALL_DIR;
  try {
    const dshDir = join(hostRoot, "node_modules", "@deepseek-ai", "dsh");
    const panelDir = join(hostRoot, "node_modules", "@deepseek-ai", "dsh-terminal-panel");
    mkdirSync(dshDir, { recursive: true });
    mkdirSync(join(panelDir, "lib"), { recursive: true });
    writeFileSync(join(dshDir, "package.json"), JSON.stringify({ name: "@deepseek-ai/dsh", version: "0.0.0" }));
    writeFileSync(
      join(panelDir, "package.json"),
      JSON.stringify({ name: "@deepseek-ai/dsh-terminal-panel", version: "0.0.0", type: "module", main: "lib/index.js" }),
    );
    writeFileSync(
      join(panelDir, "lib", "index.js"),
      "export const name = 'test-terminal-panel';\n" +
        "export const inject = ['terminalController'];\n" +
        "export function apply() { globalThis.__dshTestPanelApplied = (globalThis.__dshTestPanelApplied ?? 0) + 1; }\n",
    );
    process.env.DSH_INSTALL_DIR = dshDir;
    delete globalThis.__dshTestPanelApplied;

    const ctx = new Context();
    if (PersistedSessionDataService !== null) ctx.plugin(PersistedSessionDataService);
    ctx.plugin(SessionProjectionRegistry);
    ctx.plugin(WorkingDirectory);
    ctx.plugin(SystemPrompt);
    ctx.plugin(ToolRuntime);
    ctx.plugin(LocalSubprocessRuntime);
    ctx.plugin(LocalSandboxProvider, { workspaceRoot: process.cwd() });
    ctx.plugin(SandboxPolicy, { mode: "workspace-write", workspaceRoot: process.cwd() });
    ctx.provide("loader", {
      entries: () => [{ options: { name: "@deepseek-ai/dsh-api-terminal-controller" }, disabled: false }],
    });
    await settle();

    const enginePath = findEngine();
    assert.ok(enginePath !== null, "this package resolves the engine the wait test hands the shell profile");
    const controller = { config: {} };
    const fiber = ctx.plugin(component, {
      mode: "auto",
      runInBackground: true,
      sidebarShell: true,
      readUserTerminals: true,
      desktopPtyCompat: false,
      nodePath: "",
    });
    await settle(300);
    assert.equal(ctx.get("terminalController"), undefined, "the composition's controller is not active yet");
    assert.equal(globalThis.__dshTestPanelApplied, undefined, "the panel waits for its controller dependency");

    ctx.plugin({
      name: "test-terminal-controller",
      apply: (scoped) => {
        scoped.provide("terminalController", controller);
      },
    });
    await fiber;
    await settle(500);

    assert.equal(controller.config.shell?.path, enginePath, "the sidebar shell profile is installed once the controller activates");
    assert.equal(globalThis.__dshTestPanelApplied, 1, "the visible panel applies after the controller activates");
    await fiber.dispose();
    assert.equal(controller.config.shell, undefined, "disposal restores the controller's shell profile");
    await ctx.fiber.dispose();
    pass("a controller declared by the Loader makes auto mount the visible stack and apply the shell profile when it activates");
  } finally {
    if (previousInstall === undefined) delete process.env.DSH_INSTALL_DIR;
    else process.env.DSH_INSTALL_DIR = previousInstall;
    delete globalThis.__dshTestPanelApplied;
    rmSync(hostRoot, { recursive: true, force: true });
  }
}

// A Loader recomposition updates the entry tree while the root services are settling. The bridge reads
// `subprocess` during `apply`, so mounting this entry before that provider is active used to throw the
// "composition does not provide it" error even though the composition does. The declared dependency
// has to hold the entry pending until the provider is active, and then let the compat-only mount run.
if (process.platform === "win32") {
  const previousElectron = process.versions.electron;
  process.versions.electron = "test";
  const ctx = new Context();
  const logs = [];
  const info = ctx.logger.info.bind(ctx.logger);
  ctx.logger.info = (...args) => {
    logs.push(args.map(String).join(" "));
    return info(...args);
  };
  let fiber;
  try {
    if (PersistedSessionDataService !== null) ctx.plugin(PersistedSessionDataService);
    ctx.plugin(SessionProjectionRegistry);
    ctx.plugin(SystemPrompt);
    ctx.plugin(LocalSandboxProvider, { workspaceRoot: process.cwd() });
    ctx.plugin(SandboxPolicy, { mode: "workspace-write", workspaceRoot: process.cwd() });
    await settle();
    fiber = ctx.plugin(component, {
      mode: "compat",
      runInBackground: true,
      sidebarShell: false,
      readUserTerminals: false,
      desktopPtyCompat: true,
      nodePath: process.execPath,
    });
    await settle(300);
    assert.equal(fiber.state, 0, "the component stays pending while the subprocess provider is not active");
    ctx.plugin(LocalSubprocessRuntime);
    await settle(1200);
    assert.equal(fiber.state, 2, "the component activates once the subprocess provider is active");
    assert.ok(
      logs.some((line) => line.includes("compat-only mode")),
      `the bridge installs after the provider activates (saw: ${logs.join(" | ") || "nothing"})`,
    );
  } finally {
    if (fiber !== undefined) await fiber.dispose();
    if (previousElectron === undefined) delete process.versions.electron;
    else process.versions.electron = previousElectron;
  }
  pass("the component waits for subprocess during a recomposition and then installs the ConPTY bridge");
}

const composed = await compose();

if (composed === null) {
  console.log(`\n${passed} 项通过（组件栈未安装齐全，见上面的 SKIP）`);
} else {
  const { ctx, seen, fiber } = composed;

  // 1. The registry exists and carries the one backend the six tools open sessions through.
  const terminals = ctx.get("terminals");
  assert.notEqual(terminals, undefined, "the component mounts a terminal registry of its own");
  assert.deepEqual(terminals.listBackends(), ["shell"], "and registers the backend type the tools name");
  pass("mounting the component yields a terminal registry carrying its shell backend");

  // 2. The six names reach the tool runtime. This is the end of the chain the component owns: the names
  // and their schemas belong to the harness's tool package, and what this asserts is that the component
  // actually mounted it rather than only the registry underneath it.
  for (const toolName of TERMINAL_TOOL_NAMES) {
    assert.ok(seen.includes(toolName), `${toolName} is registered by the component (saw: ${seen.join(", ") || "nothing"})`);
  }
  pass("all six terminal tool names are registered by the component");

  // 3. The component keeps its executor to itself. `shell` is provided on the component's own isolated
  // scope, so the host plane must not see it: a second provider on the same plane would displace whatever
  // else provides one, and every composition that provides `shell` — the shipped presets and this
  // bundle's own presets — isolates it for exactly that reason.
  assert.equal(ctx.get("shell"), undefined, "the executor does not leak onto the host plane");
  pass("the executor stays inside the component's isolated scope");

  // 4. The engine actually reached the backend. `shellPath` is a deferred expression reading the executor
  // mounted on the previous iteration, so reaching a *registered* backend already proves the interpolation
  // step ran against a scope that had the executor: without interpolation the backend's validator rejects
  // the raw expression node, and against the wrong scope the path would be empty and the same validator
  // rejects that too. What is asserted here is the other half — that this package resolves a real engine
  // to put in that path, so the component is not being handed an empty string in a deployment.
  const enginePath = findEngine();
  assert.ok(enginePath !== null, "this package resolves its engine to hand the component's backend");
  assert.match(enginePath, /rubash\.exe$/i, `the resolved engine is this package's artifact (got ${JSON.stringify(enginePath)})`);
  pass("this package resolves the engine the component hands its backend");

  // 5. The component claims no prompt section, in any layer. Its tools are the harness's six `terminal_*`
  // names, not a `bash` tool, so the executor's environment sentence would describe a capability the
  // session does not have — and placement makes the second half worse: a section registers in the mounting
  // context's scope, and this component is a root-plane row whose only isolation is a `shell` service
  // realm, so with the section on it lands in the **global** layer. Measured on a probe profile with the
  // component switched on the way a web profile switches it on: `bash-native:environment` appeared among
  // the global sections, where every preset's agent reads it — the shipped `standard` preset included.
  {
    const prompt = ctx.get("systemPrompt");
    const global = [...prompt.layers.global.sections.entries()].map(([section]) => section);
    assert.equal(global.includes("bash-native:environment"), false, "the component must not claim the global bash environment section");
    const scoped = [...prompt.layers.scoped].flatMap(([, layer]) => [...layer.sections.entries()].map(([section]) => section));
    assert.equal(scoped.includes("bash-native:environment"), false, "and must not claim one in a scope of its own either: its tools are not a bash tool");
    pass("the component contributes no prompt section, global or scoped");
  }

  // 6. Disposal takes the registry and the tools with it, which is what makes the switch a switch.
  await fiber.dispose();
  assert.equal(ctx.get("terminals"), undefined, "disposal removes the registry");
  assert.equal(ctx.get("shell"), undefined, "and the executor");
  pass("disposing the component unregisters its registry and executor");

  // 7. The manifest publishes no copy of the three packages, and the copies a checkout resolves agree on
  // one harness line. Both halves guard the same failure: a second copy from another line keeps the tools
  // visible while the backend drives a sandbox and subprocess contract it was not built against, which
  // surfaces as every `terminal_open` failing rather than as anything a version check would report.
  {
    const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    const terminalPackages = ["@deepseek-ai/dsh-terminal", "@deepseek-ai/dsh-terminal-bash", "@deepseek-ai/dsh-tool-terminal"];
    for (const name of terminalPackages) {
      assert.equal(manifest.dependencies?.[name], undefined, `${name} must not be a runtime dependency: installing a copy is what creates the skew`);
      assert.equal(manifest.peerDependencies?.[name] !== undefined, true, `${name} is a peer the host provides`);
    }
    const versions = terminalPackages.map((name) => JSON.parse(readFileSync(new URL(`../node_modules/${name}/package.json`, import.meta.url), "utf8")));
    assert.equal(new Set(versions.map((pkg) => pkg.version)).size, 1, `the resolved terminal packages come from one line (${versions.map((pkg) => pkg.version).join(", ")})`);
    // The backend and the tools each pin the harness packages they were compiled against in lockstep, so
    // their pins agreeing is the machine check that one line is in play.
    const pinOf = (pkg, name) => pkg.peerDependencies?.[name];
    assert.equal(
      pinOf(versions[1], "@deepseek-ai/dsh-terminal"),
      pinOf(versions[2], "@deepseek-ai/dsh-terminal"),
      "the backend and the tools pin the same terminal package version",
    );
    assert.equal(pinOf(versions[0], "@deepseek-ai/dsh-agent"), pinOf(versions[1], "@deepseek-ai/dsh-agent"), "and the same agent version");
    for (const name of ["@deepseek-ai/dsh-terminal-panel", "@deepseek-ai/dsh-api-terminal-controller"]) {
      assert.equal(manifest.dependencies?.[name], undefined, `${name} must not be a runtime dependency`);
      assert.equal(manifest.peerDependencies?.[name] !== undefined, true, `${name} is an optional peer the host provides`);
      assert.equal(manifest.peerDependenciesMeta?.[name]?.optional, true, `${name} is optional: older harness lines simply do not have it`);
    }
    pass("no copy of the terminal packages is published, and the resolved copies agree on one harness line");
  }

  console.log(`\n${passed} 项通过`);
}
