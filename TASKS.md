# Aether 0.1 开发记录

## M0 和 M1
- 已实现 M0 工程、SQLite 初始化、Windows DPAPI、三语首屏与侧栏、主题、GitHub Actions 编译和 NSIS 打包。干净 Windows 11 桌面、高分屏和安装卸载待实机验证。
- 已实现 M1 地址预览、密钥、模型列表和手填、流式聊天、取消、诊断及非流式重试、切换模型、命名、历史搜索和回收站。支持中间回复重新生成、任意消息分支、编辑后分支、从提问直接生成。真实付费接口待验证。
- 文件分工：ui 为聊天、设置及向导，src-tauri/src 为网络、数据和凭据，scripts 和 tests 为构建和检查，.github/workflows/windows.yml 为 Windows 云构建。依赖由两份锁文件固定。
- 已通过 npm test 和 node tests/branches.mjs（Chromium 模拟 IPC，不接真实模型）。Windows 构建 50527588565 已通过首批 Rust 测试和打包启动检查。[构建 50528063992](https://github.com/skaria1267/Ather/actions/runs/50528063992) 对应 6761659，Windows 上的分支交互回归和 7 项 Rust 测试通过，包括三种图片请求及缓存字段、回环 HTTP 流式中文、断流、空回复和 401、429。中文路径运行 8 秒后进程存活并获得窗口句柄。
- 产物 Aether-Windows-x64 包含 Aether.exe、Aether-Setup.exe、SHA256.txt。

## 本轮复现

构建与检查命令见 [README](README.md#开发验证)。已下载 GitHub 产物并核对压缩包及两个可执行文件的 SHA-256。未运行安装器。

| 文件 | SHA-256 |
| --- | --- |
| Aether-Windows-x64.zip | 6461398044f065bff92c3f9830340d4bdfdb0af5bb9e511f5e24da2c34ae68ed |
| Aether.exe | bfb098a04fd77036ca0bce52cd889896f9f831382b3a05c72a21cf9452ddd9b0 |
| Aether-Setup.exe | 0400bced859529304eb7f42ce444a0211706d39fd6b6882f6a6ddc56e8acebfd |

## 后续验收
- M2 已接入三种协议、图片、基本缓存控制、思考块、原始用量和全局提示词。接下来补齐 T02 异常和工具回放、T03 模块预设及缓存统计、独立命名模型、脱敏导出。
- M3 目前仅支持选择和解除文件夹关联。待实现授权、拖放、文件工具、操作恢复、文件卡及 T01 销售汇总。
- M4 待实现 T04 PowerShell 和 T07 网络搜索，先验证拒绝、停止和权限边界。
- M5 待实现 T05 Office 和浏览器可选适配器。
- M6 待完成 T06 干净系统安装、升级和卸载。签名与公开发布需另行授权。
