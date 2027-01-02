# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.1.1] - 2027-01-02

### Fixed

- **QR 插件重写**：弃用手写 QR 编码（矩阵错位、无法扫描），改用成熟的 qrcode-generator 库内联实现，支持中文/UTF-8，含静区。
- **磁盘用量负数**：修正 wmic CSV 列序解析（FreeSpace/Size 读反导致 used 为负）。
- **网页搜索 URL**：修复 SEARCH_BASE 拼接缺 "://" 导致的非法 URL。
- **模型页按钮语义**：云端模型"拉取"改为"使用"（切换当前模型），本地模型保留"拉取"。

### Added

- **官方插件**：二维码生成器（official-qr）、密码生成器（official-password）。
- **插件开发文档**：PLUGIN-DEV.md（plugin-dev 分支）。
- **设置页增强**：云端模型列表拉取+点击选择、常用服务商快捷填入、自定义端点提示。

## [2.1.0] - 2027-01-02

### Added

- **便携版发布**：内置 Node.js 运行时，解压双击 AI助手.exe 即用，无需安装器和系统环境。
- **图标启动器**：AI助手.exe 带程序图标，自动启动服务并打开浏览器，托盘图标管理。
- **服务器单文件打包**：esbuild 将 TypeScript 服务器打包为 server.cjs，脱离 tsx 运行。

### Changed

- **版本统一**：package.json、config/config.json、pyproject.toml 统一为 2.1.0。

## [2.0.1] - 2027-01-01

### Fixed

- **提交署名清理**：重写历史，移除第三方工具（MonkeyCode-AI）的 co-author 署名，统一为项目维护者。
- **README 图片渲染**：界面预览区改用居中 `<img>` 写法，修复 GitHub 上 `<table>` 嵌套渲染错乱问题。

### Changed

- **版本统一**：`package.json`、`config/config.json`、`pyproject.toml` 统一为 2.0.1。

## [2.0.0] - 2026-12-06

### Changed

- **全量重写为 TypeScript**：Express + React（Vite）单体应用，单进程单端口（7860）同时提供 API 与网页界面，移除 Python 依赖；旧版 Python 实现保留于仓库历史中。
- **网页界面**：全新深色主题，移动端适配（抽屉式导航、对话抽屉、响应式卡片），10 个功能页。
- **版本统一**：`package.json`、`config/config.json`、`pyproject.toml` 统一为 2.0.0。

### Added

- **插件系统**：`plugins/*.mjs` 扩展 AI 工具，工具名自动加 `<插件id>_` 前缀；支持启用/停用持久化、热重载、工具测试台；`ctx` 提供 `root/dataDir/fetch/log`。
- **内置工具扩展至 30+**：文件移动/复制/删除（移入 `项目/.trash/`）/替换/内容搜索（file_grep）、hash_text、base64、uuid_generate、json_format、url_parse 等。
- **插件确认机制**：`confirm: true` 的插件工具与破坏性内置工具始终要求用户确认。
- 配置：`web.access_token` 访问口令保护 `/api/*`。

### Fixed

- 访问口令保存/回显、SSE 客户端断开后的会话清理、确认超时自动拒绝（5 分钟）。
- 中转站上游 API Key 不再回显明文；`setUpstream` 见掩码时保留原值。
- 保存配置时 `"******"` 掩码不再覆盖真实 `access_token`。
- AI 单轮工具调用上限 5 轮后优雅停止并提示。

## [0.8.0] - 2026-09-05

### Added

- **API 中转站** (`src/relay.py`)
  - 管理员在网页配置上游主 API（Base URL + API Key + 模型）
  - 创建/编辑/删除子 API Key，外部调用方使用子 Key 访问
  - 配额控制：调用次数上限、Token 总量上限、并发上限、每日调用上限
  - 完整调用日志（JSONL），支持按子 API 名称筛选
  - 路径穿越防护：所有路径操作使用 `resolve()` 规范化

- **官网全新升级**（独立仓库 [ai-desktop-assistant-website](https://github.com/plki/ai-desktop-assistant-website)）
  - 神经网络动态背景（Canvas 粒子连线动效）
  - 明暗双模式主题切换
  - 全功能展示：功能特性、工作原理、免费开源、云端版本、产品对比、常见问题、CTA
  - 响应式布局，移动端优化

- **产品 logo 更新**
  - 纯色圆角背景 + 白色 "A" 字母 + AI 节点图案
  - 提供 PNG（256x256）和 SVG 矢量格式
  - 更新网站侧边栏和桌面端展示图

- **网页版访问口令** (`config web-token <口令>`)
  - 设置后访问 `/web` 需验证口令，无口令者无法进入

- **测试覆盖**
  - `tests/test_relay.py`：432 行，覆盖中转站全流程
  - `tests/test_web_server.py`：增强测试用例

### Changed

- **品牌重塑**：产品名从"智能桌面助手"改为英文品牌 **AI Desktop Assistant**
- **网页版 UI**：侧边栏可关闭（点击关闭按钮隐藏），移动端 375px 完美适配
- **备份恢复**（`src/backup_manager.py`）：强化路径穿越防护，仅解压安全成员
- **README.md**：品牌名、截图、功能描述全面更新
- `.gitignore`：排除 `__pycache__/`，避免污染仓库

### Fixed

- API 中转面板 JS 引号转义问题（导致脚本注入/失效）
- 侧边栏无法关闭与设置入口在特定分辨率下不可见
- 多项安全与逻辑 bug
