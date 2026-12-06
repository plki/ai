// 示例插件：演示插件接口的写法。
// 把本文件复制为 plugins/my-plugin.mjs 后修改即可开发自己的工具。
export default {
  id: "example",
  name: "示例插件",
  version: "1.0.0",
  description: "演示插件，包含两个无害的文本工具，可直接删除或禁用。",
  author: "智能桌面助手",
  tools: [
    {
      name: "word_count",
      description: "统计文本的字符数、单词数与行数",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "要统计的文本" },
        },
        required: ["text"],
      },
      async run(args) {
        const text = String(args.text ?? "");
        const lines = text.split("\n").length;
        const words = text.trim() ? text.trim().split(/\s+/).length : 0;
        return `字符数: ${[...text].length}\n单词数: ${words}\n行数: ${lines}`;
      },
    },
    {
      name: "reverse",
      description: "反转字符串",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "要反转的文本" },
        },
        required: ["text"],
      },
      async run(args) {
        return [...String(args.text ?? "")].reverse().join("");
      },
    },
  ],
};
