// The host-package lookup's fallback spec.
//
// A profile plugin must import the harness's own terminal packages rather than whatever a bare specifier
// happens to resolve to. The launcher package service is preferred, the desktop `app.asar` layout is the
// Electron fallback, and `DSH_INSTALL_DIR` is the plain-Node fallback. This spec pins the last one with a
// synthetic installation, including the scope-directory arithmetic a wrong join would get wrong, and the
// absolute-URL import the component uses afterwards.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hasHostPackage, importHostPlugin, resolveHostPackageDir } from "../lib/host-packages.js";

let passed = 0;
function pass(name) {
  passed += 1;
  console.log("PASS  " + name);
}

const root = mkdtempSync(join(tmpdir(), "dsh-host-packages-"));
const previous = process.env.DSH_INSTALL_DIR;
try {
  const nodeModules = join(root, "node_modules");
  const scope = join(nodeModules, "@deepseek-ai");
  const installed = join(scope, "dsh");
  const panel = join(scope, "dsh-terminal-panel");
  mkdirSync(installed, { recursive: true });
  mkdirSync(join(panel, "lib"), { recursive: true });
  writeFileSync(join(panel, "package.json"), JSON.stringify({ name: "@deepseek-ai/dsh-terminal-panel", version: "1.2.3", type: "module", main: "lib/index.js" }));
  writeFileSync(join(panel, "lib", "index.js"), "export const name = 'fake-panel'\nexport function apply() {}\n");
  process.env.DSH_INSTALL_DIR = installed;

  // 1. The sibling package is found under the same `node_modules`, not under a duplicated scope.
  assert.equal(resolveHostPackageDir({ get: () => undefined }, "@deepseek-ai/dsh-terminal-panel"), panel);
  assert.equal(hasHostPackage({ get: () => undefined }, "@deepseek-ai/dsh-terminal-panel"), true);
  assert.equal(hasHostPackage({ get: () => undefined }, "@deepseek-ai/not-there"), false);
  pass("DSH_INSTALL_DIR resolves a sibling harness package without duplicating its scope");

  // 2. The component imports that package by absolute URL, not by a bare specifier that could reach a
  //    different harness line.
  const plugin = await importHostPlugin({ get: () => undefined }, "@deepseek-ai/dsh-terminal-panel");
  assert.equal(plugin.name, "fake-panel");
  assert.equal(typeof plugin.apply, "function");
  pass("the located package is imported through its absolute entry URL");
} finally {
  if (previous === undefined) delete process.env.DSH_INSTALL_DIR;
  else process.env.DSH_INSTALL_DIR = previous;
  rmSync(root, { recursive: true, force: true });
}

console.log(`\n${passed} 项通过`);
