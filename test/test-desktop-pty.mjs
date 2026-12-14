// The Windows desktop ConPTY bridge's decision spec.
//
// The bug this component exists for is narrow: under ConPTY, DSH Desktop starts the Windows ACL runner
// from a GUI-subsystem Electron executable, the runner gets null standard handles and exits 127 before
// any shell exists. The correction must therefore be narrow too — only a terminal spawn whose argv is
// that runner may be rewritten. Every other terminal spawn, and every one-shot `bash` call, has to keep
// its original argv; this spec pins that boundary without needing a ConPTY.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { installDesktopPtyBridge, isWindowsAclRunnerArgv, planDesktopPtyBridge, resolveConsoleNode } from "../lib/desktop-pty.js";

let passed = 0;
function pass(name) {
  passed += 1;
  console.log("PASS  " + name);
}

const ELECTRON = "C:\\Program Files\\DSH\\DeepSeek Harness.exe";
const RUNNER = "C:\\Program Files\\DSH\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-sandbox-windows-acl\\lib\\runner.js";
const NODE = "C:\\Program Files\\DSH\\resources\\runtime\\primary-runtime\\dependencies\\node\\bin\\node.exe";
const BRIDGE = "C:\\plugins\\dsh-bash-native\\lib\\desktop-pty-bridge.js";
const EXISTS = () => true;

const runnerArgv = [ELECTRON, RUNNER, "--workspace", "D:\\work", "--temp", "C:\\Temp", "--mode", "workspace-write", "--", "pwsh.exe", "-NoLogo"];
const options = { platform: "win32", electron: "44.11.5", execPath: ELECTRON, nodePath: NODE, bridgePath: BRIDGE, exists: EXISTS };

// 1. A ConPTY launch of the ACL runner is the one shape that gets rewritten.
{
  const plan = planDesktopPtyBridge(runnerArgv, options);
  assert.notEqual(plan, undefined, "the ACL runner terminal spawn is bridged");
  assert.deepEqual(plan.argv, [NODE, BRIDGE, ELECTRON, RUNNER, ...runnerArgv.slice(2)], "the bridge keeps the same runner argv");
  assert.equal(plan.node, NODE);
  pass("an ACL-runner terminal spawn is routed through the console bridge");
}

// 2. Anything that is not the ACL runner keeps its argv. This is the guarantee that a normal terminal
//    launch, and a future custom runner, is not silently changed.
for (const [name, argv] of [
  ["a plain user-terminal shell", ["C:\\Windows\\System32\\cmd.exe", "/d"]],
  ["a one-shot bash command", ["C:\\Windows\\System32\\bash.exe", "-lc", "echo hi"]],
  ["a missing runner entry", [ELECTRON, "--inspect", "D:\\scripts\\runner.js"]],
]) {
  assert.equal(planDesktopPtyBridge(argv, options), undefined, `${name} is not bridged`);
}
pass("non-runner terminal spawns are left byte-for-byte alone");

// 3. The source-mode runner (an `--import` pair before a `runner.ts`) is also recognized; the built
//    entry is not the only form the desktop can carry in a development install.
{
  const sourceArgv = [ELECTRON, "--import", "data:text/javascript,", "C:\\src\\dsh-sandbox-windows-acl\\src\\runner.ts", "--workspace", "D:\\work"];
  assert.equal(isWindowsAclRunnerArgv(sourceArgv), true, "the source-mode runner is recognized");
  assert.notEqual(planDesktopPtyBridge(sourceArgv, options), undefined, "and is bridged too");
  assert.equal(isWindowsAclRunnerArgv([ELECTRON, "--inspect", "D:\\scripts\\runner.js"]), false, "an unrelated runner.js is not recognized");
}
pass("the source-mode runner is recognized without matching unrelated runner.js paths");

// 4. The correction only exists on a Windows Electron host. Web/CLI (plain Node) already starts a
//    console-subsystem runner under ConPTY, and non-Windows has no ACL runner at all.
assert.equal(planDesktopPtyBridge(runnerArgv, { ...options, platform: "linux" }), undefined, "non-Windows is untouched");
assert.equal(planDesktopPtyBridge(runnerArgv, { ...options, electron: "" }), undefined, "a plain Node host is untouched");
pass("the bridge is inert off Windows and outside Electron");

// 5. Missing inputs leave the spawn untouched rather than inventing a path.
assert.equal(planDesktopPtyBridge(runnerArgv, { ...options, nodePath: "", resourcesPath: undefined, exists: () => false }), undefined, "no console Node means no rewrite");
assert.equal(planDesktopPtyBridge(runnerArgv, { ...options, exists: path => path === NODE }), undefined, "no bridge artifact means no rewrite");
pass("a missing console Node or bridge artifact leaves the spawn untouched");

// 6. Discovery finds the desktop runtime's console node next to the Electron executable.
{
  const bundled = "C:\\Program Files\\DSH\\resources\\runtime\\primary-runtime\\dependencies\\node\\bin\\node.exe";
  const found = resolveConsoleNode({ execPath: ELECTRON, resourcesPath: "C:\\Program Files\\DSH\\resources", exists: path => path === bundled });
  assert.equal(found, bundled, "the runtime node next to resources is discovered");
  const configured = resolveConsoleNode({ nodePath: "D:\\tools\\node.exe", exists: path => path === "D:\\tools\\node.exe" });
  assert.equal(configured, "D:\\tools\\node.exe", "an explicit nodePath wins");
  assert.equal(resolveConsoleNode({ execPath: ELECTRON, resourcesPath: undefined, exists: () => false }), undefined, "no candidate is reported when none exists");
}
pass("console Node discovery follows the desktop layout and an explicit override");

// 7. On a plain Node host the installer is inert and does not replace anything. This is the same host a
//    Web/CLI composition runs, and it is also the direct check that the one-shot `spawn` path is untouched:
//    the component wraps only `spawnTerminal`, and only while it is active on Windows Electron.
{
  const spawn = async () => "spawn";
  const spawnTerminal = async () => "terminal";
  const service = { spawn, spawnTerminal };
  const notes = [];
  const ctx = {
    get: name => (name === "subprocess" ? service : undefined),
    logger: { info: message => notes.push(message), warn: message => notes.push(message) },
  };
  const bridge = installDesktopPtyBridge(ctx, { enabled: true, nodePath: "" });
  assert.equal(bridge.active, false, "a plain Node host does not install the bridge");
  assert.match(bridge.reason, /not an Electron host|not Windows/, `the inactive reason is explicit (${bridge.reason})`);
  assert.equal(service.spawn, spawn, "spawn is never wrapped");
  assert.equal(service.spawnTerminal, spawnTerminal, "spawnTerminal is untouched when the bridge is inactive");
  bridge.dispose();
  assert.equal(service.spawnTerminal, spawnTerminal, "disposing an inactive bridge is a no-op");
}
pass("an inactive bridge leaves both the one-shot and terminal spawn paths untouched");

// 8. The bridge artifact is shipped and is valid JavaScript. A build that drops it would otherwise only
//    fail at the first workspace-write terminal on a user's desktop.
{
  const bridge = fileURLToPath(new URL("../lib/desktop-pty-bridge.js", import.meta.url));
  assert.equal(existsSync(bridge), true, "the compiled bridge is part of the repository's lib/");
  // A restricted session cannot open pipes, so the check's stderr goes to a file; a session that cannot
  // spawn at all skips only the parse assertion, not the artifact check.
  const log = join(tmpdir(), `dsh-bash-native-bridge-${process.pid}.log`);
  const fd = openSync(log, "w");
  let check;
  try {
    check = spawnSync(process.execPath, ["--check", bridge], { stdio: ["ignore", "ignore", fd] });
  } finally {
    closeSync(fd);
  }
  const stderr = readFileSync(log, "utf8");
  rmSync(log, { force: true });
  if (check.error?.code === "EPERM") console.log("SKIP  this session cannot spawn the syntax check (EPERM)");
  else assert.equal(check.status, 0, `the bridge parses: ${stderr}`);
}
pass("the bridge artifact ships and parses");

console.log(`\n${passed} 项通过`);
