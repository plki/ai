<div align="center">

<img src="assets/logo.png" alt="智能桌面助手" width="96" height="96" />

# 智能桌面助手 · 插件开发

🔌 为 AI Desktop Assistant 编写自定义插件，无需修改主程序即可扩展 AI 工具能力

</div>

> 本分支（`plugin-dev`）专门存放**插件源码与开发文档**。主程序代码请见 [main 分支](https://github.com/plki/ai/tree/main)。

## 分支内容

```
plugin-dev/
├── README.md              # 本文件（分支说明）
├── PLUGIN-DEV.md          # 插件开发指南（完整文档）
├── assets/
│   └── logo.png         # 项目图标
└── plugins/              # 插件源码目录
    ├── example.mjs         # 官方示例插件（最小可用模板）
    ├── official-qr.mjs      # 官方插件：二维码生成器
    └── official-password.mjs # 官方插件：密码生成器
```

## 快速开始

1. 阅读 [**PLUGIN-DEV.md**](PLUGIN-DEV.md) — 完整开发指南（插件接口、参数定义、调试方法、最佳实践、FAQ）
2. 参考 `plugins/` 下的三个示例：
   - **example.mjs** — 最小可用模板，5 分钟上手
   - **official-qr.mjs** — 二维码生成器（展示内联第三方库、中文/UTF-8 支持、ASCII 渲染）
   - **official-password.mjs** — 密码生成器（展示多工具插件、参数校验、强度评估）
3. 把你的插件文件放进 `plugins/` 目录，重启应用或点「插件 → 重新加载」即可生效

## 最小插件示例

```js
// plugins/my-plugin.mjs
export default {
  id: "my-plugin",           // 唯一标识：小写字母、数字、下划线
  name: "我的插件",          // 显示名称
  version: "1.0.0",          // 版本号
  description: "插件功能说明", // AI 根据这个决定何时调用
  author: "你的名字",
  tools: [
    {
      name: "hello",          // AI 看到的完整名称：my-plugin_hello
      description: "向某人打招呼",
      parameters: {
        type: "object",
        properties: { who: { type: "string", description: "对方名字" } },
        required: ["who"],
      },
      async run(args, ctx) {
        return `你好，${args.who ?? "世界"}`;
      },
    },
  ],
};
```

## 插件能做什么

- **扩展 AI 工具** — 让 AI 在对话中调用你写的函数（文件处理、网络请求、数据转换……）
- **单文件自包含** — 一个 `.mjs` 文件即可，不依赖外部 npm 包（需要库时内联进文件）
- **热重载** — 「插件」页点「重新加载」即可，无需重启应用
- **工具测试台** — 不经过 AI 对话，直接填参数测试工具

## 贡献插件

1. Fork 本仓库
2. 在 `plugins/` 下添加你的插件文件
3. 提交 Pull Request 到 **`plugin-dev` 分支**，说明：
   - 插件用途和触发场景
   - 测试结果（截图或日志）

### 贡献要求

- ✅ 单文件自包含（`.mjs`，不依赖 node_modules）
- ✅ 经过充分测试（用「插件 → 工具测试台」验证）
- ✅ 参数有校验（AI 可能传错类型或缺字段）
- ✅ 危险操作设 `confirm: true`（删除、写入、命令执行等）
- ❌ 不要引入外部 npm 依赖
- ❌ 不要访问 `ctx.root` 以外的敏感路径

## 相关资源

- [完整开发文档 → PLUGIN-DEV.md](PLUGIN-DEV.md)
- [主仓库（main 分支）](https://github.com/plki/ai)
- [官方网站](https://desktopassistant.ccwu.cc)
- [最新 Release](https://github.com/plki/ai/releases/latest)

## 许可证

MIT License — 详见主仓库 [LICENSE](LICENSE)。