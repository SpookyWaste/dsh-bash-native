<!-- ═══════════════════════════════════════════════════════════════════════ -->

<div align="center">

# 🐚 dsh-bash-native

### Rust 实现的 Windows 原生 POSIX bash 执行器

**给 DSH 的 shell 提供一个真正原生的 `bash`** —— rubash 引擎，不依赖 WSL，也不需要 MSYS 兼容层

<br>

`适配三档权限策略` · `后台作业` · `侧栏可见终端` · `桌面 PTY 兼容`

<br>

[![Listed on dsh-plugin.org](https://dsh-plugin.org/badges/listed.svg)](https://dsh-plugin.org/zh/plugins/spookywaste/dsh-bash-native)
[![npm downloads](https://img.shields.io/npm/dm/dsh-bash-native.svg)](https://www.npmjs.com/package/dsh-bash-native)
[![npm](https://img.shields.io/npm/v/dsh-bash-native?logo=npm&logoColor=white)](https://www.npmjs.com/package/dsh-bash-native)
[![DSH](https://img.shields.io/badge/DSH-0.2.1%20--%200.3.x-blue)](https://github.com/deepseek-ai/deepseek-harness)
[![Powered by rubash](https://img.shields.io/badge/powered%20by-rubash-64CEF7)](https://github.com/unixwin/rubash)

**中文** &nbsp;·&nbsp; [**English**](README.en.md)

</div>

---

## 🐟 为什么需要它

> ~~避免肥鱼被 cmd 咬~~，也规避了子系统和 MSYS 兼容层的性能开销

<p align="center">
  <img src="img/example0.jpg" width="240">
</p>

<table align="center">
  <thead>
    <tr>
      <th align="left">方案</th>
      <th align="left">命令在哪里执行</th>
      <th align="left">每条命令的代价</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><b>Git for Windows</b></td>
      <td>MSYS2 兼容层上的移植 bash，POSIX 语义由运行时模拟</td>
      <td>兼容层每次起子 shell 或外部命令都要完整 fork 一个 MSYS2 进程（挂起线程、另起进程、经管道搬运内存），开销随子 shell 启动频率线性放大</td>
    </tr>
    <tr>
      <td><b>WSL</b></td>
      <td>命令在 Linux VM 的发行版里执行</td>
      <td>每条命令都要经 Windows/Linux 边界往返一次，延迟对高频短命令尤为不利</td>
    </tr>
    <tr>
      <td><b>本插件</b><br><sub>rubash 引擎 + 工具链</sub></td>
      <td>纯 Rust 实现的原生二进制，无模拟层、无 VM</td>
      <td><code>grep</code>、<code>sed</code>、<code>awk</code> 等来自随包工具链，其余由引擎在进程内处理，没有兼容层或 VM 边界</td>
    </tr>
  </tbody>
</table>

### ⚡ 实测：启动与子 shell 的代价

同一台机器（Windows 11 / x64）上的同一组脚本，每项取 5 次最小值，负载只用 shell 内建与一次外部进程，排除工具链差异。
> 复现：仓库里的 `node scripts/bench-engines.mjs`。

| 工作负载 | rubash（本插件） | Git Bash / MSYS2 |
|---|---:|---:|
| `bash -c :`（启动到退出） | 7 ms | 25 ms |
| `echo hi` | 6 ms | 26 ms |
| 算术循环 10k 次 | 65 ms | 75 ms |
| `[ ]` 判定 20k 次 | 167 ms | 181 ms |
| 命令替换 300 次 | 11 ms | **3052** ms |
| 子 shell 300 次 | 25 ms | **2497** ms |
| 外部进程 20 次（`cmd /c exit`） | 192 ms | 560 ms |

差距来自 **fork**：MSYS2 每次命令替换与子 shell 都要 fork 一个兼容层进程（约 8–10 ms），rubash 两样都做在进程内（每次约 0.04 ms），300 次就相差 2–3 秒。

插件同时也在用补丁优化命令性能。为 `du` 命令添加的新补丁，优化了多文件的统计速度（见下）。

| 树 | 旧（逐条目） | 补丁（枚举） |
|---|---|---|
| 20,000 文件 | 1.29 s | 45 ms |
| 228k 文件 工作区 | >600 s | 3.2 s |

### 🧭 路径不会被“自动替换”

Git Bash / MSYS2 把参数交给**原生**程序时会**猜**哪些像路径并改写（`/flag` → `C:/Program Files/Git/flag`，于是脚本和 agent 被迫记着 `MSYS_NO_PATHCONV=1`）；连数据位也一起改：用 MSYS 调原生 `awk.exe` 跑 `awk '/x/{print}'`，程序位到手是 `X:/{print}`，直接语法错误、进错路径。
> rubash 不猜：按子进程方言，整条 argv 要么原样交给带 POSIX 层的程序，要么统一翻成 Win32 拼写；随包工具的脚本、模式、程序位永不改写，极大减少了找不到路径的情况。

---

## 📦 安装

### CLI 安装

> 以 `web` profile 为例

```
dsh plugin --profile web add dsh-bash-native
```

### dsh 网页版 / 桌面版安装

> **dsh 插件页面** → 右上角 **添加插件** → 填入插件名 `dsh-bash-native` 或仓库地址：

```
https://github.com/SpookyWaste/dsh-bash-native
```

重启后，在 **Settings → General** 里把 **Native Bash (Windows)** 设为默认 preset（或在会话里切过去）。

> 可见终端组件**默认关闭**，在插件管理中打开（打开后需重启 DSH 生效）；它同时修复桌面版 `workspace-write` 下的终端启动。见[可见终端组件](#可见终端组件)。

<table>
  <tbody>
    <tr>
      <td><b>平台</b></td>
      <td>Windows x64</td>
    </tr>
    <tr>
      <td><b>DSH</b></td>
      <td><code>&gt;=0.1.7-rc.2 &lt;0.4.0-0</code>（0.2.0-rc.2 – 0.3.0-rc.4 实测）</td>
    </tr>
    <tr>
      <td><b>可见终端组件</b></td>
      <td><code>visible</code> 模式需要 DSH <code>&gt;=0.3.0-rc.1</code>；更早的版本自动回退 <code>legacy</code></td>
    </tr>
  </tbody>
</table>

## 📝 Changelog

完整更改历史见 [CHANGELOG.md](CHANGELOG.md)。

- **0.4.0**：新增 `Native Bash (Windows, PTC)` 预设——跟随本机安装的 `ptc` 组合，工具全部从 `run_code` 程序里经生成的 SDK 调用，`bash` 仍跑在随包引擎上；DSH 兼容窗口扩到 `>=0.1.7-rc.2 <0.4.0-0`（0.3.0-alpha.1 实测）
- **0.4.1–0.4.3**：终端组件升级为侧栏可见栈（agent 终端可旁观、接管、交还；侧栏新建终端默认原生 bash，默认关闭，四种 `mode`），并把 Windows 桌面 `workspace-write` 下的 ConPTY runner 兼容修复合并进同一组件；同时修复 `subprocess` / `terminalController` 的加载时序（HMR / 插件页开关不再误报缺失，DSH 0.3.0-rc.2 上 `auto` 不再因 controller 尚未激活而永久落到 `legacy`，侧栏 shell 配置在 controller 重载后自动恢复）；引擎补丁 154-006 修复 Windows 控制台长命令逐键重复打印 prompt 的问题。
- **0.4.4**：Windows 工具链移除 `locate` 与 `updatedb` 及对应随包二进制。它们在以工作区为中心的任务中很少用到，且随包的 `updatedb.exe` 易被判为木马；`find`、`xargs` 保留。
- **0.4.5**：引擎升级到 `rubash` 1.5.8。`158-001`、`158-005`、`158-006` 按 v1.5.8 重切（clippy 借用清理、`public_accessors.rs` 拆分、补全列表加入 raw 控制台的重绘路径）。随 1.5.8 带来的 Windows 修复：`/dev/tty` 无控制终端时返回 ENXIO 而不再挂起读取、Windows 路径里的反斜杠保持字面、`BASH_SOURCE` 保留完整路径、深目录下经 junction 别名启动外部程序、fifo 打开语义按 GNU 处理、`$(<file)` 去引号、herestring 引号移除，以及一轮每命令性能优化。精简并修改了插件注入的两句提示词，避免harness 工具也使用 POSIX 路径。

## ⚙️ 引擎

引擎是 **rubash**（[`unixwin/rubash`](https://github.com/unixwin/rubash)，Rust 写的 bash 5.3 兼容 shell，伟大无需多言，当前 pin v1.5.8），本仓库从源码构建它、按 `engine.lock.json` 里的 commit 应用六笔补丁，产物 `engine/win32-x64/rubash.exe`（约 16 MB）随包提交。

> 兼容 **MSYS 的 `uname -s` 身份**（`MSYS_NT-…`），所以脚本里按 MSYS 分支的逻辑也能成立；并发、取消与作业语义由引擎自己实现，跟 MSYS 运行时无关。

<details>
<summary><b>🧩 补丁清单（点击展开）</b></summary>

<br>

<table>
  <thead>
    <tr>
      <th align="left">补丁</th>
      <th align="left">做了什么</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>158-001-cd-into-virtual-roots-with-a-real-directory</code></td>
      <td><code>cd</code> 进 <code>/tmp</code> 这类<b>背后有真实目录</b>的虚拟根时，把<b>会话 cwd</b> 也一起移动(1.5.8 里 cwd 是会话状态，不再是进程 cwd）：原来只改 <code>PWD</code> 就返回，于是 <code>pwd</code> 报新目录、相对操作数与子进程却还在旧目录。<code>PWD</code>、<code>pwd -P</code>、<code>DIRSTACK</code> 仍然显示 <code>/tmp</code>；<code>/usr</code>、<code>/etc</code>、<code>/bin</code> 没有目录可去，<code>/</code> 没有唯一目标，这四个名字保持只改逻辑状态。</td>
    </tr>
    <tr>
      <td><code>158-002-default-a-unset-locale-family-to-utf-8-on-windows</code></td>
      <td>没设 <code>LC_ALL</code>/<code>LC_CTYPE</code>/<code>LANG</code> 时，Windows 上默认按 UTF-8 字符语义：<code>${#中文}</code> 是 2、<code>[[:alpha:]]</code> 认 CJK、<code>${v:0:2}</code> 切两个字符。1.5.8 把空的 locale 族解释成 C locale（按字节），这条把它改回 1.4.3 的默认；显式写 <code>LC_ALL=C</code> 仍然按字节。</td>
    </tr>
    <tr>
      <td><code>158-003-identity-tools-answer-without-a-path-program</code></td>
      <td><code>PATH</code> 上没有 <code>uname</code>/<code>arch</code> 程序时仍由引擎作答（MSYS 人设）：1.5.8 的进程内仿真要先解析到程序，否则让位给一次必然失败的 spawn。可解析的一侧不变——<code>PATH</code> 上的同名脚本仍然会运行。</td>
    </tr>
    <tr>
      <td><code>158-004-command-lookup-names-the-real-file</code></td>
      <td><code>command -v</code>/<code>type -P</code> 的答案保留真实文件名：1.5.8 为模仿 Git Bash 的显示会剪掉探测到的 <code>.exe</code>，但本部署的 <code>PATH</code> 上只有 <code>&lt;name&gt;.exe</code>，剪出来的路径不是文件，<code>cp "$(command -v grep)" x</code> 这类惯用式会失败。</td>
    </tr>
    <tr>
      <td><code>158-005-diagnostics-name-the-reader-not-the-install-path</code></td>
      <td>诊断前缀用<b>读者名</b>：1.5.8 先查 <code>$0</code>，而本插件按绝对路径启动引擎，于是每条失败命令都以安装路径开头；这一笔让 <code>-c</code> 写进 <code>__RUBASH_SCRIPT_NAME</code> 的读者名（显式名字操作数或 <code>bash</code>）重新优先，回到 <code>bash: line 1:</code>。</td>
    </tr>
    <tr>
      <td><code>158-006-conpty-long-line-redraw</code></td>
      <td>Windows 控制台的 raw 行编辑在命令超过窗口宽度后，原实现只用 <code>\r</code> 回行首；控制台把长行折成多行后，<code>\r</code> 只回到当前折行行首，于是每个后续按键都把 prompt 和缓冲追加一遍（命令本身仍只执行一次）。这一笔记录窗口列数与上一帧光标行，重绘前回到编辑行首行、清掉旧帧再写新帧，长命令不再重复显示；TAB 补全的匹配列表写在编辑行下方后，编辑行从当前行重新开始。</td>
    </tr>
  </tbody>
</table>

</details>

> 💡 每次解析都按 lock 里的 **sha256** 校验产物，并按**盖章**跳过重复校验：产物的 size 与 mtime 记进 `%LOCALAPPDATA%\dsh-bash-native\verified\`，没变就不再读那 16 MB（`verifyArtifacts: 'always'` 可恢复每次都哈希）。


## 🔧 实现

- **注册 `ctx.shell`**：`ShellExecutor` 的 Service Provider，构建在 `@deepseek-ai/dsh-bash-local` 之上，每条命令交给解析到的 rubash 引擎；**引擎与工具链都随包分发**，并在解析时按 lock 与 manifest 校验。
- **服从 DSH 的三档文件策略**（`read-only` / `workspace-write` / `danger-full-access`）：受限档位把引擎 argv 交给 `ctx.sandbox`，不限档位直接 spawn 并如实报告档位。
- **后台作业经 `ctx.jobs` 汇报**，超出内存上限的输出落到 spill 文件、路径随结果返回；`echo`、`cat`、`sort` 等空 `PATH` 也能跑，因为随包工具链先于宿主 `PATH`。
- **Web 面**用自带的 agent preset 挂载，**agent 面**用 overlay 显式启用；它不替换宿主层的 `ctx.shell`，因此其他 preset 的 `pwsh` 工具不受影响。

---

## 🎛 三个预设

[`cordis.patch.yml`](cordis.patch.yml) 只有**一行注册器**（`dsh-bash-native/presets`），三个 preset 由插件在运行时注册：启动时读**本机安装的** `presets/{standard,minimal,ptc}.patch.yml`，把 shipped 的 shell 面换成插件自己的 realm group，不影响其他 preset。

<table>
  <thead>
    <tr>
      <th align="left">预设</th>
      <th align="left">挂载什么</th>
      <th align="left">什么时候选</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><b>Native Bash (Windows)</b><br><sub>id <code>bash-native</code>，order 5</sub></td>
      <td>读本机 harness 的 <code>standard</code> 预设并只换 shell 面：每次调用都是全新的 <code>bash</code>，文件、作业、委派等全套工具跟着上游走</td>
      <td>日常使用</td>
    </tr>
    <tr>
      <td><b>Native Bash (Windows, minimal)</b><br><sub>id <code>bash-native-minimal</code>，order 6</sub></td>
      <td>读本机 <code>minimal</code> 预设并只换 shell 面：一个 persona 与一个持久 bash。</td>
      <td>只要一个 shell 的轻量会话</td>
    </tr>
    <tr>
      <td><b>Native Bash (Windows, PTC)</b><br><sub>id <code>bash-native-ptc</code>，order 7</sub></td>
      <td>读本机 <code>ptc</code> 预设并只换 shell 面：所有工具从 <code>run_code</code> 程序里经生成的 SDK 调用，<code>bash</code> 跑在这个引擎上</td>
      <td>想在 PTC 模式里用原生 bash</td>
    </tr>
  </tbody>
</table>

## 📟 可见终端组件

插件提供**两个可分别开关的组件**：`dsh-bash-native/presets`（三个预设，默认开）与可见终端组件 `dsh-bash-native/terminal`（默认关）。
<p align="center">
  <img src="img/example1.jpg" width="60%">
</p>
组件开启后，在侧栏中，可以旁观 Agent 操作，或输入命令取得控制权，点击按钮交还给 Agent。也可以在侧栏中创建原生终端，

>由用户创建的终端具有完整权限，因此agent只能读，不能操作。

<p align="center">
  <img src="img/example2.jpg" width="60%">
</p>

> **和官方持久终端的关系。** 非 compat 模式下，两者注册六个同名工具，不能~~也不需要~~与 `@deepseek-ai/dsh-experimental-terminal-bundle` 同时开启。

如果只想修官方 bundle 的桌面启动问题，不需要rubash可见终端，把本组件的 `mode` 设为 `compat` 再打开即可；这时它不注册工具，所以不会冲突（在 profile 补丁里把该行的 `config` 设为 `{ mode: compat }`；patch 会整段替换该行 config）。

完整说明、模式与配置见 [terminal/README.md](terminal/README.md)。

---

## 🛠 配置

> 除下表外，执行预算继承自 `@deepseek-ai/dsh-bash-local`：`cwd`、`timeoutMs`、`maxTimeoutMs`、`maxOutputBytes`、`maxSpillBytes`、`graceMs`，默认值与上限由那一侧的 schema 单一出处提供。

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
      <td><code>confine</code></td>
      <td><code>true</code></td>
      <td>是否服从 <code>ctx.sandbox</code>；关闭即放弃文件策略与拒绝标记</td>
    </tr>
    <tr>
      <td><code>requireEngineOnLoad</code></td>
      <td><code>false</code></td>
      <td>无引擎时是加载失败，还是每次调用失败（三个预设都设 <code>true</code>）</td>
    </tr>
    <tr>
      <td><code>toolsDir</code></td>
      <td><code>''</code></td>
      <td>POSIX 工具链目录；空 = 先看每用户目录里自建的那份（<code>%LOCALAPPDATA%\dsh-bash-native\tools\bin</code>），没有程序就用随包工具链。填了则照用，空目录也算数（不会悄悄换成随包那份）</td>
    </tr>
    <tr>
      <td><code>rcFile</code></td>
      <td><code>''</code></td>
      <td>持久 PTY 会话读的启动文件；空 = <code>%LOCALAPPDATA%\dsh-bash-native\bash-native-rc.sh</code></td>
    </tr>
    <tr>
      <td><code>denialSignatureAdditions</code></td>
      <td><code>['os error 5']</code></td>
      <td>追加的拒绝签名，默认值让非英文 Windows 也标得出拒绝</td>
    </tr>
    <tr>
      <td><code>shellEnvOverrides</code></td>
      <td><code>{}</code></td>
      <td>追加环境变量，层叠在模型友好默认值之上</td>
    </tr>
    <tr>
      <td><code>verifyArtifacts</code></td>
      <td><code>'stamped'</code></td>
      <td>校验力度：<code>stamped</code> 只在产物或运行副本的 size/mtime 变化时重新哈希；<code>always</code> 每次解析都哈希（引擎 16 MB、工具链 32 MB）</td>
    </tr>
  </tbody>
</table>

---

## 🧰 工具链

**工具链随包分发，装完即用。**

<details open>
<summary><b>📚 99 个名字，公布其中 18 个</b></summary>

<br>

| 类别 | 内容 |
|---|---|
| **公布**（18） | `grep`、`sed`、`awk`、`jq`、`find`、`xargs`、`diff`、`cmp`、`which`、`timeout`、`stat`、`ps`，以及 `tty`、`nohup`、`nice`、`uptime`、`hostid`、`pathchk` |
| **只装不公布**（81） | uutils `coreutils` 的 88 个程序（`cat`、`ls`、`rm`、`cp`、`head`、`tail`、`wc`、`sort`、`seq` 等——引擎不再自带这些），以及 shell 内建要用的程序形态 `echo`、`printf`、`pwd`、`test`、`true`、`false`、`kill` |

</details>

<br>

- **支持与引擎相同的 `/tmp` 与盘符别名**，“程序再启动程序”的链同样成立：`printf '/tmp/f\n' | xargs awk '{print}'` 与 `printf '/tmp/x\n' | xargs rm` 都拿到真实路径。
- **数据位由两边同一张表保护**：开关 <code>-e</code>/<code>-f</code> 的值、grep/sed/awk 的首个位置操作数、find 的 <code>-name</code>/<code>-path</code> 类主项、basename/dirname 的位置参数，都不翻译——引擎启动的子进程与工具链里“程序再启动程序”的那一半用的是同一份清单。
- **顺带把 `bash` 与 `sh` 放到 `PATH` 上**（工具链目录在前，**名字目录**紧随其后，两者都排在宿主原有 `PATH` 之前）：

  > `src/shim.ts` 在 `%LOCALAPPDATA%\dsh-bash-native\shim\<引擎 sha256>\` 里把这两个名字指向已校验引擎——同卷时是**硬链接**，两个名字共用引擎那一份字节。

---

## ⚠️ 已知限制

- **跨工具的路径拼写不是同一套**：`bash` 接受 POSIX 拼写（`/d/...`、`/tmp/...`，其中 `/tmp` 是会话临时目录），但 DSH 自带的 `read`、`grep`、`glob`、`edit` 只认原生路径（`D:\...`）或工作区相对路径——`/tmp/x` 在它们那里是当前盘的 `\tmp\x`。模型在同一会话里混用两种拼写会收到路径错误；同名的 `\tmp\x` 已存在时，读到的是另一个文件。0.3.7 只在文档记录这一点，没有替这些工具翻译参数。

- **两条与进程内副本无关的平台差异**：

  | 形态 | 实测 |
  |---|---|
  | `cd /absent 2>err.txt \| cat` | 诊断既不在 `err.txt` 也不在 shell 的 stderr 上 |
  | `printf … \| head -c 1` 的 `PIPESTATUS[0]` | 内建写端不报断管，`0` 而不是 `141` |

- **断管（读端提前关闭）时**，工具与外部程序用它们自己的措辞和退出码——这是 Windows 没有 `SIGPIPE` 的后果（每个工具各自决定断管怎么办）：

  | 命令 | 写端退出码 | 备注 |
  |---|:---:|---|
  | `seq 1 200000 \| head -c 1` | `0` | stderr 打 `write error: Broken pipe` |
  | `yes \| head -c 1` | `0` | 不吭声 |
  | `cat big \| head -c 1` | `13` | — |
  | `ls -R 某目录 \| head -c 1` | `1` | — |
  | 引擎自己的内建 | `0` | 不报断管（见上一条 `PIPESTATUS[0]`） |

---

## 🧹 磁盘足迹与清理

运行时状态都在 `%LOCALAPPDATA%\dsh-bash-native` 下，并且**按内容寻址**：每个引擎构建一个 `shim/<引擎 sha256>/`。

| 目录 | 谁写的 | 大小 | 删掉会怎样 |
|---|---|:---:|---|
| `shim/<摘要>/` | 每次解析 | 引擎大小（同卷硬链接时约 0） | 下次解析重建 |
| `toolchain/<摘要>/` | 每次解析 | 约 31 MB（同卷硬链接时约 0） | 下次解析重建 |
| `verified/` | 每次校验 | 几十 KB | 只会多一次哈希 |

显式清理（**停掉 DSH 之后**运行）：
> 将<dsh_profile>替换为你的profile路径，例如：`%USERPROFILE%\.dsh\profiles\<profile>`

```sh
node <dsh_profile>/node_modules/dsh-bash-native/bin/clean-state.mjs          # 只报告，不动文件
node <dsh_profile>/node_modules/dsh-bash-native/bin/clean-state.mjs --yes    # 删掉被取代的 shim/ 与 toolchain/ 缓存
```

## 📄 许可

| 内容 | 许可 | 声明与扫描 |
|---|:---:|---|
| 本插件 | **MIT** | [LICENSE](LICENSE) |
| rubash 引擎 | **MIT** | [engine/LICENSE.rubash](engine/LICENSE.rubash)、依赖扫描 [engine/THIRD-PARTY.md](engine/THIRD-PARTY.md) |
| 随包工具链 | **MIT** | uutils `coreutils`/`findutils`/`grep`/`sed`、`jaq`、`goawk`、仓库内 `posix-extra`；[toolchain/LICENSES/](toolchain/LICENSES/) 与 [toolchain/THIRD-PARTY.md](toolchain/THIRD-PARTY.md) |

---

## 🙏 参考与致谢

为 Agent 提供原生 bash 这条路上，**[oh-my-pi](https://github.com/can1357/oh-my-pi)** 是最早的先行实现之一，本插件早期针对 brush 的诊断与修法也受益于它留下的记录。
<!-- ═══════════════════════════════════════════════════════════════════════ -->
