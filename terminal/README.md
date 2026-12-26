# 📟 可见终端组件

> 本页是 `dsh-bash-native/terminal` 组件的详细说明；插件主页见 [../README.md](../README.md)。

插件页面里 `dsh-bash-native` 提供**两个可分别开关的组件**：`dsh-bash-native/presets`（三个预设，默认开）与 `dsh-bash-native/terminal`（默认关）。

`terminal` 是一个组件、四种 `mode`：

<table>
  <thead>
    <tr>
      <th align="left">mode</th>
      <th align="left">行为</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>auto</code>（默认）</td>
      <td>组合里挂载了 <code>terminalController</code> 条目（即使它还在激活）、且宿主带 <code>@deepseek-ai/dsh-terminal-panel</code> 时用 <code>visible</code>，否则用 <code>legacy</code></td>
    </tr>
    <tr>
      <td><code>visible</code></td>
      <td>侧栏栈：<code>dsh-terminal</code> + <code>dsh-terminal-panel</code> + <code>dsh-tool-terminal</code>。每个 <code>terminal_open</code> 成为侧栏标签，人可旁观、接管、交还；另加两个只读工具 <code>user_terminal_list</code> / <code>user_terminal_read</code></td>
    </tr>
    <tr>
      <td><code>legacy</code></td>
      <td>旧 <code>dsh-terminal-bash</code> 栈：同样六个工具，但没有侧栏视图；给单 agent 入口或 0.3 之前的宿主</td>
    </tr>
    <tr>
      <td><code>compat</code></td>
      <td>不挂任何工具，只安装 Windows 桌面 ConPTY 桥；用于和官方 Persistent terminals 共存并修它的启动失败</td>
    </tr>
  </tbody>
</table>

<p align="center">
  <img src="../img/example1.jpg" width="50%">
</p>

**侧栏里的 bash。** `visible` 模式下，每个 `terminal_open` 都是一个侧栏标签：人可以旁观，第一次按键即接管，交还之后 agent 才能继续写入；`terminal_list` 用 `control=user` / `control=agent` 标出当前控制方。另有两个只读工具，让 agent 列出并读取人自己打开的终端。侧栏的“新建终端”默认启动本插件的 rubash 和随包工具链（`sidebarShell`）；它只在 controller 还没有自己的 `shell` 配置时写入，部署层配置优先。没有 controller 的单 agent 入口（如 TUI/headless）走 `legacy`，不会因为缺少侧栏服务而加载失败。

**桌面版 `workspace-write` 修复。** 桌面版把 Windows ACL runner 作为 `DeepSeek Harness.exe`（GUI 子系统）启动；ConPTY 不会给 GUI 子系统进程 std 句柄，runner 在 `GetStdHandle` 处失败关闭（exit 127），shell 从未启动，于是 `terminal_open` 报 `PTY shell exited during startup` / `The terminal shell exited during startup`。这正好解释了三个现象：`workspace-write` 必现、`danger-full-access` 正常、官方 Persistent terminals 同样中招。开启本组件且 `desktopPtyCompat: true` 时，只有 argv 是 ACL runner 的 `spawnTerminal` 会改走桌面自带的 console `node.exe` 桥，由桥把 ConPTY 句柄交给同一个 Electron runner；ACL 和 sandbox policy 不变。单次 `bash` 走 `spawn` + 管道，完全不碰；非 runner 的终端启动原样透传。组件关闭时桥不加载，普通终端调用不受影响。

**Windows 上的就绪判断。** Windows 的 subprocess provider 观察不到 POSIX 前台进程组：前台组恒等于 shell 自己的 pid，stdin 等待探测恒为 false，所以 harness 的侧栏终端后端在输入后只等 300 ms 静默就把仍在运行的程序当成“shell 回到提示符”，SSH 远程命令的输出稍晚到达时不在 `terminal_send` 结果里。插件生成的交互式 rc 文件让每次提示符前追加一个私有 OSC 标记；`visible` 模式在 Windows 上按 Agent 终端对象分别记录标记与输入边界：写输入清除就绪，标记出现恢复就绪。控制器 `shell` 指向本插件引擎且交互参数带 `--rcfile` 时，启动也等第一个标记，`terminal_open` 不会在 shell 尚未打印提示符前就返回；控制器配置了自己的 `shell`、看不到标记的终端保持 harness 行为，多个共享同一 provider pid 的终端也互不影响。这样本地 shell 提示符仍按 300 ms 判定，SSH 等前台程序运行期间改按 harness 的 `idleSilenceMs`（默认 3 秒）静默结算并返回这段输出（`inferred_idle`）；某个远程命令连续 3 秒以上没有任何输出时，其结果仍应按 harness 的说明用 `terminal_read` 补读。

**和官方持久终端的关系。** 两者的六个 `terminal_*` 名字相同，`visible`/`legacy` 不能与 `@deepseek-ai/dsh-experimental-terminal-bundle` 同时开启。如果只想修官方 bundle 的桌面启动问题，把本组件的 `mode` 设为 `compat` 再打开即可；它不注册工具，所以不会冲突（在 profile 补丁里把该行的 `config` 设为 `{ mode: compat }`；patch 会整段替换该行 config）。

**组件配置**（写在本组件那一行的 `config` 里；`mode` 之外的默认值通常不用动）：

<table>
  <thead>
    <tr>
      <th align="left">键</th>
      <th align="left">默认</th>
      <th align="left">含义</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>mode</code></td>
      <td><code>'auto'</code></td>
      <td><code>auto</code> / <code>visible</code> / <code>legacy</code> / <code>compat</code>，见上表</td>
    </tr>
    <tr>
      <td><code>runInBackground</code></td>
      <td><code>true</code></td>
      <td><code>terminal_send</code> 可否转成后台作业，之后用 <code>job_output</code> 收集</td>
    </tr>
    <tr>
      <td><code>sidebarShell</code></td>
      <td><code>true</code></td>
      <td>把侧栏默认 shell 指向本插件的 rubash；controller 已有 <code>shell</code> 时不覆盖</td>
    </tr>
    <tr>
      <td><code>readUserTerminals</code></td>
      <td><code>true</code></td>
      <td><code>visible</code> 模式下注册两个只读 user-terminal 工具</td>
    </tr>
    <tr>
      <td><code>desktopPtyCompat</code></td>
      <td><code>true</code></td>
      <td>组件开启时安装桌面 ConPTY 桥；只改写 ACL runner 的 <code>spawnTerminal</code></td>
    </tr>
    <tr>
      <td><code>nodePath</code></td>
      <td><code>''</code></td>
      <td>桥用的 console node；空 = 从桌面运行时自动发现</td>
    </tr>
  </tbody>
</table>
