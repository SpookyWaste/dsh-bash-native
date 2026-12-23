# rubash 的补丁

当前 pin 是 **v1.5.8**（`4baeefabb85c09d569b30a15d00558d5fdfa1189`），生效六笔：`158-001`–`158-006`。v1.5.6、v1.5.7、v1.5.8 三次发版里，`158-002`、`158-003`、`158-004` 与 v1.5.4 的文件逐字相同，只换了前缀；另外三笔在 v1.5.8 上**重切**——`158-001`（`cd.rs` 的 clippy 借用清理改了插入点两侧的上下文，插入的行不变）、`158-005`（`public_accessors.rs` 被拆成子模块，`error_report_name_with_file` 搬到 `public_accessors/diag_prefixes.rs`）与 `158-006`（v1.5.6 给 raw 控制台的多键路径加了补全列表显示，补丁新增 `RawConsole::restart_edit_line`）。六笔**没有一笔退役**：v1.5.8 原版源码仍然缺这六种行为（逐项核对见下文）。暂停的 `150-004` 仍在 `disabled/`（原因与恢复条件见该目录的 README），**不参与构建**，恢复时要按当时的 pin 重切。每一笔都带 `dsh-bash-native patch` 标记，`scripts/build-engine.mjs` 在应用后用 `git grep` 断言 `src/` 里能看到它——避免"diff 打上了但没人编译"。

## 命名规则

文件名是 `<引擎版本去掉 v 和点>-<序号>-<slug>.patch`：v1.5.8 → `158`，v1.5.4 → `154`，v1.5.2 → `152`，v1.5.1 → `151`，v1.5.0 → `150`，v1.4.3 → `143`。序号在**一个 pin 内**从 `001` 起连续编号，所以一个名字同时说明了「属于哪个 pin」与「在这个 pin 里的次序」。

- 升级 pin 时整组进新前缀：同一个问题被带到新版本的补丁保留 slug、在新 pin 里重新排序（v1.4.3 的 `143-005`、v1.5.0 的 `150-001` 就是现在 `158-001`）。
- 暂停的补丁放在本目录的 `disabled/` 子目录里：构建脚本只扫描本级、只应用 `engine.lock.json` 列出的文件，所以它不会被应用，也不会触发"多出来的补丁"那条检查。
- 退役不是留空号，而是**删文件**：`scripts/build-engine.mjs` 只应用 `engine.lock.json` 列出的那一组，并拒绝目录里多出来的、少掉的或前缀不对的文件，所以"旧补丁还留着"会在构建时立刻失败，而不是打到一个它已不认识的代码树上。
- 每个 pin 的编号都记在下面的字典里；编号在**同一个 pin 内**不复用，跨 pin 的同名由前缀区分。

## 编号字典

### v1.5.8（当前，`158-*`）

v1.5.8 上三笔**零重切**（`158-002`–`158-004`：逐笔 `git apply --check` 通过，落点与 v1.5.4 相同），三笔**重切**（`158-001`、`158-005`、`158-006`，原因见各节）。上游没有合入任何一笔的等价实现，所以编号与 v1.5.4 一一对应，没有退役。

| 编号 | 作用 | 旧平面编号 |
|---|---|---|
| `158-001` | `cd` 进背后有真实目录的虚拟根（`/tmp`、`/home`）时同步 **session cwd**（v1.5.8 仍把 cwd 放在会话状态，桥接分支只写逻辑状态） | `0005` / `143-005` / `150-001` / `151-001` / `154-001` / `158-001` |
| `158-002` | locale 族未设时，Windows 上默认 UTF-8 语义（`${#v}` 按字符、`[[:alpha:]]` 认 CJK） | `0006` / `150-002` / `151-002` / `154-002` / `158-002` |
| `158-003` | `uname`/`arch` 在 `PATH` 上没有程序时仍作答（MSYS 人设可达） | `0007` / `150-003` / `151-003` / `154-003` / `158-003` |
| `158-004` | `command -v`/`type -P` 的答案保留可执行文件后缀（v1.5.8 仍剪掉 `.exe`，剪出的路径不是文件） | 新（v1.5.1 引入的显示形态）/ `151-004` / `154-004` / `158-004` |
| `158-005` | 诊断前缀用读者名（`-c` 的名字操作数或 `bash`），不再落到按绝对路径启动时的引擎路径 | 新（1.5.1 让 `$0` 排在读者名之前）/ `151-005` / `154-005` / `158-005` |
| `158-006` | Windows 控制台 raw 编辑：长行超过窗口宽度后，重绘先回到编辑行首行再清除/重写，不再把 prompt+缓冲逐键堆叠到下一行；补全列表写在编辑行下方后，编辑行从当前行重新开始 | 新（v1.5.4 引入）/ `154-006` / `158-006` |

暂停的 `150-004`（`chmod`/`mkfifo`）仍在 `disabled/`，而且仍是按 v1.5.0 切的；恢复时先按当时的 pin 重切，见 `disabled/README.md`。

### v1.5.4（历史，`154-*`，文件已删除）

v1.5.4 上前五笔零重切（落点与 v1.5.2 相同），`154-006` 为该 pin 新增。升级到 v1.5.8 时 `154-002`–`154-004` 改名为 `158-002`–`158-004`，`154-001`、`154-005`、`154-006` 重切为 `158-001`、`158-005`、`158-006`，六个旧文件随之删除。

### v1.5.2（历史，`152-*`，五笔文件与 `154-*` 逐字相同）

v1.5.2 上五笔同样是**零重切**（落点与 v1.5.1 相同），本 pin 只换了前缀；内容与上面的 `154-*` 表逐项相同，不再重复。

### v1.5.1（历史，`151-*`，五笔原文沿用为 `152-*` 与 `154-*`）

| 编号 | 作用 | 旧平面编号 |
|---|---|---|
| `151-001` | `cd` 进背后有真实目录的虚拟根（`/tmp`、`/home`）时同步 **session cwd**（1.5.1 仍把 cwd 放在会话状态，桥接分支只写逻辑状态） | `0005` / `143-005` / `150-001` |
| `151-002` | locale 族未设时，Windows 上默认 UTF-8 语义（`${#v}` 按字符、`[[:alpha:]]` 认 CJK） | `0006` / `150-002` |
| `151-003` | `uname`/`arch` 在 `PATH` 上没有程序时仍作答（MSYS 人设可达） | `0007` / `150-003` |
| `151-004` | `command -v`/`type -P` 的答案保留可执行文件后缀（1.5.1 会剪掉 `.exe`，剪出的路径不是文件） | 新（1.5.1 引入的显示形态） |
| `151-005` | 诊断前缀用读者名（`-c` 的名字操作数或 `bash`），不再落到按绝对路径启动时的引擎路径 | 新（1.5.1 让 `$0` 排在读者名之前） |

### v1.5.0（历史，`150-*`，三笔已被 `151-*`/`152-*`/`154-*` 取代）

| 编号 | 作用 | 状态 |
|---|---|---|
| `150-001` | 同 `154-001` | 升级到 v1.5.1 时重切（`cd.rs` 的桥接分支被 G-02 会话 cwd 重构与 #3788 探测改造挪动）；v1.5.2 与 v1.5.4 只改名 |
| `150-002` | 同 `154-002` | 升级到 v1.5.1 时改名，原文未变；v1.5.2 与 v1.5.4 只再改名 |
| `150-003` | 同 `154-003` | 升级到 v1.5.1 时改名，原文未变；v1.5.2 与 v1.5.4 只再改名 |
| `150-004` | `chmod`/`mkfifo` | 仍暂停在 `disabled/`，未随 v1.5.1/v1.5.2/v1.5.4 重切 |

### v1.4.3（历史，`143-*`，文件已删除）

v1.4.3 那一组的原文与说明在 git 历史里（`v0.3.x` 及更早的 `patches/rubash/`）。

| 编号 | 作用 | 状态 |
|---|---|---|
| `143-001` | 数据位（grep/sed/awk 的模式、脚本、程序文本）对**所有**子进程类生效 | 退役：上游 PR [#2069](https://github.com/unixwin/rubash/pull/2069) / issue #2063，带署名与我们的单测 |
| `143-002` | 启动时丢弃 Unicode 表示不了的环境项，而不是 panic | 退役：上游 PR [#2070](https://github.com/unixwin/rubash/pull/2070)，并扩到库/Session 摄入面 |
| `143-003` | `RUBASH_FILE_COMMANDS_FROM_PATH`：指定哪些进程内文件命令改从 `PATH` 执行 | 退役：症状面由上游以「让位」机制修掉（#1636/#1462/#2065/#2066，PR #2074/#2077）；开关归上游 #2036 的注册表 `enable` 字段，本插件侧整条策略面已删除 |
| `143-004` | 末段管道的抽干线程在进程内生产者**之前**启动 | 退役：上游 `rubash#2244`，1.5.0 内已带回归 |
| `143-005` | `cd` 进有真实目录的虚拟根时让进程也跟着走 | 被 `150-001`（今 `151-001`）取代（1.5.0 改成 session cwd，实现重写） |

### 旧平面编号对照

2026-11-03 之前的文档与提交信息用的是不带版本前缀的 `0001`–`0005`（v1.4.3 那组）；升级到 1.5.0 的当次提交短暂用过 `0005`–`0008`。对照：

| 旧编号 | 现编号 |
|---|---|
| `0001` | `143-001` |
| `0002` | `143-002` |
| `0003` | `143-003` |
| `0004` | `143-004` |
| `0005` | `143-005`（→ `150-001` → `151-001` → `154-001`） |
| `0005`–`0008`（1.5.0 当次） | `150-001`–`150-004` |

## 158-001-cd-into-virtual-roots-with-a-real-directory.patch

**症状**（对未打补丁的 1.5.0 实测；1.5.1、1.5.2、1.5.4 与 1.5.8 的桥接分支原文未改，行为相同）：

```
cd /tmp; pwd                                    # /tmp
cd /tmp; node -e 'console.log(process.cwd())'   # 仍是 cd 之前的目录
cd /tmp; ls                                     # 列出的还是 cd 之前的目录
cd /tmp; cat rel.txt                            # 找不到 rel.txt
```

**根因**：1.5.0 把 cwd 从进程状态改成会话状态（`builtins/cd.rs` 的 G-02 注释：`*cwd = physical`），但虚拟根桥接分支没有同步改造；1.5.1 重写的是普通目录的移动路径，桥接分支只多写了一个 `*logical_cwd`。`logical_posix_test_dir`（1.5.8 的 `cd.rs:1237`）对 `/`、`/bin`、`/etc`、`/tmp`、`/usr` 这五个名字返回 `Some`，调用点（`cd.rs:316-365`）只写 `PWD`/`OLDPWD`/`DIRSTACK`/`__RUBASH_PHYSICAL_PWD` 就 `return`，**不碰 `*cwd`**。1.4.3 时代我们用 `env::set_current_dir` 补救，在会话 cwd 模型里已经没有意义——子进程拿的是 session cwd，不是进程 cwd。

**改法**：在 `refresh_dirstack_top` 之后、写 `__RUBASH_PHYSICAL_PWD` 之前补一次会话 cwd：

```rust
if logical_dir != "/" && target.path.is_dir() {
    *cwd = crate::executor::path::canonicalize_native(&target.path)
        .unwrap_or_else(|_| target.path.clone());
}
```

**边界**：`/` 保持"只改逻辑状态"——没有配置 shell root 时它不指向任何唯一目录；`/usr`、`/etc`、`/bin` 没有真实目录可去，桥照旧；`pushd`/`popd` 不在这一笔里（1.5.0 的 pushd 已经比 1.4.3 更接近正确，但 `pwd -P` 与 `popd` 仍与 GNU 有差）。显示语义不变：`pwd`、`$PWD`、`pwd -P`、`cd -` 仍是 `/tmp`。

**v1.5.8 重切**：插入点两侧的 `shell_pwd_display_path(&logical_dir)` 被 clippy 的借用清理改成 `shell_pwd_display_path(logical_dir)`，补丁的上下文不再逐字匹配；插入的行与 1.5.4 完全相同，`cd` 内建的 `cwd: &mut PathBuf` 也没变。

**验证**：`test/test-brush-regressions.mjs` 的 `engine 154-001` 用例；语料 `cd-tmp-reaches-a-relative-operand`；`cd /tmp; node -e 'process.cwd()'` 落在 `%TEMP%`。

**上游化**：这是上游自己 `logical_posix_test_dir` 的漏判（桥的 TODO 仍在代码里），按 issue 提交，附 `cd /tmp` 的三条实测与 `pushd` 的现状。

## 158-002-default-a-unset-locale-family-to-utf-8-on-windows.patch

**症状**（1.5.4 原版源码实测，未设 `LC_ALL`/`LC_CTYPE`/`LANG`；1.5.8 原版源码相同）：

```
v=中文; echo ${#v}                      # 6（1.4.3 是 2：按字节而不是按字符）
case 中 in [[:alpha:]]*) echo alpha;;   # other（CJK 不算字母）
v=中文abc; echo "${v:0:2}"              # 切出半个字符
```

**根因**：`locale_name_selects_utf8("")` 返回 `false`（1.5.8 的 `src/locale.rs:377`，按 GNU 语义把"未设 locale 族"解释成 C locale），而 `init_locale()` 只在 `#[cfg(unix)]` 分支做事；1.4.3 的 `locale_request_active()` 对空名字返回 `true`，所以 1.4.3 默认就是 UTF-8。Windows 没有 POSIX locale archive 可解析，而本引擎又专门保留 MSYS 人设（UTF-8 是脚本生态的默认假设），这个默认值对本部署是回归。

**改法**：空名字在 Windows 上返回 `true`：

```rust
if name.is_empty() {
    return cfg!(windows);
}
```

**边界**：显式写 `LC_ALL=C`、`LC_ALL=POSIX` 或任何命名 locale 仍然生效（包括 `C.UTF-8`）；非 Windows 保持 C 默认不变。

**验证**：`src/verify.ts` 的签名事实（`${#v} == 2`）从"拒绝引擎"变成"通过"；语料里中文相关用例；`LC_ALL=C` 下仍按字节（与 GNU 一致）。

**上游化**：这是上游 1.5.0 locale 大改的副作用，按 issue 提交（请上游给 Windows 一个「locale 族未设 → UTF-8」的默认或开关）。

## 158-003-identity-tools-answer-without-a-path-program.patch

**症状**（1.5.4 原版源码，随包配置：工具链在 `PATH` 上；1.5.8 相同）：

```
uname -s      # bash: line 1: uname: command not found（rc=127）
arch          # 同上
```

**根因**：1.5.0 把所有进程内仿真改成 GNU findcmd 模型——名字在 `PATH` 上解析不到就让位给一次必然失败的 spawn。`uname`/`arch` 的行是 `ScriptYield/FailClosed`（1.5.8 的 `src/executor/command_registry.rs:638`、`:653`，与 1.5.4 相同），而本插件的工具链**按设计不发布**这两个名字（`src/toolchain.ts` 的 `ENGINE_BUILTINS`，理由正是"身份不外包给 PATH"），于是 MSYS 人设不可达。上游 `docs/builtins.md` 自己也写着 rubash#154「身份不外包给 PATH」，与注册表的不可解析轴自相矛盾。

**改法**：两行的不可解析轴改为 `Unchecked`（注册表语义：即使解析不到也作答）。可解析轴保留 `ScriptYield`：`PATH` 上的同名脚本仍会运行（nvm 的 mock `uname` 就是这个形状），native image 解析仍是进程内人设。

**边界**：只在"名字完全解析不到"时改变行为；有真实 `uname.exe` 时与 v1.5.4 原逻辑一致（进程内人设优先）。

**验证**：`node -e "readEngineVersion(...)"`（`src/verify.ts`）从两条失败事实降到一条（locale）；`uname -s` = `MSYS_NT-…`、`arch` = `x86_64`；`test/test-package.mjs` 的 persona 断言。

**上游化**：按 issue 提交，建议 `Unchecked`，或按 #2036 的注册表 `enable` 字段给宿主一个开关。

## 158-004-command-lookup-names-the-real-file.patch

**症状**（1.5.4 与 1.5.8 原版仍如此，随包配置；1.5.0 正常）：

```
command -v grep                    # /c/Users/…/tools/bin/grep（该文件不存在，盘上是 grep.exe）
cp "$(command -v grep)" /tmp/g     # cp: cannot stat '/c/…/grep': No such file or directory
```

**根因**：1.5.1 引入、1.5.8 未改的 `drop_exe_probe_suffix`（1.5.8 的 `src/executor/path.rs:1650`）为了模仿 Git Bash 的显示（MSYS 把 `cat.exe` 显示成 `/usr/bin/cat`）把探测到的 `.exe` 后缀剪掉。MSYS 的 `/usr/bin/cat` 是真实文件（它有 POSIX 层），而本部署的 `PATH` 只有 `<name>.exe`：剪出来的路径打不开，`cp`/`cat`/`test -e` 这类把 `command -v` 结果当文件名用的惯用式全部失败。

**改法**：`drop_exe_probe_suffix` 原样返回 `display`（保留搜索解析到的真实文件名），并在注释里写明这是本部署的契约：GNU 的 `command -v` 答案就是每条 spawn 路径交给 `execve` 的文件名（`execute_cmd.c:5810`），从不是剪过的显示串。

**边界**：`type -a`/`hash -t` 也改用带后缀的真实名（与 1.5.0 一致）；用户显式写 `grep.exe` 的行为不变；非 Windows 分支不经过这个函数。

**验证**：语料 `argv-tmp-program-path-executes`、`process-relative-path-command`；`test/test-argv-semantics.mjs` 的 `argv-tmp-program-path-executes`；`test/test-package.mjs` 的 `a relative command path` 两条。

**上游化**：按 issue 提交，说明「显示串必须是可打开的文件名，否则 `$(command -v x)` 作为路径使用的惯用式全部失效」，附 `cp "$(command -v grep)"` 的实测；上游若坚持 MSYS 显示，需要给宿主一个开关。

## 158-005-diagnostics-name-the-reader-not-the-install-path.patch

**症状**（1.5.4 与 1.5.8 原版仍如此，按绝对路径启动；1.5.0 与 "bash" 作 argv[0] 的 GNU 都是 `bash:`）：

```
D:/.../engine/win32-x64/rubash.exe -c 'nosuchcmd'
# 1.5.1/1.5.4: /d/…/rubash.exe: line 1: nosuchcmd: command not found
# 1.5.0: bash: line 1: nosuchcmd: command not found
```

**根因（两处）**：

1. **读者名的种子变了**：`-c` 没有名字操作数时，1.5.0 把 `__RUBASH_SCRIPT_NAME` 写成固定的 `bash`（`main.rs` 与库入口 `invocation.rs` 两个孪生站点），1.5.1 改为转发宿主的 `$0`/argv[0]（rubash#2714「owner decision D1」，理由是与 GNU 的 `$0` 对齐），1.5.2–1.5.8 未改；1.5.8 的 #3355 只补了「存在但为空的 `$0` 保持为空」的分支，按绝对路径启动的部署仍得到安装路径。
2. **诊断链的优先级变了**：`error_report_name_with_file`（1.5.8 起在 `src/executor/public_accessors/diag_prefixes.rs`）与 `builtin_diag::error_report_name`（`src/executor/builtin_diag.rs`）在文件名为空时先返回 `$0`（`BASH_ARGV0`）原串，再到读者名。

两条合起来，按绝对路径启动的部署（本插件）每条诊断都以安装路径开头。1.5.0 的诊断链读读者名，因此在默认情形打印 `bash: line 1:`，显式名字操作数仍然生效。

**改法**：两个种子站点回到 1.5.0 的 `executor.set_env("__RUBASH_SCRIPT_NAME", "bash")`（`$0`/`BASH_ARGV0` 不动，仍是 argv[0] 或显式操作数）；两个诊断函数在文件名之后、`$0` 之前插一步 `__RUBASH_SCRIPT_NAME`（非空才用）。`file_name`（BASH_SOURCE）检查仍在最前，脚本与 source 出来的文件仍用文件名。

**边界**：显式 `-c` 名字操作数照旧命名诊断（`custom: line 1: …`）；交互式走 `interactive_shell_basename`（两版都是 `rubash.exe:`）不受影响；`$0=` 赋值、`exec -a` 这类不再改写诊断前缀（与 1.5.0 相同，与 GNU 在自定义 argv[0] 下不同）。

**v1.5.8 重切**：`public_accessors.rs` 被拆成 `parse_diagnostics`、`pipestatus`、`diag_prefixes` 等子模块，这一笔的 hunk 搬到 `diag_prefixes.rs`（插在 `file_name` 检查之后、#3355 的 `$0` 载体循环之前）；`main.rs`、`invocation.rs` 的两处种子臂与 `builtin_diag.rs` 的 hunk 原样应用。

**验证**：`rubash.exe -c 'nosuchcmd'` → `bash: line 1:`；`-c 'nosuchcmd' custom` → `custom: line 1:`；全套 `npm test` 与语料（两份基线里的 `bash: line 1:` 记录因此保持原样）。

**上游化**：按 issue 提交，标题是「诊断前缀把默认 argv[0] 的绝对路径当读者名」，附三组 `-c` 形状（无名字 / 有名字 / 绝对路径名字）与 1.5.0 的对照；建议上游给宿主一个「读者名用 persona 还是 argv[0]」的开关，或至少在文档里写明 D1 决策会让按绝对路径启动的嵌入式宿主在每条诊断里带上安装路径。

## 158-006-conpty-long-line-redraw.patch

**症状**：在 DSH 侧栏终端里输入一条长命令（prompt + 命令超过窗口宽度），每多输入一个字符就多出一整行 `rubash.exe-5.3# <命令>`，命令本身只执行一次；短命令正常。截图里同一条命令出现四遍，长 ASCII 命令可重复几十遍。PowerShell 在同一 PTY 中没有这个现象，所以问题在引擎的 Windows raw 控制台行编辑，不在 ConPTY、ACL runner 或终端组件。

**根因**：`run_interactive_stdin` 在 `stdin_is_tty` 时走 `console_readline::RawConsole`，每收到一个 key 就调用 `redraw_line`。`redraw_line` 用 `\r` 回到行首，但 Windows 控制台把超过窗口宽度的编辑行折成多行后，`\r` 只回到**当前折行**的行首，不是整个编辑行的首行。于是从越过窗口宽度的那一个字符起，每次重绘都把 prompt+缓冲追加在下一行，命令本身仍然只执行一次。

**改法**：`RawConsole` 记录窗口列数（`GetConsoleScreenBufferInfo` 的 `srWindow`）和上一次绘制的光标行（相对于编辑行首行）。新的 `redraw` 先上移 `prev_cursor_row` 行回到编辑行首行，`\r` + `\x1b[J` 清掉旧帧，写 prompt+buffer，再按显示宽度（`char_width` 的 CJK/组合字符表）把光标移到编辑点；`enable` 在每次新 prompt 时刷新列数并清零行状态。`script_driver` 的两个控制台重绘点改调 `con.redraw`，Unix tty 路径的 `redraw_line` 不动。

**v1.5.8 重切**：v1.5.6（#4439）给 raw 控制台的**多键路径**加了补全列表——匹配列表以 `\r\n{list}\r\n` 写在编辑行下方，GNU readline 的做法是让编辑行在列表下方重新开始。补丁的 `redraw` 会先上移到「上一次编辑行首行」，这个假设在列表写完后不成立（会画进列表里），所以新增 `RawConsole::restart_edit_line`（把记录的行偏移归零；非 Windows 桩为空操作），在列表写入后、重绘前调用。单键路径（第一个 hunk）与 `console_readline.rs` 的主体不变。

**边界**：只改 Windows raw 控制台分支；管道/重定向和 Unix tty 路径不变。prompt 仍由原路径打印，`redraw` 只负责重绘；多行 PS1 的末行语义不变；窗口 resize 时下一次 `enable` 会刷新列数。`\x1b[J` 清掉编辑行以下的屏幕内容，这是编辑行位于屏幕底部时的正常行为。

**验证**：在真实 ConPTY 里用修好的 `rubash-test.exe -i` 跑 `echo aaaa…`（128 个 a，窗口 93 列）与包含中文/emoji 的长命令：修复前重复约 40 次 / 4 次，修复后各只出现一次；长输出（250 个 b）仍正常换行；退格后执行 `echo hello` 也正常。`cargo build --release --locked` 通过；完整 `npm test` 与语料在构建后重跑。

**上游化**：按 issue 提交，标题是「Windows ConPTY raw 编辑在长行越过窗口宽度后逐键堆叠 prompt」，附同一条 128 字符命令在 40/72/120 列下的原始 ConPTY 字节与 PowerShell 对照；上游若暂不处理，本 pin 保留这一笔。

## 150-004-file-commands-with-no-external-implementation.patch（暂停，文件在 `disabled/`；按 v1.5.0 切，未随 v1.5.1/v1.5.2/v1.5.4/v1.5.8 重切）

> ⚠️ **这一笔当前不生效**。保留本节是为了恢复时不用重写理由；暂停原因与恢复条件见 `disabled/README.md`。

**症状**（v1.5.0 原版实测；1.5.8 的注册表行未改，症状不变——恢复这一笔前要在当前 pin 的源码上重新核对行号，并按当时的 pin 重切）：

```
chmod +x f.sh   # bash: line 1: chmod: command not found（rc=127）
mkfifo p        # bash: line 1: mkfifo: command not found（rc=127）
```

**根因**：`chmod`/`mkfifo` 的行是 `Replace/FailClosed`（`command_registry.rs:745`、`:790`），且 `handle_external_file_builtins` 的门闸用的是裸谓词 `emulated_external_stands_down`（`external_file_builtins.rs:22`）而不是注册表的双轴策略。这两个名字在无 MSYS 的 Windows 上**不可能有外部实现**：uutils 不发布 Windows 版 `chmod`（没有权限位）与 `mkfifo`（需要命名管道），本仓库的工具链注释早就记着"把它们送到 PATH 会把 `chmod +x` 变成 command not found"。

**改法**：两行改 `Unchecked`；同时把文件内置命令的门闸改成 `self.registered_stand_down(name)`，让注册表的双轴策略在这一面真正生效。`FailClosed` 的行行为完全不变（策略在"不可解析"时与裸谓词等价），`Replace` 的行在有程序时仍是进程内副本作答。

**边界**：有真实程序时行为不变；`xargs chmod`/`find -exec chmod` 仍会执行 `PATH` 上的程序（如果有）；本插件的工具链提供 `cat`/`rm`/`cp`/`mkdir` 等，故只有 `chmod`/`mkfifo` 受这一笔的"不可解析也作答"影响。

**验证**：`chmod +x f.sh` rc=0、`mkfifo p` 落盘；语料与 `test/test-package.mjs` 的 rm/cat 行为不变。

**上游化**：与 `150-003` 合并成一个 issue（同一类：无 MSYS 部署里"不可解析"不等于"GNU 的 not found"）。提交时还要同步改注册表的两条一致性断言（`command_registry.rs` 里「row-level Unchecked 必须为空」的测试与 per-face 记录表）。

## 升级 rubash 时

`scripts/build-engine.mjs` 每次构建都会 `git reset --hard` 到 pin，然后**按 `engine.lock.json` 的 `patches` 顺序**应用本目录的补丁——不是按目录里有什么。它先核对：列出的文件都在、目录里没有多出来的、每个文件名都带当前 pin 的版本前缀（`v1.5.4` → `154-`）。补丁若与新的 pin 冲突会在这里失败，而不是产出一个行为不对的引擎。

换 pin 时的检查清单：

1. 逐笔对照上游。上游合入后，删除对应的 `.patch`，把编号写进「编号字典」的历史表（同一个 pin 内的编号不复用），并在 `engine.lock.json` 的 `note`/`why` 里更新原因。
2. 留下来的补丁整组进新前缀（`150-001` → `151-001` → `152-001` → `154-001`；最近两次只改前缀），slug 不变、序号在新 pin 内重排；`engine.lock.json` 的 `patches` 数组同步。
3. 改完 lock（`tag`/`ref`/`patches`/`note`/`why`）再跑构建脚本；它只重写 `artifact`，手写字段会被保留。
4. 暂停某一笔时把它移到 `disabled/` 并从 lock 的 `patches` 删掉，同时在字典里标"暂停"；恢复时反向操作。
5. 构建后必须重跑 `scripts/license-scan.mjs --checkout=<checkout>`（`Cargo.lock` 可能变）与全套 `npm test` + 语料。
