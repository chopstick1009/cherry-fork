# Workspace Notes

**强制要求：每次开始本仓库的新任务，必须先完整读取本文件，再调查或修改代码。每一次踩坑都必须记录在本文件中，不以是否新颖、是否已知、是否最终解决为条件。** 踩坑包括非预期的命令/构建/测试/运行失败、返工、以及需要临时绕行才能继续的情况。发现时就补记；若同一问题再次发生，在原条目下追加本次日期、现象和处理结果，不得因为已有说明而省略。只记录已核实事实，不把猜测写成根因。发现可复用的架构模式也记在本文件，但详细规范优先链接正式架构文档，避免复制第二套规范。

## 功能速查：聊天消息的划线、想法与追问

三者共用消息选区工具栏。选中原文后，点「划线」会立即保存。点「想法」或「追问」会先打开编辑框，填写内容后保存。**2026-12-25 起点击白色虚线的普通划线没有任何反应（不弹编辑框、不打开右侧批注栏）；点击已有想法或追问仍会弹编辑框并打开右侧批注栏定位该条。**

| 要找的行为 | 源码入口 |
| --- | --- |
| 选中文字后出现哪些按钮，什么时候可以点 | [选区工具栏](../src/renderer/components/TextSelectionToolbar.tsx)通过 `runAnnotationAction` 分派选中的操作，对应 `underline`、`thought`、`followup`。 |
| 划线位置不对、重新打开后找不到原文、点线没反应 | [原文锚点](../src/renderer/components/chat/messages/annotations/annotationAnchor.ts)负责把选区记成消息位置，并在重绘后还原范围。[消息批注控制器](../src/renderer/components/chat/messages/annotations/MessageAnnotationsContext.tsx)用这些范围绘制高亮、判断点击命中了哪条批注。线型与颜色见[聊天样式](../src/renderer/assets/styles/index.css)中的 `::highlight(chat-annotation-underline)`。 |
| 划线弹窗的复制和删除，想法或追问的输入框、拖动和分割条 | 三种弹窗共用[消息批注编辑器](../src/renderer/components/chat/messages/annotations/MessageAnnotationEditor.tsx)。弹窗尺寸与交互从这里查，原文区和输入区的布局见[聊天样式](../src/renderer/assets/styles/index.css)中的 `.chat-annotation-editor-body`。 |
| 右侧笔记列表、定位原消息、导入追问、删除批注 | 从[话题右侧面板](../src/renderer/pages/home/components/TopicRightPane.tsx)查列表和操作入口。列表项（`AnnotationEntry`）点击选中后才出现删除按钮，走 DELETE `/annotations/:id` 并刷新该话题批注列表，删除后清除选中。[追问导入](../src/renderer/components/chat/messages/annotations/annotationFollowups.ts)构造包含完整原文和问题的 `promptText`。草稿及已发消息的短预览在[引用组件](../src/renderer/components/composer/tokenView/ComposerToken.tsx)的 `QuoteComposerToken` 中处理。 |
| 创建划线/想法/追问后右侧批注栏是否自动弹出（2026-12-18 起不再弹出） | [消息批注控制器](../src/renderer/components/chat/messages/annotations/MessageAnnotationsContext.tsx) 的 `createFromSelection` 不再 emit `OPEN_MESSAGE_ANNOTATIONS`；`handleClick` 的命中测试排除 `kind === 'underline'`（2026-12-25 起点击普通划线完全无反应），点击已有想法/追问仍 emit（带 `annotationId`），由[话题右侧面板](../src/renderer/pages/home/components/TopicRightPane.tsx) 的 `TopicAnnotationPaneOpener` 打开侧栏并定位该条。 |
| 划线、想法或追问保存后丢失 | 从[批注 DataApi 处理器](../src/main/data/api/handlers/annotations.ts)跟到[批注数据服务](../src/main/data/services/AnnotationService.ts)，再查 [SQLite 表定义](../src/main/data/db/schemas/annotation.ts)。 |

## 功能速查：用户头像形状、头像清晰度和空会话问候图标

- 用户头像的圆角比例：左上角可见轮廓由 [Sidebar](../src/renderer/components/Sidebar/Sidebar.tsx) 的 `size-7.5`（30px）span + `rounded-lg`（10px = 33%）裁出，[UserAvatar](../src/renderer/components/Sidebar/primitives.tsx) 内层也改为 `rounded-[33%]`。[头像菜单](../src/renderer/components/UserAccountPanel.tsx)的 20px 头像和[设置个人信息](../src/renderer/components/UserProfileEditor.tsx)的 80px 头像（含 emoji 与摄像头遮罩）使用同一比例。改比例时三处要同步；别按原来的 `rounded-[6px]`/26 去推 23%。
- 头像清晰度：renderer 的 [`prepareEntityImageBytes`](../src/renderer/utils/image.ts) 和 main 的 [`transcodeToEntityWebp`](../src/main/utils/image.ts) 把实体图片 cover-crop 成 256×256 WebP（`ENTITY_IMAGE_DIMENSION`）。原来两边都是 128。旧已存头像仍是 128，需要重新上传原图。
- 空会话问候图标：[ConversationGreeting](../src/renderer/components/chat/shell/ConversationGreeting.tsx) 默认且只显示固定 emoji `💭`（用户点名的“云”），不再接收/渲染助手头像；标题仍来自 `chat.home.welcome_title`。
- 顶栏加号：**当前逻辑（2026-12-18 下午按用户要求调整）**——[AppShellTabBar](../src/renderer/components/layout/AppShellTabBar.tsx) 的 `handleOpenCurrentTabInNewTab` 不再 `POST /topics` 新建会话，而是把当前活动标签页的会话 URL 以 `forceNew` 复制到追加在末尾的新标签页（连同 title/icon/metadata/type）。同一个窗口里新增一个标签页，仍不新开窗口。历史上有两轮澄清：先被误读成 `tab.detach` 新窗口并撤回；随后用户进一步说明要打开“原来的会话”，加号从“新建对话”改为“在新标签页打开当前会话”，细节见 2026-12-18 下午条目。

## 已知问题与处理办法

### 2026-11-30：纯聊天精简的构建与配置返工

- **现象**：删除 Renderer 页面后，首次构建仍引用划词窗口的四个 HTML 入口，构建报告 unresolved entry。删除入口后，第二次编辑 Electron Vite 配置时只读取了前 230 行并整文件写回，导致配置被截断。
- **已确认处理**：从 HEAD 恢复完整的 electron.vite.config.ts，使用精确文本编辑移除划词、小程序主题资产、快捷助手和截图的构建入口，再运行 Oxfmt。最终 pnpm typecheck 和 pnpm build 均通过。
- **边界决定**：移除了纯 UI 入口和不再使用的 Renderer 宿主。文件处理、模型翻译配置、MCP、技能、归档及内部 Agent 数据契约仍被聊天或保留设置使用，因此继续保留。
- 后续按用户补充要求移除了 MCP 设置、MCP 市场、MCP Renderer 页面和 Composer MCP 工具。主进程 MCP 服务、API Gateway MCP 代理、Agent 关联数据和历史 schema 仍属于共享跨进程层，未在本轮删除。

### 2026-11-30：fork 继承上游 GitHub Actions 定时任务

- **现象**：fork `chopstick1009/cherry-fork` 的每日 CI 和 E2E 定时运行。CI 在 `Check formatting` 失败，E2E 构建成功后在 Windows/macOS 的桌面回归和 smoke 阶段失败。
- **已确认原因**：定时任务属于上游 `CherryHQ/cherry-studio` 的持续检查。fork 没有上游的持续回归环境和凭据，定时 E2E 不适合作为个人 fork 的自动任务。CI 还发现全仓 Oxfmt 报告三个文件，另有一个未被任何源码引用的生成版 `electron.vite.config.1795303098697.mjs`。
- **已验证处理**：删除 `.github/workflows/ci.yml` 和 `.github/workflows/e2e-regression-test.yml` 的 `schedule` 触发，保留 push、pull request 和手动触发。删除未引用生成版配置文件后，只对 `package.json` 和 `src/main/services/TrayService.ts` 应用 Oxfmt，整库格式检查通过。
- 用户随后明确不需要这些自动检测，因此删除了 CI、E2E、CI Performance、CI 关闭 PR 取消和基础分支变更重跑这五个工作流，以及仅供它们使用的 `setup-validation` composite action。发布、同步和其他非测试自动化工作流仍保留。

### 2026-11-30：GitHub SSH 推送连接被端口 22 重置

- **现象**：本地签名提交已完成，使用 GitHub SSH 端口 22 推送时收到 `Connection reset by 20.6.7.17 port 22`，远端没有更新。
- **处理方向**：重试前先确认本地提交和远端分支状态，改用 GitHub SSH over 443 的 `ssh.github.com:443` 入口，并在推送后用 `ls-remote` 核对远端 SHA。

### 2026-11-23：当前 PowerShell 环境找不到 `gpg` 和 `gh`

- **现象**：提交/推送前检查工具时，PowerShell 提示 `gpg` 和 GitHub CLI `gh` 不是可识别的命令。
- **已确认影响**：不能直接使用 GPG 完成仓库要求的签名提交；也不能通过 `gh auth status` 检查 GitHub CLI 登录状态。
- **已验证替代**：使用现有 SSH 私钥修复 ACL 后，`ssh -T git@github.com` 认证成功。Git 可用 `-c gpg.format=ssh` 和 `-c user.signingkey=<SSH 私钥>` 创建 SSH 签名提交，使用临时 `gpg.ssh.allowedSignersFile` 验证签名，并通过明确的 `git@github.com:<owner>/<repo>.git` 地址推送。`gh` 仍不可用，因此不要声称 `gh auth status` 已验证。

### 2026-11-23：Windows SSH 私钥 ACL 过宽导致 GitHub 拒绝密钥

- **现象**：`ssh -T git@github.com` 报 `UNPROTECTED PRIVATE KEY FILE`，指出 `C:/Users/26935/.ssh/id_orangePur` 的权限对 `Everyone` 过宽，随后 GitHub 返回 `Permission denied (publickey)`。
- **已确认影响**：当前 SSH 远端认证尚未通过；不能假设 Git push 已认证。`git verify-commit` 也因缺少 `gpg.ssh.allowedSignersFile` 配置无法验证已有 SSH 签名。
- **已验证处理**：对密钥运行 `icacls <private-key> /inheritance:r`，保留 `SYSTEM`、`Administrators` 和当前用户权限；确认 ACL 不再含 `Everyone` 后，`ssh -T git@github.com` 成功认证为 `chopstick1009`。不得把私钥内容输出到终端或提交。
- **本次复发记录**：仅用 `icacls /remove Everyone` 移除了显式 ACE，但 `Everyone` ACE 由父目录继承，SSH 仍拒绝密钥。先移除 ACL 继承再核验最终 ACL 才解决。

### Windows 便携包构建遇到 NSIS `elevate.exe` 跨盘复制失败

- **现象**：`pnpm build:win:dev` 完成应用编译和 `win-unpacked` 后，在 electron-builder 生成 `portable` 产物时报错：`UNKNOWN: unknown error, copyfile ...\nsis-3.0.4.1...\elevate.exe -> ...\resources\elevate.exe`。
- **根因**：本机 `C:\Users\...\AppData\Local\electron-builder\Cache` 的 NSIS `elevate.exe` 被 Windows EFS 加密。electron-builder 从 C 盘缓存跨盘复制到 D 盘打包目录时失败。D 盘目标目录权限和空间正常；不是源码编译错误。
- **已验证处理**：将 electron-builder 缓存指定到 D 盘未加密目录后重新运行打包，NSIS 工具在该目录重新下载，便携包构建成功：

  ```powershell
  $env:ELECTRON_BUILDER_CACHE = 'D:/cherry-fork/.context/cherry-electron-dev/electron-builder-cache-plain'
  $env:CHERRY_DEV_PORTABLE_OUTPUT_DIR = 'D:/cherry-fork/.context/cherry-electron-dev/package-build-<标签>'
  pnpm build:win:dev
  ```

- 不要尝试直接复制/解密被 EFS 保护的全局缓存文件；已验证 `Copy-Item` 和 `cipher /d` 都失败。将构建缓存切到 D 盘是已验证方案。

### 开发版便携包、唯一数据区和桌面快捷方式

- `pnpm build:win:dev` 使用 [electron-builder.dev.config.cjs](../electron-builder.dev.config.cjs) 生成 Windows x64 `portable` EXE；`CHERRY_DEV_PORTABLE_OUTPUT_DIR` 可指定包输出目录。
- [register-dev-portable-profile.cjs](../scripts/packaging/register-dev-portable-profile.cjs) 要求现有数据库存在，并在用户级 BootConfig 中将**该 EXE 的完整路径**映射到 `D:\cherry-fork\.context\cherry-electron-dev\package\data`。映射按 EXE 路径记录；更换输出 EXE 路径后必须运行该注册脚本（打包脚本会自动运行）。
- 打包前确认共享数据区存在，打包后检查 `~/.cherrystudio/boot-config.json` 中当前 EXE 的 `app.user_data_path` 映射。不要清理、重建或迁移这份数据目录来处理普通打包问题。
- 桌面开发版快捷方式应直接指向新便携 EXE，图标使用 `D:\FireFox\cherry-studio.ico`。开发版与原版快捷方式必须保持区分；不要改动 `Cherry Studio.lnk` 的原版目标。
- 新旧开发包共用同一数据区。更新快捷方式后，先退出旧开发包，再启动新包，避免旧单实例接管启动请求或两个进程并行访问同一数据库。

- **2026-11-27 启动复验**：打包后验证 ASAR 内容与 D 盘数据映射，再更新开发版快捷方式。用快捷方式启动时，便携启动器先解包，本轮约 41 秒启动 Electron 子进程。以主窗口句柄、响应状态和 renderer 的 `--user-data-dir` 核对启动结果。仅看到启动器进程时继续观察解包进度。
- 本日晚间从 Agent 终端启动便携包时，启动器解压后以 0 退出且没有窗口。直接给包内 Electron 传 `--enable-logging=stderr` 得到 `bad option` 和退出码 9。用 `node -p "process.env.ELECTRON_RUN_AS_NODE"` 查到子进程继承了 `1`。仅在启动命令的 PowerShell 进程执行 `[Environment]::SetEnvironmentVariable('ELECTRON_RUN_AS_NODE',$null,'Process')`，再打开开发版快捷方式，主窗口响应正常，两个 renderer 指向已有数据目录。
- **2026-12-01 启动复发**：纯聊天精简完成后重新生成了 `package-build-chat-only-20261130`，但桌面 `Cherry Studio Dev.lnk` 仍指向旧的 `package-build-verified-20261127`，所以用户点击桌面入口看不到代码变化。更新快捷方式并注册相同的 `package/data` 后，旧包单实例仍接管了第一次新包启动。只退出已核实的旧便携启动器和主进程，再启动新快捷方式，确认 launcher、主窗口和窗口句柄均来自 `package-build-chat-only-20261130`，窗口响应正常。每次源码或配置大改后必须重新打包、更新快捷方式，并先退出旧开发包。
- **2026-12-17 启动复发（Electron 以 Node 模式退出）**：从 Agent 终端启动 `package-build-chat-only-20261130` 时 `ELECTRON_RUN_AS_NODE=1` 再次被继承。启动器约 36 秒完成解包并拉起 `Cherry Studio.exe`，但子进程按 Node 模式立刻退出，不写日志也没有窗口。在同一 PowerShell 进程清掉该变量后启动正常，主窗口约 2.6-3.9 秒出现。
- 使用 `Start-Process -RedirectStandardError` 捕获输出时，本环境中的 `NO_PROXY` 和 `no_proxy` 触发重复键异常。检查窗口可直接启动而不重定向，捕获诊断输出可用 `cmd.exe` 重定向。便携压缩期间中间 7z 文件曾显示 0 字节，7za 进程仍在工作；等待构建进程结束后得到 258,906,870 字节 EXE。

### 2026-11-27 PowerShell 中的 rg 路径和 Node 版本

- PowerShell 将带星号的路径参数直接传给 `rg` 时，Windows 返回路径语法错误。改为传入现存目录并用 `-g` 限定文件名，再按实际文件路径打开。
- 本轮终端仍优先解析到 Node.js 22.17.0。测试与打包命令只在各自进程的 PATH 开头加入 `D:\NodeJS24.12\node-v24.12.0-win-x64`，经 `node -v` 核对后使用 24.12.0，无须修改系统或用户 PATH。

- 仓库的 `.oxfmtrc.json` 忽略 Markdown。显式传入本备忘录也会得到没有匹配文件的提示。用 `git diff --check` 核对这份备忘录的变更，Oxfmt 只检查本轮改动的 TSX 文件。

### 2026-11-27 Windows 下验证 ASAR 内的文件

- `@electron/asar` 3.4.1 的 `extractFile` 在 Windows 上收到正斜杠形式的包内路径会报文件不存在，即使列表里有该文件。用于匹配时可以统一斜杠。传入 `extractFile` 前用 `path.normalize` 转回本机路径。用此法验证了划线弹窗和追问预览的代码都已进入新包。

### 2026-11-27 文档链接检查发现两个既有失效链接

- `pnpm docs:check` 在链接检查阶段报错。`docs/dev/README.md` 和 `docs/dev/contrib/test-plan.md` 都引用仓库根目录的 `CONTRIBUTING.md`，而当前 HEAD 中没有该文件。按 HEAD 核对过两处引用。本次界面修复未触及这两个文档。
- 2026-11-27 晚间交付复验再次在相同的两处链接退出，检查了 901 份 Markdown。本轮工作笔记没有新增失效链接。
- 2026-11-27 增加会话入口和功能速查时再验，仍只有上述两处失效链接。

## 常用架构入口

这里记录导航和易混淆边界；详细规则以链接的正式文档为准。

- **跨进程结构与数据流**：[`docs/dev/references/architecture/README.md`](../docs/dev/references/architecture/README.md)。主进程、preload、renderer 的职责和数据流入口。
- **主进程模块边界**：[`docs/dev/references/architecture/main-process.md`](../docs/dev/references/architecture/main-process.md)。顶层目录为封闭分类；业务域应放在对应 feature/service，不要随意新增顶层目录。
- **Renderer 分层**：[`docs/dev/references/architecture/renderer.md`](../docs/dev/references/architecture/renderer.md)。页面负责组合，依赖应向下流动，跨域复用放共享层。
- **跨进程类型**：[`docs/dev/references/architecture/shared-layer.md`](../docs/dev/references/architecture/shared-layer.md)。`src/shared/` 放跨进程、无可变运行时状态的契约和类型。
- **用户数据系统**：[`docs/dev/references/data/README.md`](../docs/dev/references/data/README.md)。按数据用途选择 BootConfig、Cache、Preference 或 DataApi；业务数据走 DataApi/SQLite，不要把不同数据系统混为一谈。
- **长生命周期服务**：[`docs/dev/references/lifecycle/README.md`](../docs/dev/references/lifecycle/README.md)。持有长生命周期资源或持续副作用的主进程服务由生命周期容器管理；无资源的简单服务使用直接导入单例。
- **Electron 窗口**：[`docs/dev/references/window-manager/README.md`](../docs/dev/references/window-manager/README.md)。`BrowserWindow` 经 WindowManager 管理，业务代码使用 `open()` / `close()`，并按注册类型选择 default、singleton 或 pooled 模式。
- **打包 hooks**：[`scripts/packaging/README.md`](../scripts/packaging/README.md)。了解 before-pack/after-pack、原生依赖和随包二进制的准备流程后，再改 electron-builder 配置。

## 后续记录

任何一次踩坑都要留下记录：首次发生时建立条目；重复发生时在原条目下新增日期记录，写明本次现象、处理结果以及是否与既有根因一致。每条记录尽量包含可复现现象、经验证根因、有效处理方式和涉及的数据或进程风险。架构经验保留简短索引，并链接到正式文档。

### 2026-11-23：PowerShell 管道调用补丁工具的编码入口限制

- **现象**：在 PowerShell 中使用 here-string 管道调用 `apply_patch` 修改源码时，工具提示需要 UTF-8 PATCH 参数，即使先写入临时文件再通过管道读取仍未接受该输入。
- **已确认处理**：改用 PowerShell 读取目标文件后进行精确字符串替换，并通过无 BOM 的 UTF-8 编码写回文件。修改后的 `git diff --check` 通过。

### 2026-11-23：源码修改未同步到桌面开发版快捷方式

- **现象**：本轮修改了想法框和追问框的源码后，从桌面启动开发版仍看不到变化。检查发现 `Cherry Studio Dev.lnk` 仍指向 `package-build-title-blank-20261123\cherry-studio-portable.exe`，该文件最后生成于 2026 年 11 月 23 日 10:55。
- **已确认根因**：桌面快捷方式执行的是已经打包的 EXE，源码工作区的修改不会自动进入旧便携包。当前没有正在运行的 Cherry 开发进程，因此本次不是旧进程接管启动。
- **已验证处理**：使用 D 盘的 electron-builder 缓存和同一份便携数据区重新生成 `package-build-annotation-editor-20261123\cherry-studio-portable.exe`，注册该 EXE 到 `D:\cherry-fork\.context\cherry-electron-dev\package\data`，并将开发版快捷方式直接更新到新 EXE。原版 `Cherry Studio.lnk` 未修改。
### 2026-11-27 笔记分割条和顶栏入口测试

- 本轮 `rg` 再次因直接传入 `electron.vite.config.*` 报 Windows 路径语法错误。改用具体文件路径或通过 `-g` 循环匹配。当前终端仍是 Node 22，测试和构建均在命令进程内切到 Node 24.12.0。
- 2026-11-27 晚间复验：当前 PowerShell 默认找到 Node 22，直接运行 `pnpm` 会命中被执行策略禁止的 `pnpm.ps1`。在本次命令进程设置 `$env:Path="D:/NodeJS24.12/node-v24.12.0-win-x64;$env:Path"`，用 `cmd.exe /d /c "node -v & pnpm.cmd -v"` 核对版本（24.12.0 / 12.6.0），无需更改系统执行策略。当前 shell 找不到 `rg`，可用项目工具的内容搜索。
- 上次交付日志为 UTF-16LE，仅含 Node 版本；UTF-8 读取器会将其识别为二进制。判断打包结果需核对命令退出码和目标目录内的便携 EXE，仅有 `win-unpacked` 或日志文件不足以确认成功。
- 通过 JavaScript 模板字符串生成 Windows 命令时，日志路径里的 `\v` 会变成垂直制表符。这次 `cmd` 将日志写成仓库根目录下的 `.contextcherry-electron-dev`。后续重定向使用正斜杠或 `String.raw` 保留反斜杠，收尾时按实际路径归档。
- PowerShell 在 `.Replace(...)` 参数内未加括号的 `-replace` 被解释成第三个参数，方法抛出 `StringComparison` 转换错误，文件未写入。先将 here-string 放入变量，再显式规范行尾并传入替换方法。
- 隐藏快捷入口后，首次顶栏测试错误调用了 `RightPanelActions.open`，并把有自定义页头的笔记区当作通用页头来断言。分支测试使用 `tryOpen('branch')` 直接进入面板，笔记测试检查其实际内容。
- 本次布局复验前，历史 `instance.json` 中的 PID 和 CDP 监听均已失效，且记录指向旧提交和共享数据。用临时 Chromium 加载当前 React 组件验证鼠标、键盘和长文本；记录中的端口和 PID 每次都需重新核对。
- 本轮 4 个 renderer 文件共 106 个测试通过，同时输出 Vite 配置、路由扫描测试文件、循环依赖以及 React DOM 属性等警告；结果以测试断言、汇总和退出码为准。前次打包的可选平台依赖提示也出现在成功构建日志中；本轮核对到本地 app-builder-lib 的 490 个包文件和两处补丁均齐全。

### 2026-12-17：开发版快捷方式启动明显慢于原版

- **现象**：桌面 `Cherry Studio Dev.lnk` 指向 `.context/cherry-electron-dev/package-build-chat-only-20261130/cherry-studio-portable.exe`，每次启动约 40 秒才出现窗口；同一台机器上的原版安装版启动明显更快。启动日志显示主进程 `Bootstrap complete` 仅 0.6-1.8 秒，说明慢点不在主进程启动代码。
- **已确认根因**：electron-builder 的 NSIS `portable` 目标每次启动都把整个应用重新解压到 `%TEMP%\ns*.tmp\app`。2026-12-17 19:35 实测：启动器 0.37 秒出现，`Cherry Studio.exe` 子进程 35.91 秒才出现，主窗口 39.65 秒；同一次构建的 `win-unpacked\Cherry Studio.exe` 直接启动时主窗口 2.6-3.9 秒出现。
- **已验证处理**：把开发版快捷方式改为指向同一次构建的 `win-unpacked\Cherry Studio.exe`；在 `~/.cherrystudio/boot-config.json` 的 `app.user_data_path` 中为它增加与 portable 相同的 `D:\cherry-fork\.context\cherry-electron-dev\package\data` 映射；[注册脚本](../scripts/packaging/register-dev-portable-profile.cjs) 现在同时注册 portable 与 win-unpacked 两个 exe，重新构建后仍命中同一数据区。修改前的 BootConfig 备份在 `.context/boot-config.before-win-unpacked.json`。
- **附带修复**：便携模式每次启动都会调用 `application.getPath('app.portable_executable')`；`Application.getPath` 按 `key.endsWith('file')` 识别文件键，误把启动器 exe 当目录执行 `mkdir` 并产生 `EEXIST` 警告。已在 [pathRegistry.ts](../src/main/core/paths/pathRegistry.ts) 的 `NO_ENSURE` 加入该键并补测试。
- **附带处理**：切换到非 portable 后 `AppUpdaterService` 会在启动 5 秒后自动检查更新，但 dev 构建的 resources 没有 `app-update.yml`，于是每 5/10 分钟报 `ENOENT` 并广播 `app.updater.error`。portable 模式原本会跳过自动检查，因此本次在开发数据区的 preference 中把 `app.dist.auto_update.enabled` 置为 `false`（`Data/cherrystudio.sqlite`）；手动检查不受影响。
- **测试结果**：`pnpm test:main src/main/core/paths/__tests__/pathRegistry.test.ts` 为 82 passed、2 failed。失败项 `keeps conditional Code Mate skill templates...` 和 `isolates the managed DeepSeek Harness workspace...` 来自工作区里未提交的精简改动已删除 `feature.code_cli.skills.builtin`、`feature.deepseek_harness.workspace` 的路径定义，与本次改动无关，未处理。
- **环境经验**：当前 PATH 中没有 `pnpm`，`pwsh` 命令也不存在（`tools.pwsh` 实际是 Windows PowerShell）。本次用 `D:\NodeJS24.12\node-v24.12.0-win-x64\node.exe` 执行 DSH runtime 的 `pnpm.mjs`（12.6.0）；执行 `.ps1` 需要 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File`。

### 2026-12-17：未提交半成品基线处置与按清单继续删减

- **现象**：工作区带有 2026-12-01 未提交的 “chat-only code surface” 半成品：728 个已暂存删除、43 个修改；`pnpm typecheck` 报 384 个 node 错误 + 60 个 web 错误（被删的 Agent/agentSession/MCP/codeCli/skills 模块仍被大量引用），且该状态距基线提交已 16 天。
- **处理**：把半成品整体提交到 `wip/chat-only-code-surface-20261201` 保留（含未跟踪的 proposed Agent Note 与 codeCli 残留），`git switch main` 回到 9a061ff841 的干净基线（typecheck node/web 均通过），再在 main 上按本次清单做删减。
- **环境**：PATH 无 pnpm，创建 `.context/bin-shim/pnpm.cmd` 转发 DSH 自带 node + pnpm.mjs；命令前 prepend node 与 shim 目录。typecheck 用 `pnpm.cmd typecheck:node` / `typecheck:web`，输出用 `cmd.exe /d /c "... > .context\\xxx.log 2>&1"` 便于读取。
- **踩坑**：`tools.read` 对大文件会静默截断（约 50KB 整体、单行 >2000 字符）；不能用 read→write 全量改写大文件，应使用 apply_patch、精确 edit 或 node fs。
- **旧测试**：`AppShellTabBar.test.tsx` 的 launchpad 加号用例和 mini-app 图标用例在基线即失败（对应功能已在 cc3620f86e/67d98dfca2 删除）；本轮恢复加号后改写了 launchpad 用例，mini-app 图标用例仍是基线遗留。
- **本轮删减**：订阅（Cherry Cloud）/通知中心/帮助菜单从头像菜单移除并删底层代码；模型服务只保留 Anthropic、Gemini、深度求索、OpenAI、New API（`src/shared/data/presets/providerAllowlist.ts` + 可见性过滤 + seeder 白名单）；移除默认模型设置页、技能设置与内置技能包（resources/skills、resources/code-cli-skills）；移除 WebDAV/坚果云/S3 云备份；恢复输入框快捷提示词（`quickPhrasesTool` 定义被 cc3620f86e 删掉但按钮 manifest 还在）；恢复顶栏加号新开对话标签页。

- **验证**：`pnpm typecheck:node` / `typecheck:web` / `typecheck:e2e` 均 0 错；`pnpm build` 退出码 0；`pnpm i18n:check` 通过（117774 条）；i18n 语言包先按字典序重排修复了基线已有的一个乱序键。用干净 HEAD worktree 对照跑本轮失败的 25 个 renderer 用例：基线已失败 72 条；本轮的 `ResourceCreateWizard`（移除能力/技能步骤后 3 次 NEXT → 2 次）、`ChatConversationControls`（CherryCloudModelSelector mock → ModelSelector mock）、`ChatMarkdownFilePaths`（/settings/skills 路由）已更新，另修了 `buildAgentParams`（自动化 guidance 不再含 cherry-browser/computer 字样）、`presetProviderSeeder`（新增白名单清理用例）和 `SeedRunner`（被删的 agent.skills 偏好断言）。
- **已知基线失败（非本轮引入）**：Windows 无 symlink 权限（EPERM）的一批安全测试、IPv6/代理、POSIX 路径与剪贴板断言、设备身份 key store、launchpad/agents/mcp 路由旧用例、settingsSearchIndex（quick-assistant 路由与 import-deepseek 锚点缺失）。完整 main 套件 112 failed / 21088 passed，renderer 84 failed / 11522 passed（含上述基线失败）。
- **踩坑（worktree + node_modules junction）**：为对照基线在 `.context/baseline-wt` 建了 detached worktree 并把 `node_modules` junction 到主仓库；在该目录执行 `pnpm`（即使失败）会把 `node_modules/@cherrystudio/*` 等 junction 改指向 baseline-wt（其中 packages 的 dist 未构建 → typecheck 报 Cannot find module @cherrystudio/agent-runtime）。修复：主仓库执行 `pnpm.cmd install --offline --frozen-lockfile --ignore-scripts` 重新链接；先 `rmdir` baseline-wt 的 node_modules junction 再删除 worktree 目录。不要再在带 node_modules junction 的 worktree 里跑 pnpm。
- **e2e 清理**：`pnpm build` 的 typecheck 含 e2e；删了失效场景 `tests/e2e/ondemand/specs/file-editor.ts`（技能文件编辑器）、`tests/e2e/regression/scenarios/notificationSettings.ts`、`skillChatTrigger.ts` 及 phases 里的引用。
- **其他**：`pnpm install` 修复链接后未改 package.json / pnpm-lock。遗留未做：package.json 里已无引用的 webdav / @aws-sdk 依赖与若干文档、e2e 胶水脚本中的旧特性文字（未删）。

### 2026-12-18：用户头像圆角、头像清晰度、空会话问候图标与顶栏加号

- **头像模糊根因**：磁盘上 4 个头像 WebP 都是 128×128。上传链路先由 renderer `prepareEntityImageBytes` draw 到 128 画布 `canvas.toBlob('image/webp')`，再由 main `transcodeToEntityWebp` `sharp.resize(128,128,{fit:'cover'}).webp()`。运行时 renderer 的 `devicePixelRatio=2.2`（2× 设备缩放 × `app.zoom_factor=1.1`），原 96 CSS px 的问候 Avatar 本需约 211 设备像素。虽然问候页后来改为固定图标，设置页 80px 头像、消息 30px 头像等仍有放大风险，故把 renderer/main 的 `ENTITY_IMAGE_DIMENSION` 均改为 256（两处是镜像常量，必须一起改），新上传的助手/用户头像与 logo 保存为 256×256。**已存的 128 头像没有原图可回填，用户需重新上传才有 256 版本**（migration 也换不到原图）。
- **头像方形比例**：原以为左侧 `UserAvatar` 是 26px/6px=23%，故首版把三处改 `rounded-[23%]`。运行时量 DOM 才发现：sidebar 当前 `ui.sidebar.width=50`（icon 布局）时头像 span 是 30×30、`rounded-lg`=10px，`getComputedStyle(...).borderTopLeftRadius`=10px；内层旧 `rounded-[6px]` 被外层的 10px 剪裁盖住。去掉外层 radius 的截图 corner diff=97 px，确认可见轮廓=10/30=33%。于是把 `UserAvatar` 内层、`UserAccountPanel` 20px、`UserProfileEditor` 80px（图片、emoji 和 hover 遮罩）统一为 `rounded-[33%]`。`EmojiAvatar` 的 `cn` 能用 tailwind-merge 把默认 20% 换掉，`EmojiIcon` 的 `!rounded-[33%]` 需保留 `!`（twMerge 不合并前缀 `!`）。
- **顶栏加号（最终保持原逻辑）**：我先误解成在独立新窗口打开当前 tab，实现过 `tab.detach` + 新 uuid + SubWindow，还改了 aria/tooltip 与 zh-cn 文案。用户随后澄清「新开一个会话窗口」指**同一窗口里多一个会话标签页**，仍是 `handleOpenNewChat` 的 `POST /topics` + `openTab(..., forceNew)`。已用 `git checkout --` 恢复 `AppShellTabBar.tsx`、其测试和 zh-cn 文案到 HEAD；`tab.detach` 版本已撤回。教训：用户说「窗口」时要分清独立 BrowserWindow 和页面内的会话标签/窗格，先确认。
- **空会话问候图标**：`ConversationGreeting` 不再接收/渲染助手头像，固定显示内置 emoji `💭`（用户把这张最近在 emoji picker 用过的图称作「云」；`ui.emoji.recently_used` 里最近是 `💭`、`😀`）。`ChatContent` 不再传 `avatar`；新增 `ConversationGreeting.test.tsx` 断言图标与没有 `<img>`。
- **运行时验证（最终包 `package-build-greeting-20261218`）**：启动加 `--remote-debugging-port=59646`（主 PID 11624）。CDP 实测：main dpr 2.2；sidebar 可见轮廓 30×30 @ 10px(33%)，`UserAvatar` 内层 `rounded-[33%]`；账户菜单 avatar 20×20 border 33%（设置页 80px 同理，前一轮 33% 包已验）。点加号：同一窗口从 1 个 tab 变 2 个 tab（新 tab active，旧 tab 仍在），没有新开 SubWindow；新空会话页 `[conversation-greeting]` 显示 `💭`、`hasImg=false`、标题「今天想聊点什么？」；topic 表 17→18。随后用 `trash.topic.delete_permanently` 删除本次新建 topic（DB 恢复 17）——注意删掉后该新 tab 会自动跳到已存在的空会话 `fbe3…`（标题回退成助手名「文案研究员」），再点该 tab 的 X 关闭，最终回到单 tab `2026.12.07_`、DB 17。这也解释了上一轮验证时出现的活动 tab 变成 `fbe3/文案研究员` 的状态漂移。截图 `verify-final-greeting-menu.png`、`verify-final-greeting.png` 在 `.context/cherry-electron-dev/`。
- **验证命令**：撤回 plus 后 `pnpm test:renderer` 4 个文件（ConversationGreeting 1 + UserProfileEditor 8 + UserAccountPanel 10 + renderer image 83）102 passed；恢复原样的 `AppShellTabBar.test.tsx` 46 passed + 1 个基线既有的 mini-app 图标用例失败；`pnpm test:main src/main/utils/__tests__/image.test.ts` 8 passed；`typecheck:web`/`typecheck:node` exit 0；`i18n:check` 117774 通过；oxlint 0；ESLint 0（撤回 AppShellTabBar 后本轮文件没有既有 warning）；oxfmt 已写；`docs:affected --base HEAD` 候选无 128 头像文档。
- **环境坑**：`pnpm build:win:dev` 内部 spawn `pnpm` → PATH 只加 Node 24 会 `'pnpm' is not recognized` (exit 1)；加 `.context\bin-shim` 后成。`tools.pwsh` 的 `2>&1 | Tee-Object` 把 stderr 当 NativeCommandError → 假 exit 1，用 cmd `> log 2>&1` + `$LASTEXITCODE` 才可靠。`tools.apply_patch` 必须传 `{ input }` 对象。`ELECTRON_RUN_AS_NODE=1` 仍会继承，启动前清掉。Playwright `chromium.connectOverCDP` 在 Electron 上 30s timeout；自写 `node:WebSocket` CDP client（`.context/cdp-client.cjs`）可用。`window.api.ipcApi.request('window.close')` 关掉 pooled 隐藏 standby 后 `/json/list` 仍能看到 target；第一次还按列表顺序关错了 standby（6041，空），不是有正文的 F818；直接在 F818 上 window.close 后 CUA 窗口列表只剩 main。CDP 连接仍开时 `process.exit(1)` 会触发 libuv assertion `!(handle->flags & UV_HANDLE_CLOSING)`，应 `cdp.close(); sleep; process.exit(0)`。CUA `listApps` 一开始看不到 app（MainWindowHandle=0）；可见后能列。`cua.getWindows` 的 isOnScreen 不可靠——main 被遮挡时 false，Win32 `IsWindowVisible` true。旧 26352 实例在 build 期间自行退出（11:01 已无 Cherry 进程），未手动 kill。

### 2026-12-18（下午）：顶栏加号从「新建对话」改为「在新标签页打开当前会话」

- 用户澄清：点加号后新标签页要打开「原来的会话」，不要新创建会话。`AppShellTabBar` 的 `handleOpenNewChat`（`POST /topics` + `openTab(forceNew)`）改为 `handleOpenCurrentTabInNewTab`：取 activeTab，`openTab(activeTab.url, { forceNew: true, position: 'end', title, type, icon, metadata })`，不再发起任何 DataApi 调用，相关的 `cacheService`/`dataApiService`/`loggerService`/`toast`/`conversationRouteUrl` import 与错误处理一并移除。同一 URL 多个标签页由 TabsProvider 的 `forceNew` 语义支持（话题右键「在新标签页打开」同链路）。
- 文案与可访问名从 `chat.add.topic.title`（新建对话）改为复用现成 `common.open_in_new_tab`（在新标签页打开）；`data-new-conversation-button` 改名 `data-open-in-new-tab-button`。`chat.add.topic.title` 因此全仓无源码引用，从全部 18 个 locale 文件删除，`Topics.test.tsx` 中残留的死翻译映射一并移除。
- 验证：`AppShellTabBar.test.tsx` 的加号用例改写为断言新 tab 与活动 tab 同 URL、id 不同、原 3 个 tab 保留、title/icon 复制、`dataApiService.post` 未被调用；结果 46 passed + 1 个基线既有的 mini-app 图标用例失败。`pnpm typecheck:web` exit 0；`pnpm i18n:check` 117756 条通过；oxfmt 已写。
- 踩坑：PowerShell 内联 `node -e "...\"...\"..."` 时转义引号会被 PowerShell 解析器吞掉，报 `ExpectedValueExpression`。把脚本写成 `.context/remove-locale-key.cjs` 文件再执行即可。
- 交付：已用 `pnpm build:win:dev` 重新打包到 `package-build-tabplus-20261218`（portable 256,960,395 B；`ELECTRON_BUILDER_CACHE` 指到 D 盘、`CHERRY_DEV_PORTABLE_OUTPUT_DIR` 指到该目录），[注册脚本](../scripts/packaging/register-dev-portable-profile.cjs) 已把该目录的 portable 与 win-unpacked exe 都映射到共享数据区 `D:\cherry-fork\.context\cherry-electron-dev\package\data`；桌面 `Cherry Studio Dev.lnk` 已指向新 `win-unpacked\Cherry Studio.exe`，原版 `Cherry Studio.lnk` 未动。ASAR 抽查：`data-open-in-new-tab-button` 存在、`data-new-conversation-button` 与 `chat.add.topic.title` 均为 0。未做 CDP 运行时验证：用户当前仍开着旧包实例，同一 userData 会被单实例锁接管，需用户退出旧实例后再启动新包；两项行为由单测覆盖。

### 2026-12-18（下午）：取消划线/追问后右侧批注栏自动弹出

- 需求与改动：用户要求划线（或想法/追问）完成后不要自动弹出右侧批注栏。根因：`MessageAnnotationsContext.createFromSelection` 在 underline/thought/followup 三条创建路径上都 emit `OPEN_MESSAGE_ANNOTATIONS`，`TopicRightPane` 的 `TopicAnnotationPaneOpener` 监听后 `actions.tryOpen('annotations')`。修改：删除 `createFromSelection` 中的 emit；`handleClick` 点击已有划线仍 emit（带 `annotationId`），保留点击定位/编辑时打开侧栏的主动入口，因此 `TopicRightPane.tsx` 未改。
- 测试：`TopicRightPane.test.tsx` 新增 4 个用例（划线、想法、追问、点击已有划线），通过 mock `useQuery`/`useMutation` 与 CSS Custom Highlight API polyfill 驱动真实创建链路，断言创建后 `[data-testid="right-pane"]` 的 `data-open` 为 `false`，而点击已有批注后为 `true` 且 `aria-current` 定位正确。
- 集成验证（两项改动合并后）：AppShellTabBar、MessageAnnotations、TextSelectionToolbar、annotationAnchor、annotationDataChanges、annotationFollowups、TopicRightPane、Topics 共 8 个文件 206 passed，仅 1 个基线既有的 mini-app 图标用例失败；`pnpm typecheck:web` exit 0。
- 本任务由子智能体 `annotation-pane-fix` 并行完成（共享任务 task-1），Lead 复核 diff 后集成；改动文件：`MessageAnnotationsContext.tsx`、`TopicRightPane.test.tsx`。

### 2026-12-25：点击普通划线不再有任何反应

- 需求：点击文本里白色虚线的普通划线（`kind: 'underline'`）要完全无反应，不再弹出划线编辑框，也不再打开右侧笔记栏并定位该条；想法、追问的点击行为保留。
- 改动：`MessageAnnotationsContext.handleClick` 的命中测试改为 `annotation.kind !== 'underline' && pointInRange(...)`，未命中直接 return，不 `preventDefault`、不 `setEditor`、不 emit `OPEN_MESSAGE_ANNOTATIONS`。高亮绘制（`::highlight(chat-annotation-underline)`）、从选区创建划线、右侧列表点击定位均未改。
- 测试：`TopicRightPane.test.tsx` 新增 `ignores clicks on an existing underline`，断言点击已有 underline 后无 dialog 且 `[data-testid="right-pane"]` 的 `data-open` 为 `false`；既有 followup 点击打开侧栏的用例保持通过。`pnpm test:renderer` 两个批注测试文件 28 passed。
- 环境：PATH 需前置 Node 24.12 与 `.context/bin-shim`，`pnpm.cmd` 输出用 cmd 重定向到 `.context/*.log` 读取。
- 交付：`pnpm build:win:dev` 打包到 `.context/cherry-electron-dev/package-build-underline-click-20261225`（portable 245MB，win-unpacked 约 1.0GB）；注册脚本已把该目录 portable 与 win-unpacked 都映射到共享数据区 `D:\cherry-fork\.context\cherry-electron-dev\package\data`；桌面 `Cherry Studio Dev.lnk` 已改为指向新 `win-unpacked\Cherry Studio.exe`。退出旧 `package-build-cleanup-20261218` 实例后启动新包，主窗口 PID 10388、标题 `Cherry Studio` 正常。ASAR 抽查：bundle 内为 `annotation.kind !== "underline" && pointInRange(event, ranges)`（注释被构建剥掉，不能按注释文本搜索）。
- 踩坑：`tools.pwsh` 里用 `Start-Process` 启动新包并轮询 `MainWindowHandle` 的脚本超过 run_code 120s 上限被判超时，但脚本实际已执行完；超时后先查进程状态再决定是否重跑，不要直接重复启动（会撞单实例锁）。
- 提交：源码、测试与本文档一起提交到 `main`（提交信息写明点击普通划线不再响应）。

### 2026-12-25（下午）：右侧批注列表支持删除选中批注

- 需求：普通划线点击不再响应后，划线失去删除入口。要求：在右侧批注列表点击某条之后，才在该条出现删除按钮。
- 改动：[话题右侧面板](../src/renderer/pages/home/components/TopicRightPane.tsx) 的 `TopicAnnotationRightPanel` 新增 `useMutation('DELETE', '/annotations/:id', { refresh: ... })`；`AnnotationEntry` 改为「选择按钮 + 选中时才渲染的 Trash2 删除按钮」的 flex 布局，删除按钮 `aria-label` 复用 `webview.annotation.delete`，删除中 `disabled`；删除成功后若删的是当前选中项则 `select(null)`，失败 `toast.error(t('common.delete_failed'))`。CSS `.chat-annotation-entry > button` 改为 `.chat-annotation-entry-select`，因为主按钮已不是 `li` 的直接子元素。
- 测试：[话题右侧面板测试](../src/renderer/pages/home/components/__tests__/TopicRightPane.test.tsx) 的 `renderAnnotationsWithPane` 改为单个 `mockUseMutation.mockImplementation` 同时分发 POST/DELETE；新增用例断言未选中时无删除按钮、点击列表项后出现删除按钮且 `aria-current=true`、点击删除调用 `{ params: { id } }`、删除后按钮消失且 `aria-current` 清除。TopicRightPane 24 passed；MessageAnnotations + TextSelectionToolbar 16 passed；`pnpm typecheck:web` exit 0；oxfmt 通过。
- 踩坑：`MockUseDataApiUtils.mockMutationWithTrigger` 连续调用两次会整体替换 `mockUseMutation` 的实现，只有最后一次生效（前一个 trigger 不会再被调用）。需要同时 mock 多个方法时用单个 `mockUseMutation.mockImplementation((method, path) => ...)` 分发。
- 踩坑：`tools.pwsh` 跑 `pnpm test:renderer` 时超过 run_code 默认 120s 上限会被判超时并杀掉子进程；给 run_code 传 `timeoutMs`（如 480000）再重跑。
- 交付：打包到 `.context/cherry-electron-dev/package-build-annotation-delete-20261225`，注册脚本映射共享数据区，桌面 `Cherry Studio Dev.lnk` 指向新 `win-unpacked\Cherry Studio.exe`，退出旧实例后重启开发版。
