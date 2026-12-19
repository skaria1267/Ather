# Aether 0.2.0 实测记录

[下载 GitHub 预发布版](https://github.com/skaria1267/Ather/releases/tag/v0.2.0) · [云端测试与发布记录](https://github.com/skaria1267/Ather/actions/runs/50531009372)

构建提交 4f271ad。Windows 前端检查和模拟交互测试通过，Rust 测试报告为 14 通过、0 失败，包括回环 HTTP 模型请求、授权拒绝不写文件、授权通过后计算并回传合计 300。PowerShell 用例有管理员环境跳过分支，详见下表。主窗口句柄非零。发布后 GitHub Actions 重新下载了两个 EXE 和两个 ZIP，四项 SHA-256 校验均通过。

## 本轮交付

- GitHub Actions 负责 Windows x64 编译、启动检查、NSIS 安装包、免安装压缩包、样例和可选浏览器组件。发布作业与普通构建分离，仅发布时允许写入 Release。
- 后端文件在 src-tauri/src。agent.rs 管理原生函数调用、决策和事件，files.rs 管理路径和文件卡，docs.rs 生成文档，web.rs 读取公网网页和 SearXNG，host.rs 管理 Windows Job Object、PowerShell 和可选桥接。Office 脚本在 src-tauri/office.ps1，浏览器脚本在 scripts/reader.cjs。
- 前端由 ui/main.tsx、ui/lib.ts、ui/work.tsx 和 ui/style.css 接入工作区、审批、文件卡、用量、提示词模块、命名与各项开关。语言默认简体中文，侧栏可切换繁体中文、英文。
- 数据库初始化从版本 1 增加 audit 事件表和会话索引。旧会话状态及经过 DPAPI 保护的密钥延用。分支通过历史切片保留独立副本，SQLite 整体状态写入上限为 64 MiB。
- 脚本和依赖见 scripts、package-lock.json、src-tauri/Cargo.lock 与 .github/workflows/windows.yml。Excel 读取器和 ZIP 依赖的版本冲突已通过锁定 zip 2.4.2 修复。

## 验证方法

| 类型 | 操作和适用范围 |
| --- | --- |
| 前端静态 | npm ci、npm test 检查界面禁用字符、TypeScript 类型和前端构建 |
| 浏览器模拟 | node tests/branches.mjs 用 Chromium 模拟 IPC，覆盖三语、连接向导、分支、重生成、停止、持久化、窄窗、工作区审批拒绝和同意、提示词替换、关闭联网、文件卡预览和重载 |
| Windows 后端 | cargo test --locked --release --manifest-path src-tauri/Cargo.toml。固定响应和回环 HTTP 服务，无外部 API 账单。管理员环境中 PowerShell 冒烟用例提前返回，不能视为标准用户执行测试 |
| Windows 打包 | npm run tauri -- build --bundles nsis。在含中文及空格的路径启动程序 8 秒，验证进程和窗口句柄。尚未逐项人工操作 WebView2 窗口 |
| 本轮补充 | 独立 Chromium 模拟测试通过。对含文件内容草稿取消发送时保留草稿且零请求，确认发送后只有聊天请求，没有命名请求 |

## 里程碑与未完成项

- M0 / M1 已有可启动安装版和单文件应用。未在干净标准用户系统完成全套缩放、安装、卸载或真实服务验证。
- M2 已接入三种协议、模型切换、图片、思考摘要、提示词模块、基础缓存及用量。工具模式按轮非流式。仍需流式工具参数交错测试、精细缓存断点、成本配置、按模型上下文压缩、诊断导出及更多兼容服务验证。
- M3 已提供本地文件夹、任务审批、只读和自动新建模式、输出副本、哈希、文件卡和历史。T01 固定数据使用独立读取器校验，仍需实机拖放和第三方模型端到端验收。未开放直接覆盖源文件、撤销与跨重启自动恢复。后续补充目录联接竞态、文件替换和恢复压力测试。
- M4 已有 PowerShell、命令授权与结果回传分离、公开网页读取、SearXNG 和部分原生搜索。命令并非沙箱。T04 和 T07 仍需标准用户实机测试、断线恢复、域名及费用约束验证。
- M5 Office 桥接限本轮新生成文件的副本，可尝试 PDF 导出、工作表重算与 PPT 逐页预览。独立浏览器限同源读取、截图和短暂停留。T05 尚未在装有 Office 的电脑验证，未实现完整模板、修订、任意表单操作、下载和接管管理。
- M6 本轮为未签名预发布，T06 需在干净 Windows 11 x64 做升级、卸载、无开发工具启动与高分屏验证。签名未执行。

## 下一轮

按 TESTING.md 先运行销售汇总，核对 T01 全链路。最先处理真实接口和 Windows 使用中发现的阻断项。
