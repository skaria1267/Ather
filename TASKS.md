# Aether 开发进度

## 2026-12-20 开发分支

### rc.5 窗口复用与接管

- 修改 scripts/reader.cjs、Rust host/sessions、agent、main 和 resume、聊天与授权组件及三种语言提示、工作流与版本配置。按聊天和来源管理隔离窗口。同源 POST 拒绝后恢复接管，新增 current 当前页、跨站二次授权、手动预览后加入草稿和关闭入口。
- npm test、CHROME_BIN 指向云端 Chromium 的 node tests/branches.mjs 通过。测试用离线 HTML 和独立浏览器进程模拟站点，在同一窗口完成接管、拒绝提交、读取新内容、检查密码页、302 和脚本跳转。界面回放使用模拟 Tauri IPC。详情见 TESTING.md。真实知网验证与用户网络仍需实机确认。
- [Windows 构建 6155861](https://github.com/skaria1267/Ather/actions/runs/50607182603) 与 [rc.5 发布](https://github.com/skaria1267/Ather/releases/tag/v1.0.0-rc.5) 完成。29 项 Rust 测试、前端回放、中文路径启动、安装升级卸载通过。使用解压后的组件及实际 Edge、Chrome 分别验证离线页面读取、同站链接、接管后复用、302 和脚本跳转。重新下载的四份产物均通过 SHA-256 校验。

### rc.4 浏览器诊断

- [Windows 构建 944edb0](https://github.com/skaria1267/Ather/actions/runs/50603283044) 和 [rc.4 发布](https://github.com/skaria1267/Ather/releases/tag/v1.0.0-rc.4) 已完成。27 项 Rust 用例、前端回放、中文路径启动、安装升级卸载通过。解压后使用随包运行环境和实际 Edge、Chrome 分别读取离线测试页正文和链接，4 项通过。发布后重新下载的四个文件均通过 SHA-256 校验。以上不代表真实必应访问已验证。

- 第二次 Windows 回放仍在窗口缩放后超时，改用视口几何数据区分布局变化和用户滚动，增加 resize 后复核和失败时的布局记录。新增启动后连接重置、证书错误和跨域跳转的模拟测试。

- 首次 Windows 回放发现点击回到底部后立即缩小窗口，延迟到达的滚动事件会关闭跟随。修正为区分实际向上移动和仍在原位置的事件，增加同帧尺寸变化回放。Anthropic 默认项改名「思考跟随接口」，「自适应摘要」仍需用户选择，新增会话重载检查。用户反馈自适应摘要可用。

- 修改 scripts/reader.cjs、Rust host、agent、main、resume、web、UI 和测试，更新版本、使用说明与 Windows 发布流程。保留独立配置、用户审批及非公网地址限制。DNS 测试按按钮触发，只在本机经系统解析域名，浏览器组件仅回传固定错误码。
- 云端用 198.18.0.9 模拟系统解析，旧组件在启动前报出统一错误。新版对 read 和 links 都返回 browser_virtual，混合公网和内网地址仍拒绝。npm test 与模拟 IPC 的 node tests/branches.mjs 通过。另用无头 Chromium 及离线页面验证读取与链接提取。需验证用户本机 DNS、代理设置和实际站点。
- Windows 工作流新增解压后以随包 Node 运行 tests/reader.cjs，使用离线测试页验证 Edge、Chrome 的读取和链接操作。

### rc.3 滚动、思考与指定浏览器

修改 ui 的聊天、样式、诊断及工具选项，Rust 的 reasoning、wire、network、agent、config、host、web、resume 和 main，以及 branches 测试、Windows 工作流、版本与文档。旧版在 Chromium 模拟重放时上滑 50 px 被新输出拉回，缩小窗口后距底部 250 px。新版本在云端工作区执行 npm test、CHROME_BIN 指向测试 Chromium 的 node tests/branches.mjs 均通过，包括长回复、调整窗口、上滑暂停、回到底部、重载、可见摘要、仅用 Edge 的模拟请求。[Windows 构建及发布](https://github.com/skaria1267/Ather/actions/runs/50597714749) 对应 159dc55。[rc.3](https://github.com/skaria1267/Ather/releases/tag/v1.0.0-rc.3) 已发布。26 项 Rust 测试、Windows 前端回放、中文路径启动、升级卸载、Edge 和 Chrome 离线控制、便携包组件检查通过。发布作业已重新下载并核对四个产物 SHA-256。可复制的提示词见 [BROWSER.md](BROWSER.md)。真实中转、Windows 缩放及目标网站仍需手动验收。


[发布记录](https://github.com/skaria1267/Ather/releases) · [Windows 构建](https://github.com/skaria1267/Ather/actions/workflows/windows.yml)。请使用 1.0.0-rc.2 或更高版本体验手动压缩。以下区分代码进度、自动检查和仍待实机验收的能力。

| 阶段 | 已写入源码 | 仍需完成或确认 |
| --- | --- | --- |
| M0 / M1 | Tauri 2、SQLite、三语侧栏、主题、向导、标题编辑、任意用户或助手消息分支、换模型重答、历史与回收站 | 在 Windows 验证更新后的向导、密钥迁移、中文路径和缩放 |
| M2 | 三协议流式工具、图片、推理显示、缓存控制、计费估算、能力探测、预设、项目规则差异、请求预览、跨供应商确认、按模型设置历史预算、手动压缩及可选模型摘要 | Token 用量预估未覆盖工具与系统提示。跨轮未完整保留供应商私有工具上下文。待验证特殊协议兼容、摘要保真度和真实缓存 |
| M3 | 目录分组、按项目与供应商授权、预览、任务时间线、内置文档生成、交付、快照、冲突检查与撤销 | 加强目录联接竞态防护、并发写入与崩溃后核对，完成实际拖放和重启验收 |
| M4 | PowerShell 逐条审批、实时输出、单独授权回传、停止、原生搜索与 SearXNG、预算、部分回复持久化及文件恢复 | 宿主机命令没有文件系统或网络沙箱。中断后需人工核实，不自动重放提交。仅对受支持的文件操作提供有记录的恢复，需继续做断电与文件竞态验证 |
| M5 | 可选 Office 副本、模板、修订及导出，Edge / Chrome 可见窗口、截图、PDF 下载、受限表单提交和接管 | Office 仅支持特定操作，弹窗及幻灯片文字边界仍需真实 Office 验收。浏览器接管仅限同源，无法跨站单点登录。需在已安装和未安装组件的环境下验收 |
| M6 | Windows Actions、安装包与免安装包、校验值、可选组件和发布流程 | 云端已验证升级与卸载，仍需干净 Windows 11 x64 普通用户和高分屏人工核验。未签名 |

## 最近改动

- 界面与会话涉及 `ui/main.tsx`、`ui/organize.tsx`、`ui/wizard.tsx`、`ui/work.tsx`、`ui/controls.tsx`、`ui/data.tsx`、`ui/preview.tsx`、`ui/lib.ts` 和 `ui/style.css`。历史预算可按模型覆盖，固定消息保护所属问答对，超限时先确认摘录和数据去向。
- `src-tauri/src/credentials.rs`、`storage.rs` 和 `main.rs` 负责临时加密凭据、数据迁移与 IPC。临时句柄绑定连接配置，20 分钟后不能再使用。聊天和文件内容不由 DPAPI 加密。
- `config.rs`、`network.rs`、`wire.rs` 和 `agent.rs` 涉及请求、流式解析、用量与工具执行。`files.rs`、`changes.rs`、`preview.rs`、`host.rs`、`src-tauri/office.ps1` 和 `scripts/reader.cjs` 涉及权限、交付和应用联动。
- `src-tauri/src/resume.rs` 按原任务关联后续尝试。中断后先比对供应商、模型、目录与文件哈希。保留待核实操作，已记录的相同写入复用已有文件。新写入逐项确认。宿主机命令与网页提交不会在恢复模式重放。
- `scripts/install-test.ps1` 在同一 Windows runner 比较从 0.2.0 升级和全新安装的程序哈希，避免依赖安装器内部文件名。版本号和构建入口见 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、锁文件和 `.github/workflows/windows.yml`。

## 候选版记录

- [rc.1 构建与发布](https://github.com/skaria1267/Ather/actions/runs/50572518333) 对应 70fd6d9。22 项 Rust 用例通过，包含文件联接与重复写入核对。模拟 IPC 流程、Windows 启动、升级、卸载与新装哈希对照通过，发布后重新下载校验产物。不是实际用户 API、桌面 Office 或登录网站的操作记录。
- [rc.2 构建与发布](https://github.com/skaria1267/Ather/actions/runs/50572900979) 对应 706b924。新增聊天工具栏手动压缩、按轮选取、保存至当前分支、恢复原上下文和三语显示。云端工作区执行 `npm test`、`node tests/branches.mjs` 通过，新增用例检查无预算手动压缩、草稿、重载、实际模拟请求、固定消息与恢复。Windows 的 22 项 Rust 用例、模拟界面、启动及安装升级卸载均通过。发布作业重新下载四个文件并核对了 SHA-256。[下载 rc.2](https://github.com/skaria1267/Ather/releases/tag/v1.0.0-rc.2)。
- 下一步按 [验收指南](TESTING.md) 在实体 Windows 电脑检查真实模型、模板、登录站点和高分屏。检查工具返回、实际文件、页面预览与人工审批是否一致。签名留待所有者决定。

## 历史版 0.2.0 实测记录

[下载 GitHub 预发布版](https://github.com/skaria1267/Ather/releases/tag/v0.2.0) · [云端测试与发布记录](https://github.com/skaria1267/Ather/actions/runs/50531009372)

构建提交 4f271ad。Windows 前端检查和模拟交互测试通过，Rust 测试报告为 14 通过、0 失败，包括回环 HTTP 模型请求、授权拒绝不写文件、授权通过后计算并回传合计 300。PowerShell 用例有管理员环境跳过分支，详见下表。主窗口句柄非零。发布后 GitHub Actions 重新下载了两个 EXE 和两个 ZIP，四项 SHA-256 校验均通过。

### 0.2.0 交付

- GitHub Actions 负责 Windows x64 编译、启动检查、NSIS 安装包、免安装压缩包、样例和可选浏览器组件。发布作业与普通构建分离，仅发布时允许写入 Release。
- 后端文件在 src-tauri/src。agent.rs 管理原生函数调用、决策和事件，files.rs 管理路径和文件卡，docs.rs 生成文档，web.rs 读取公网网页和 SearXNG，host.rs 管理 Windows Job Object、PowerShell 和可选桥接。Office 脚本在 src-tauri/office.ps1，浏览器脚本在 scripts/reader.cjs。
- 前端由 ui/main.tsx、ui/lib.ts、ui/work.tsx 和 ui/style.css 接入工作区、审批、文件卡、用量、提示词模块、命名与各项开关。语言默认简体中文，侧栏可切换繁体中文、英文。
- 数据库初始化从版本 1 增加 audit 事件表和会话索引。旧会话状态及经过 DPAPI 保护的密钥延用。分支通过历史切片保留独立副本，SQLite 整体状态写入上限为 64 MiB。
- 脚本和依赖见 scripts、package-lock.json、src-tauri/Cargo.lock 与 .github/workflows/windows.yml。Excel 读取器和 ZIP 依赖的版本冲突已通过锁定 zip 2.4.2 修复。

### 0.2.0 验证方法

| 类型 | 操作和适用范围 |
| --- | --- |
| 前端静态 | npm ci、npm test 检查界面禁用字符、TypeScript 类型和前端构建 |
| 浏览器模拟 | node tests/branches.mjs 用 Chromium 模拟 IPC，覆盖三语、连接向导、分支、重生成、停止、持久化、窄窗、工作区审批拒绝和同意、提示词替换、关闭联网、文件卡预览和重载 |
| Windows 后端 | cargo test --locked --release --manifest-path src-tauri/Cargo.toml。固定响应和回环 HTTP 服务，无外部 API 账单。管理员环境中 PowerShell 冒烟用例提前返回，不能视为标准用户执行测试 |
| Windows 打包 | npm run tauri -- build --bundles nsis。在含中文及空格的路径启动程序 8 秒，验证进程和窗口句柄。尚未逐项人工操作 WebView2 窗口 |
| 本轮补充 | 独立 Chromium 模拟测试通过。对含文件内容草稿取消发送时保留草稿且零请求，确认发送后只有聊天请求，没有命名请求 |
