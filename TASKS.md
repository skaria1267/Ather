# Aether 开发进度

## 2026-12-20 开发分支

当前可下载的是 [v0.2.0](https://github.com/skaria1267/Ather/releases/tag/v0.2.0)。下列新增功能已写入 main，未作为新版 EXE 发布。按项目所有者要求暂停测试与打包。本表记录源码进度，阶段验收仍开放。

| 阶段 | 已写入源码 | 仍需完成或确认 |
| --- | --- | --- |
| M0 / M1 | Tauri 2、SQLite、三语侧栏、主题、向导、标题编辑、任意用户或助手消息分支、换模型重答、历史与回收站 | 在 Windows 验证更新后的向导、密钥迁移、中文路径和缩放 |
| M2 | 三协议流式工具、图片、推理显示、缓存控制、计费估算、能力探测、预设、项目规则差异、请求预览、跨供应商确认、按模型设置历史预算并审阅摘录 | 目前使用本地摘录和估算值。跨轮未完整保留供应商私有工具上下文。仍需完善语义摘要、特殊协议兼容和真实缓存验收 |
| M3 | 目录分组、按项目与供应商授权、预览、任务时间线、内置文档生成、交付、快照、冲突检查与撤销 | 加强目录联接竞态防护、并发写入与崩溃后核对，完成实际拖放和重启验收 |
| M4 | PowerShell 逐条审批、实时输出、单独授权回传、停止、原生搜索与 SearXNG、预算和中断提示 | 宿主机命令没有文件系统或网络沙箱。中断后需人工核实，不自动重放提交。待完善多步恢复与去重 |
| M5 | 可选 Office 副本、模板、修订及导出，Edge / Chrome 可见窗口、截图、有限下载、受限表单提交 | Office 仅支持特定操作，需完善弹窗接管、页面边界核对。浏览器仅限受控同源操作，尚无通用登录会话接管。需安装与未安装实机验收 |
| M6 | Windows Actions、安装包与免安装包、校验值、可选组件和发布流程 | 新候选版未生成。待恢复验证后完成升级卸载、干净 Windows 11 x64 实机核验及发布。未签名 |

## 最近改动

- 界面与会话涉及 `ui/main.tsx`、`ui/organize.tsx`、`ui/wizard.tsx`、`ui/work.tsx`、`ui/controls.tsx`、`ui/data.tsx`、`ui/preview.tsx`、`ui/lib.ts` 和 `ui/style.css`。历史预算可按模型覆盖，固定消息保护所属问答对，超限时先确认摘录和数据去向。
- `src-tauri/src/credentials.rs`、`storage.rs` 和 `main.rs` 负责临时加密凭据、数据迁移与 IPC。临时句柄绑定连接配置，20 分钟后不能再使用。聊天和文件内容不由 DPAPI 加密。
- `config.rs`、`network.rs`、`wire.rs` 和 `agent.rs` 涉及请求、流式解析、用量与工具执行。`files.rs`、`changes.rs`、`preview.rs`、`host.rs`、`src-tauri/office.ps1` 和 `scripts/reader.cjs` 涉及权限、交付和应用联动。
- 同步了 `tests/branches.mjs` 的模拟 IPC 及安装流程脚本。最近一轮只编辑、格式化并提交源码与说明，使用 `git diff --stat`、`node_modules/.bin/prettier --write` 和 GitHub 提交接口，提交标注 `[skip ci]`。没有执行新测试、安装或发版。

## 暂停前的记录及后续顺序

1. [早期 Windows 构建](https://github.com/skaria1267/Ather/actions/runs/50531989112) 的安装后 EXE 比较失败。已修改 `scripts/install-test.ps1`，改用安装器内的有效载荷作为对照，待复验。
2. [暂停前一次 Windows 构建](https://github.com/skaria1267/Ather/actions/runs/50532975040) 的 Rust 用例 20 项通过，1 项失败。目录联接样例在创建联接时失败，未到达越界断言。创建命令已调整，仍需复验。结果只适用于当时提交。
3. 恢复验证后，先在 GitHub Actions 运行 [README 中的构建步骤](README.md#开发验证)，再按 [验收指南](TESTING.md) 分开记录模拟、标准用户 Windows、真实供应商和 Office 结果。发布前确认新包和对应提交一致。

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
