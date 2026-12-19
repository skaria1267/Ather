# Aether 桌面 AI 助手

Windows 11 x64 聊天客户端，使用你选择的模型接口。当前为 0.1 预览版。界面默认简体中文，欢迎页右上角和聊天侧栏可以切换繁體中文或 English。语言、主题和会话在重启后保留。

## 从 GitHub 下载

1. 登录有此仓库权限的 GitHub 账号，打开 [Windows x64 构建记录](https://github.com/skaria1267/Ather/actions/workflows/windows.yml)，选一次成功的构建。
2. 在页面下方 Artifacts 下载 Aether-Windows-x64 并解压。构建产物保留 30 天。过期后可在同一页面选择 Run workflow 重新生成。
3. 双击 Aether.exe 免安装启动，或者用 Aether-Setup.exe 安装到当前账户。两者都需要 Microsoft Edge WebView2 Runtime，无需安装开发工具。预览版未签名，安装前可用 PowerShell 的 Get-FileHash 核对 SHA256.txt。

## 连接模型

在“配置模型”选择 OpenAI Chat Completions、OpenAI Responses 或 Anthropic Messages。输入供应商名称、基础地址和凭据，检查最终请求 URL 后测试连接，选择或手填模型 ID。测试连接只请求模型列表，不能保证所选模型有聊天或图片权限。外部服务仅接受 HTTPS，回环地址允许 HTTP。连接失败时应用不会自动改用其他供应商。

普通聊天支持流式收发、停止、Markdown、单张不超过 4 MiB 的 PNG、JPEG 或 WebP 图片、编辑全局提示词和切换模型。服务返回的思考文字或摘要可折叠。空回复或中断时可改用非流式重试。重试和重新生成可能产生额外费用。

- Anthropic 可选择不附加缓存控制或请求 5 分钟、1 小时缓存。
- OpenAI 的客户端优化会附加 prompt_cache_key。关闭后上游仍可能自动缓存。命中和用量以服务端返回为准。
- 第三方中转可能不支持部分参数，遇到请求格式错误时先恢复默认缓存选项。

## 重生成与分支

- 对任意一条助手回复点“重新生成”，用当前模型在新分支重答。请求只包含该回复之前的可用历史，不带旧答案和之后的消息。
- 对用户或助手消息点“从这里新建分支”，保留这条消息及以前的历史。创建本身不发请求。若结尾是提问，可点“生成回复”，输入框里另写的草稿仍会保留。
- 想改写自己的历史提问时点“编辑并分支”，修改草稿再发送。原始问题、答案和后续对话仍在原分支。
- 顶栏前后按钮切换同组分支，右侧会话详情可直接选分支。分支是独立会话，可单独改名、归档和恢复。

## 数据与边界

- Rust 后端使用当前 Windows 用户的 DPAPI 保护密钥。聊天文字、图片、草稿、目录路径和设置保存在用户本地数据目录 com.skaria1267.aether 下的 SQLite 数据库中，聊天数据没有额外加密。免安装版也使用这个目录。回收站保留已删除的会话。
- 发送时会把当前分支历史中的文字、图片和全局提示词发往所选供应商。修改供应商地址也会影响使用该配置的旧分支。切换前请核对目标地址和历史内容。
- 当前按整份会话状态写入数据库，总状态上限 64 MiB。含大量图片的分支会增大存储量。建议一次只开一个实例。出现保存失败时，关闭前先保留重要内容。
- 选择工作区目前只关联目录路径。尚未开放工作区文件读写、工具执行、PowerShell、联网搜索、Office 或浏览器自动化。详见 [任务与验收](TASKS.md)。

## 开发验证

日常使用无需编译。GitHub Actions 在 windows-latest 上使用 Node.js 22、Python 3、Rust stable 和 Windows 构建工具执行以下命令。浏览器测试默认查找已安装 Chrome，可用 CHROME_BIN 指定。

```powershell
npm ci
npm test
node tests/branches.mjs
cargo test --release --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --bundles nsis
```

npm test 检查界面禁用字符、TypeScript 和前端产物并生成图标。浏览器测试模拟桌面 IPC。Rust 测试使用固定数据及回环 HTTP 服务，不需要真实密钥。打包后在含中文和空格的路径启动程序，检查进程存活 8 秒。该检查不覆盖 Windows 人工交互、所有显示缩放比例或真实供应商的响应。
