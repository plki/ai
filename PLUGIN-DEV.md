# 插件开发指南

本文档面向想为 **智能桌面助手（AI Desktop Assistant）** 开发插件的开发者。

## 目录

- [插件是什么](#插件是什么)
- [快速开始](#快速开始)
- [插件文件结构](#插件文件结构)
- [插件接口详解](#插件接口详解)
- [工具定义](#工具定义)
- [开发步骤](#开发步骤)
- [调试与测试](#调试与测试)
- [官方插件示例](#官方插件示例)
- [最佳实践](#最佳实践)
- [常见问题](#常见问题)

---

## 插件是什么

插件是放在 `plugins/` 目录下的 `.mjs` 文件，**无需修改主程序**即可给 AI 增加新工具。AI 在对话中可以根据需要自动调用这些工具。

每个插件可以包含一个或多个工具（tool），工具本质上是 AI 可调用的函数。

## 快速开始

1. 在项目的 `plugins/` 目录下新建文件，如 `my-plugin.mjs`
2. 按下方[插件文件结构](#插件文件结构)编写代码
3. 重启应用，或在「插件」页面点击「重新加载」
4. 在「插件」页面可以看到你的插件和工具，可以用「工具测试台」直接测试

## 插件文件结构

每个插件是一个 ES Module，导出一个默认对象：

```js
// plugins/my-plugin.mjs
export default {
  // 必填字段
  id: "my-plugin",           // 唯一标识：小写字母、数字、下划线
  name: "我的插件",          // 显示名称
  version: "1.0.0",          // 版本号
  description: "插件功能说明", // 描述（AI 和用户都会看到）
  author: "你的名字",        // 作者

  // 工具列表
  tools: [
    {
      name: "hello",          // 工具名（最终对 AI 显示为 my-plugin_hello）
      description: "向某人打招呼",
      parameters: {           // JSON Schema 参数定义
        type: "object",
        properties: {
          who: { type: "string", description: "对方名字" },
        },
        required: ["who"],
      },
      confirm: false,         // true = 每次调用都要求用户确认
      async run(args, ctx) {
        return `你好，${args.who ?? "世界"}`;
      },
    },
  ],
};
```

## 插件接口详解

### 顶层字段

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | string | ✅ | 唯一标识，只能用小写字母、数字、下划线。工具名会自动加 `<id>_` 前缀 |
| `name` | string | ✅ | 显示名称 |
| `version` | string | ✅ | 版本号（建议 semver） |
| `description` | string | ✅ | 功能描述 |
| `author` | string | | 作者 |
| `tools` | array | ✅ | 工具列表，至少一个 |

### run(args, ctx) 参数

每个工具的 `run` 函数接收两个参数：

**`args`**：AI 传入的参数对象，结构由 `parameters` JSON Schema 定义。

**`ctx`**：插件上下文，提供以下能力：

| 属性 | 类型 | 说明 |
|------|------|------|
| `ctx.root` | string | 项目根目录绝对路径 |
| `ctx.dataDir` | string | 数据目录绝对路径（可读写持久数据） |
| `ctx.fetch` | function | 全局 fetch（可用于网络请求） |
| `ctx.log.info(...)` | function | 写 info 日志 |
| `ctx.log.warn(...)` | function | 写 warn 日志 |

### 返回值

`run` 可以返回：

- **字符串**：作为工具结果直接反馈给 AI
- **对象** `{ text, data }`：`text` 反馈给 AI，`data` 是结构化数据（前端可展示）
- **Promise**：支持 async/await

返回的内容会作为"工具结果"喂回给 AI，AI 据此继续对话或调用其它工具。

## 工具定义

### 字段说明

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | string | ✅ | 工具名。AI 看到的完整名称是 `<插件id>_<工具名>` |
| `description` | string | ✅ | 工具功能描述。**AI 根据这个决定何时调用**，要写清楚 |
| `parameters` | object | | JSON Schema 定义参数。不填 = 无参数 |
| `confirm` | boolean | | 默认 false。设为 true 则每次调用都要求用户确认（适合危险操作） |
| `run` | function | ✅ | 执行函数 |

### parameters JSON Schema

遵循标准 JSON Schema，支持常用类型：

```js
parameters: {
  type: "object",
  properties: {
    text:    { type: "string",  description: "文本内容" },
    count:   { type: "number",  description: "数量" },
    enabled: { type: "boolean", description: "开关" },
    mode:    { type: "string",  description: "模式", enum: ["a", "b", "c"] },
  },
  required: ["text"],  // 必填字段
}
```

> 提示：`description` 写得越清楚，AI 调用得越准确。

## 开发步骤

### 1. 创建插件文件

```bash
# 便携版：在解压目录的 plugins/ 下新建
plugins/my-plugin.mjs

# 源码开发：在项目根目录 plugins/ 下新建
plugins/my-plugin.mjs
```

### 2. 编写最小可用插件

```js
export default {
  id: "my-plugin",
  name: "我的插件",
  version: "1.0.0",
  description: "最小示例",
  author: "me",
  tools: [
    {
      name: "ping",
      description: "测试插件是否加载成功",
      async run() {
        return "pong";
      },
    },
  ],
};
```

### 3. 加载测试

- 重启应用，或「插件」页点「重新加载」
- 「插件」页应显示你的插件，状态为 `loaded`
- 若显示 `error`，错误详情会显示在插件卡片上

### 4. 用测试台调试

「插件」页提供**工具测试台**：选择你的工具、填入 JSON 参数、直接执行，无需经过 AI 对话。

### 5. 在对话中验证

回到「AI 对话」页，用自然语言触发工具，例如：
> "用我的插件 ping 一下"

## 调试与测试

### 查看日志

插件的 `ctx.log` 输出会进入服务器日志。源码开发时可看终端输出；便携版看 `data/` 下日志或服务器控制台。

### 常见错误

| 现象 | 原因 | 解决 |
|------|------|------|
| 插件状态 `error` | 语法错误 / 导出格式不对 | 看插件卡片上的错误详情 |
| 工具没出现在 AI 可用列表 | `id` 重名冲突 | 改 `id` 或工具名 |
| `run` 超时 | 执行超过 60 秒 | 优化耗时逻辑或分批处理 |
| AI 不调用工具 | `description` 不清晰 | 重写描述，说明用途和时机 |

### 工具名冲突规则

工具最终名称为 `<插件id>_<工具名>`。若与已有工具重名，该工具会被**跳过**并在插件页显示原因。

## 官方插件示例

本仓库 `plugins/` 目录包含两个官方插件，可直接参考：

### 1. 二维码生成器（official-qr.mjs）

- 把文本/链接生成二维码 ASCII 图
- 内联了 [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 库（MIT）
- 支持中文和任意 UTF-8 文本
- 关键点：展示如何处理**复杂依赖**（内联库代码保持单文件自包含）

### 2. 密码生成器（official-password.mjs）

- `generate`：生成高强度随机密码（可配置长度/符号/数量）
- `strength`：评估密码强度（长度、字符多样性、弱模式检测）
- 关键点：展示**多工具插件**、参数校验、边界处理

建议先阅读这两个文件的源码再动手开发。

## 最佳实践

1. **单文件自包含**：尽量不依赖外部 npm 包（插件加载器不解析依赖）。需要库时把库代码内联进插件文件。
2. **描述写清楚**：`description` 是 AI 决定何时调用的唯一依据，写明"做什么 + 什么时候用"。
3. **参数要校验**：AI 可能传错类型或缺字段，`run` 里做好默认值和范围校验。
4. **危险操作加 confirm**：删除、写入、命令执行等设 `confirm: true`。
5. **返回值友好**：返回给 AI 的文本要简洁、有信息量，避免冗长。
6. **控制输出体积**：二维码/日志类工具限制长度，避免撑爆对话上下文。
7. **错误要可读**：捕获异常并返回人类可读的错误信息，而非抛栈。

## 常见问题

**Q：插件执行超时怎么办？**
A：单个工具执行上限 60 秒。耗时操作请拆分或改为异步轮询模式。

**Q：插件能访问网络吗？**
A：可以，用 `ctx.fetch`（标准 fetch API）。

**Q：插件能读写文件吗？**
A：可以读写 `ctx.dataDir`（数据目录）。访问 `ctx.root`（项目根目录）请谨慎，避免破坏主程序文件。

**Q：插件停用后会怎样？**
A：「插件」页可启用/停用。停用后工具立即对 AI 不可见，状态持久化在 `data/plugins.json`。

**Q：支持热重载吗？**
A：支持。「插件」页点「重新加载」即可，无需重启应用。

**Q：插件安全吗？**
A：插件在服务器进程内执行，**请仅安装可信代码**。恶意插件可以读写文件、发起网络请求。

---

## 贡献

欢迎提交你开发的插件到本分支（`plugin-dev`）：

1. Fork 本仓库
2. 在 `plugins/` 下添加你的插件
3. 提交 Pull Request，说明插件用途和测试结果

请确保插件经过充分测试，且不依赖外部 npm 包。