# 📟 Visible terminal component

> This page is the detailed guide for the `dsh-bash-native/terminal` component; see [../README.en.md](../README.en.md) for the plugin home page.

On the plugins page `dsh-bash-native` offers **two independently switchable components**: `dsh-bash-native/presets` (the three presets, on by default) and `dsh-bash-native/terminal` (off by default).

`terminal` is one component with four `mode` values:

<table>
  <thead>
    <tr>
      <th align="left">mode</th>
      <th align="left">Behavior</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>auto</code> (default)</td>
      <td><code>visible</code> when the composition mounts a <code>terminalController</code> entry (even while it is still activating) and the host ships <code>@deepseek-ai/dsh-terminal-panel</code>; <code>legacy</code> otherwise</td>
    </tr>
    <tr>
      <td><code>visible</code></td>
      <td>Sidebar stack: <code>dsh-terminal</code> + <code>dsh-terminal-panel</code> + <code>dsh-tool-terminal</code>. Every <code>terminal_open</code> becomes a sidebar tab the person can watch, take over and hand back; two read-only tools <code>user_terminal_list</code> / <code>user_terminal_read</code> are added</td>
    </tr>
    <tr>
      <td><code>legacy</code></td>
      <td>The old <code>dsh-terminal-bash</code> stack: the same six tools, with no sidebar view; for single-agent surfaces or a host older than 0.3</td>
    </tr>
    <tr>
      <td><code>compat</code></td>
      <td>Mounts no tools at all and installs only the Windows desktop ConPTY bridge; lets this component sit beside the built-in Persistent terminals and fix its startup failure</td>
    </tr>
  </tbody>
</table>

<p align="center">
  <img src="../img/example1.jpg" width="50%">
</p>

**bash in the sidebar.** In `visible` mode every `terminal_open` is a sidebar tab: the person can watch it, takes control on the first keystroke, and the agent can write again only after the person hands it back; `terminal_list` marks the current side with `control=user` / `control=agent`. Two read-only tools list and read the person's own terminals. The sidebar's new-terminal menu defaults to this plugin's rubash and packaged toolchain (`sidebarShell`); the profile is written only when the controller has no `shell` of its own, so a deployment's configuration wins. Single-agent surfaces without a controller (TUI/headless) take `legacy` instead of failing on a missing sidebar service.

**The desktop `workspace-write` fix.** Desktop starts the Windows ACL runner as `DeepSeek Harness.exe` (a GUI-subsystem executable); ConPTY does not give a GUI-subsystem process standard handles, so the runner fails at `GetStdHandle` and exits 127 before any shell exists. `terminal_open` then reports `PTY shell exited during startup` / `The terminal shell exited during startup`. That explains the three observations: it always fails under `workspace-write`, works under `danger-full-access`, and the built-in Persistent terminals hit it too. With this component on and `desktopPtyCompat: true`, only a `spawnTerminal` whose argv is the ACL runner is routed through the desktop's own console `node.exe` bridge, which hands the ConPTY handles to the same Electron runner; the ACLs and sandbox policy are unchanged. One-shot `bash` calls use `spawn` with pipes and are never touched, and non-runner terminal launches pass through unchanged. The bridge is not loaded while the component is off, so ordinary terminal calls are unaffected.

**Readiness on Windows.** The Windows subprocess provider cannot observe a POSIX foreground process group: it reports the shell's own pid as the foreground group and its stdin-wait probe is always false, so the harness's sidebar terminal backend treats a program that is still running as "the shell is back at its prompt" after 300 ms of quiet and a remote command's output that arrives later is absent from the `terminal_send` result. The generated interactive startup file appends a private OSC marker to every prompt; `visible` mode on Windows tracks marker and input boundaries per Agent terminal: writing input clears readiness, the marker restores it. When the controller's `shell` is this plugin's engine and its interactive argv carries `--rcfile`, startup also waits for the first marker, so `terminal_open` does not return before the shell prints its prompt; terminals whose controller has its own `shell` and therefore never show the marker keep the harness behavior, and terminals sharing one provider pid stay independent. A local shell prompt is still recognized after 300 ms, while a foreground program such as SSH settles on the harness's `idleSilenceMs` (3 s by default) of output silence and returns that output (`inferred_idle`); for a remote command that produces no output for more than 3 seconds, use `terminal_read` to collect it, as the harness guidance says.

**Relationship to the built-in persistent terminals.** Both register the same six `terminal_*` names, so `visible`/`legacy` cannot be enabled together with `@deepseek-ai/dsh-experimental-terminal-bundle`. To fix only the built-in bundle's desktop startup, set this component's `mode` to `compat` and turn it on; it registers no tools and therefore does not conflict (in a profile patch set this row's `config` to `{ mode: compat }`; a patch replaces the row's whole config).

**Component configuration** (on this component's own row; defaults other than `mode` rarely need changing):

<table>
  <thead>
    <tr>
      <th align="left">Key</th>
      <th align="left">Default</th>
      <th align="left">Meaning</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>mode</code></td>
      <td><code>'auto'</code></td>
      <td><code>auto</code> / <code>visible</code> / <code>legacy</code> / <code>compat</code>, as above</td>
    </tr>
    <tr>
      <td><code>runInBackground</code></td>
      <td><code>true</code></td>
      <td>Whether <code>terminal_send</code> may become a background job collected later with <code>job_output</code></td>
    </tr>
    <tr>
      <td><code>sidebarShell</code></td>
      <td><code>true</code></td>
      <td>Point the sidebar's default shell at this plugin's rubash; a controller that already has a <code>shell</code> keeps it</td>
    </tr>
    <tr>
      <td><code>readUserTerminals</code></td>
      <td><code>true</code></td>
      <td>Register the two read-only user-terminal tools in <code>visible</code> mode</td>
    </tr>
    <tr>
      <td><code>desktopPtyCompat</code></td>
      <td><code>true</code></td>
      <td>Install the desktop ConPTY bridge while the component is on; it rewrites only ACL-runner <code>spawnTerminal</code> calls</td>
    </tr>
    <tr>
      <td><code>nodePath</code></td>
      <td><code>''</code></td>
      <td>The console Node the bridge runs on; empty discovers it from the desktop runtime</td>
    </tr>
  </tbody>
</table>
