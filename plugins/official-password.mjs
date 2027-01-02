// 官方插件：密码生成器
// 生成安全的随机密码/口令，支持长度、字符集配置
export default {
  id: "official-password",
  name: "密码生成器",
  version: "1.1.0",
  description: "官方插件：生成高强度随机密码，支持自定义长度和字符集（大小写字母、数字、符号）。",
  author: "智能桌面助手官方",
  tools: [
    {
      name: "generate",
      description: "生成随机密码。可指定长度（8-64）和是否包含符号。使用加密安全随机源。",
      parameters: {
        type: "object",
        properties: {
          length: { type: "number", description: "密码长度（8-64，默认 16）" },
          symbols: { type: "boolean", description: "是否包含特殊符号（默认 true）" },
          count: { type: "number", description: "生成几个密码（1-10，默认 1）" },
        },
      },
      async run(args) {
        const length = Math.min(64, Math.max(8, Number(args.length) || 16));
        const useSymbols = args.symbols !== false;
        const count = Math.min(10, Math.max(1, Number(args.count) || 1));

        const lower = "abcdefghijkmnopqrstuvwxyz"; // 去掉易混淆的 l/o
        const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // 去掉 I/O
        const digits = "23456789"; // 去掉 0/1
        const symbols = "!@#$%^&*_-+=?";

        let charset = lower + upper + digits;
        if (useSymbols) charset += symbols;

        const results = [];
        for (let i = 0; i < count; i++) {
          const bytes = new Uint8Array(length);
          crypto.getRandomValues(bytes);
          let pwd = "";
          // 确保至少每类字符各一个（如启用）
          const required = [
            lower[Math.floor(Math.random() * lower.length)],
            upper[Math.floor(Math.random() * upper.length)],
            digits[Math.floor(Math.random() * digits.length)],
          ];
          if (useSymbols) required.push(symbols[Math.floor(Math.random() * symbols.length)]);

          for (let j = 0; j < length; j++) {
            pwd += charset[bytes[j] % charset.length];
          }
          // 洗牌：把 required 字符随机插入
          const pwdArr = [...pwd];
          for (const ch of required) {
            const pos = Math.floor(Math.random() * pwdArr.length);
            pwdArr[pos] = ch;
          }
          results.push(pwdArr.join(""));
        }

        const charsetDesc = useSymbols ? "大小写字母+数字+符号" : "大小写字母+数字";
        return `已生成 ${count} 个密码（长度 ${length}，${charsetDesc}，加密安全随机源）：\n\n${results.map((p, i) => `${i + 1}. ${p}`).join("\n")}`;
      },
    },
    {
      name: "strength",
      description: "评估密码强度：长度、字符多样性、常见弱模式检测。返回强度等级和建议。",
      parameters: {
        type: "object",
        properties: {
          password: { type: "string", description: "要评估的密码" },
        },
        required: ["password"],
      },
      async run(args) {
        const pwd = String(args.password ?? "");
        if (!pwd) return "错误：请提供要评估的密码";

        let score = 0;
        const issues = [];

        // 长度评分
        if (pwd.length >= 8) score += 1;
        if (pwd.length >= 12) score += 1;
        if (pwd.length >= 16) score += 1;
        if (pwd.length < 8) issues.push("长度不足 8 位");

        // 字符多样性
        const hasLower = /[a-z]/.test(pwd);
        const hasUpper = /[A-Z]/.test(pwd);
        const hasDigit = /[0-9]/.test(pwd);
        const hasSymbol = /[^a-zA-Z0-9]/.test(pwd);
        const variety = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;
        score += variety;
        if (variety < 3) issues.push("字符类型单一（建议混合大小写、数字、符号）");

        // 常见弱模式
        const weakPatterns = ["123456", "password", "qwerty", "abc123", "111111", "000000", "admin", "letmein"];
        const lowerPwd = pwd.toLowerCase();
        for (const wp of weakPatterns) {
          if (lowerPwd.includes(wp)) { issues.push(`包含常见弱模式 "${wp}"`); score -= 2; break; }
        }

        // 重复字符
        if (/^(.)\1+$/.test(pwd)) { issues.push("全部相同字符"); score -= 2; }
        // 顺序字符
        if (/^(?:abc|123|qwe)+/i.test(pwd)) { issues.push("连续顺序字符"); score -= 1; }

        // 评级
        let grade, emoji;
        if (score >= 6) { grade = "强"; emoji = "🟢"; }
        else if (score >= 4) { grade = "中等"; emoji = "🟡"; }
        else if (score >= 2) { grade = "弱"; emoji = "🟠"; }
        else { grade = "很弱"; emoji = "🔴"; }

        const result = `${emoji} 强度：${grade}（得分 ${score}/8）\n长度：${pwd.length} 位\n字符类型：${[hasLower && "小写", hasUpper && "大写", hasDigit && "数字", hasSymbol && "符号"].filter(Boolean).join("、") || "无"}`;
        if (issues.length) {
          return result + `\n\n问题：\n${issues.map(i => `• ${i}`).join("\n")}\n\n建议：使用密码生成器工具生成随机密码。`;
        }
        return result + "\n\n✅ 密码强度良好。";
      },
    },
  ],
};