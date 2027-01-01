<div align="center">

<img src="assets/logo.png" alt="智能桌面助手" width="96" height="96" />

# 智能桌面助手 (AI Desktop Assistant)

🌐 [官方网站](https://desktopassistant.ccwu.cc)

<p align="center">
  <img src="https://img.shields.io/badge/version-v2.0.0-blue?style=flat-square" alt="version">
  <img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="license">
  <img src="https://img.shields.io/badge/TypeScript-100%25-blue?style=flat-square&logo=typescript" alt="typescript">
  <img src="https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react" alt="react">
  <img src="https://img.shields.io/badge/Express-4-000000?style=flat-square&logo=express" alt="express">
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey?style=flat-square" alt="platform">
  <img src="https://img.shields.io/github/stars/plki/ai?style=flat-square" alt="stars">
  <img src="https://img.shields.io/github/downloads/plki/ai/total?style=flat-square" alt="downloads">
</p>

</div>

一个 AI 驱动的桌面助手，Web 界面，支持本地 Ollama 与任意 OpenAI 兼容云端 API。AI 会先思考并给出执行计划，经你确认后才会动手操作。

> **v2.0.0**：全量重写为 TypeScript（Express + React），单进程单端口（7860）同时提供 API 与网页界面，移除 Python 依赖。旧版 Python 实现见 git 历史。

## 界面预览

<table>
  <tr>
    <td width="50%"><img src="assets/preview_desktop.png" alt="桌面端界面" width="100%"></td>
    <td width="50%"><img src="assets/preview_mobile.png" alt="移动端界面" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>桌面端 · 深色主题</sub></td>
    <td align="center"><sub>移动端 · 响应式适配</sub></td>
  </tr>
</table>

## 功能特性

- **AI 对话（双引擎）** — 本地 Ollama + 任意 OpenAI 兼容云端 API（DeepSeek / 通义 / Moonshot / OpenAI 等）
- **思考→确认→执行** — AI 提出计划先展示，确认后才真正执行工具，安全可控
- **30+ 内置工具** — 文件管理（读写/移动/复制/删除(回收站)/替换/内容搜索）、网页抓取/搜索/下载、系统信息、磁盘/进程、备份、定时任务、模型管理、hash / base64 / UUID / JSON / URL 等实用工具
- **插件系统** — 放入 `plugins/*.mjs` 即可给 AI 增加新工具，支持热重载与启停管理
- **API 中转** — 把上游大模型包装成 OpenAI 兼容接口，分发给多个子 Key（限流/配额/日志）
- **备份恢复** — 目录压缩备份与恢复（含路径穿越防护）
- **定时任务** — 分钟/小时间隔的后台调度器
- **响应式界面** — 深色主题，桌面/平板/手机均可用；访问口令保护

## 下载与安装

### 一键安装程序（推荐）

从 [Releases](https://github.com/plki/ai/releases/latest) 下载对应平台的安装脚本：

- **Windows**：下载 [install.bat](https://github.com/plki/ai/releases/latest/download/install.bat)，双击运行
- **macOS / Linux**：下载 [install.sh](https://github.com/plki/ai/releases/latest/download/install.sh)，然后执行 `bash install.sh`

脚本会自动安装依赖、构建前端并创建桌面快捷方式。完整 SHA256 校验见 [SHA256SUMS.txt](https://github.com/plki/ai/releases/latest/download/SHA256SUMS.txt)。

<details>
<summary>或从源码安装</summary>

### Windows

下载仓库后双击 **`install.bat`** 一键安装：自动检测/安装 Node.js 18+ → 安装依赖 → 构建前端 → 创建桌面快捷方式。或：

```bat
git clone https://github.com/plki/ai.git
cd ai
install.bat
```

### macOS / Linux

```bash
git clone https://github.com/plki/ai.git
cd ai
bash install.sh
```

脚本会检测 Node.js 18+、安装依赖、构建前端，并在 Linux 创建应用菜单项 / 在 macOS 创建桌面快捷方式。也可以不下载安装脚本直接：

```bash
git clone https://github.com/plki/ai.git && cd ai
npm ci
npm run build
npm start
# 打开 http://localhost:7860
```

</details>

### 一键启动

- Windows：双击 `launcher.bat`（自动拉起 Ollama（如已安装）、启动服务并打开浏览器）
- macOS / Linux：`bash launcher.sh`

## 快速开始

1. 安装 Node.js 18+
2. 安装依赖并构建：`npm ci && npm run build`
3. 启动：`npm start`，浏览器打开 http://localhost:7860
4. 启用 AI 对话（二选一）：
   - **本地模型**：安装 [Ollama](https://ollama.com)，`ollama pull qwen2.5:1.5b`
   - **云端 API**：网页「设置」填入 Base URL / API Key / 模型名（支持任意 OpenAI 兼容接口）

不配置 AI 模型也可以使用文件管理、任务、备份等全部非 AI 功能。

## 网页界面

| 页面 | 说明 |
|------|------|
| AI 对话 | 流式输出、多会话、Markdown 渲染、工具执行前确认 |
| 文件管理 | 浏览/搜索/整理目录，在线读写文本文件 |
| 任务自动化 | 系统信息 / 磁盘 / 进程等内置任务，支持自定义命令任务 |
| 网络工具 | 网页抓取、关键词搜索、文件下载、下载记录 |
| 模型管理 | 本地模型列表、Ollama 拉取、HuggingFace 镜像推荐与下载 |
| 备份恢复 | 目录打包备份与恢复 |
| 定时任务 | 按分钟/小时间隔运行任务 |
| API 中转 | 子 Key 分发 + 配额 + 调用日志 |
| 插件 | 管理第三方 AI 工具插件 |
| 设置 | AI 提供方、云端 API、访问口令、执行前确认开关 |

完整使用说明见 [使用说明.md](使用说明.md)。

## 插件系统

在 `plugins/` 放入 `*.mjs` 文件即可扩展 AI 工具，无需改动主程序：

```js
export default {
  id: "my-plugin",
  name: "我的插件",
  version: "1.0.0",
  tools: [{
    name: "greet",              // AI 看到的名称：my-plugin_greet
    description: "向某人打招呼",
    parameters: { type: "object", properties: { who: { type: "string" } }, required: ["who"] },
    async run(args, ctx) { return `你好，${args.who ?? "世界"}`; },
  }],
};
```

详见「使用说明.md → 插件系统」。示例插件见 `plugins/example.mjs`。

## 开发

```bash
npm run dev          # 构建后启动服务器
npm run dev:server   # 仅后端（tsx watch，改动自动重启）
npm run dev:web      # 仅前端（Vite 开发服务器，/api 代理到 7860）
npm run typecheck    # 类型检查（server + web）
npm run build        # 构建前端到 dist/
npm start            # 生产模式（Express 托管 dist + API）
```

## 项目结构

```
├── server/                # 后端（Express + tsx）
│   ├── index.ts           #   入口：静态托管 + API 路由 + 优雅退出
│   ├── routes.ts          #   REST API（含 /v1/chat/completions 中转端点）
│   ├── plugins.ts         #   插件加载/启停
│   ├── ai/                #   AI 引擎（工具定义、Function Calling、Ollama/OpenAI 双 provider）
│   ├── chat/              #   SSE 会话管理
│   └── services/          #   文件/任务/网页/模型/备份/定时/中转 等业务逻辑
├── web/                   # 前端（React + Vite）
│   └── src/components/    #   10 个页面组件（对话/文件/任务/…/插件）
├── plugins/               # 插件目录（example.mjs 示例）
├── config/                # 配置文件（config.json / tasks.json / schedule.json）
├── install.sh / install.bat   # 一键安装（Linux/macOS / Windows）
└── launcher.sh / launcher.bat # 一键启动
```

## 常见问题

- **"未配置 AI 模型"**：在「设置」中配置云端 API，或安装并启动 [Ollama](https://ollama.com/download) 后 `ollama pull qwen2.5:1.5b`。
- **云端 API 认证失败**：检查 API Key、余额，以及 Base URL 是否带 `/v1`（如 `https://api.deepseek.com/v1`）。
- **端口 7860 被占用**：修改 `config/config.json` 的 `web.port` 后重启。
- **插件不生效**：「插件」页点「重新加载」，错误详情会显示在插件卡片上。

完整 FAQ 见 [使用说明.md](使用说明.md)。

## 许可证与免责声明

- 本项目基于 [MIT License](LICENSE) 开源，**仅供学习与技术研究使用，不得用于任何商业用途**。
- AI 生成内容仅供参考，使用者需自行承担使用风险与合规责任。
- 完整免责声明见 [DISCLAIMER.md](DISCLAIMER.md)。
