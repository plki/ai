#!/usr/bin/env bash
# 智能桌面助手 AI Desktop Assistant - 一键安装 (macOS / Linux)
# 用法:
#   bash install.sh            # 在当前目录（已是仓库）安装；否则下载到 ~/ai-desktop-assistant
#   AI_INSTALL_DIR=/path bash install.sh
set -euo pipefail

APP_NAME="AI Desktop Assistant"
REPO_ZIP="https://github.com/plki/ai/archive/refs/heads/main.zip"
DEFAULT_DIR="${AI_INSTALL_DIR:-$HOME/ai-desktop-assistant}"

info() { printf '\033[36m[安装]\033[0m %s\n' "$1"; }
ok()   { printf '\033[32m[完成]\033[0m %s\n' "$1"; }
warn() { printf '\033[33m[提示]\033[0m %s\n' "$1"; }
die()  { printf '\033[31m[错误]\033[0m %s\n' "$1" >&2; exit 1; }

echo "=============================================="
echo "  $APP_NAME - 一键安装 v2.0.0"
echo "=============================================="

# ---- 1. Node.js >= 18 ----------------------------------------------
install_node_hint() {
  echo ""
  echo "未检测到 Node.js 18+，请先安装："
  echo "  macOS:          brew install node"
  echo "  Ubuntu/Debian:  sudo apt-get install -y nodejs npm"
  echo "  或使用 nvm:     curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash && nvm install 20"
  echo "  官方安装包:     https://nodejs.org/"
  echo ""
}
if ! command -v node >/dev/null 2>&1; then
  install_node_hint
  die "请先安装 Node.js 18+ 后重新运行本脚本"
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt 18 ]; then
  die "Node.js 版本过低（当前 $(node -v)），需要 >= 18"
fi
ok "Node.js $(node -v)"
if ! command -v npm >/dev/null 2>&1; then
  die "未找到 npm，请随 Node.js 一起安装"
fi

# ---- 2. 定位源码目录 -------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/package.json" ] && [ -d "$SCRIPT_DIR/server" ] && [ -d "$SCRIPT_DIR/web" ]; then
  APP_DIR="$SCRIPT_DIR"
  info "使用当前目录作为安装目录: $APP_DIR"
else
  APP_DIR="$DEFAULT_DIR"
  info "下载最新源码到 $APP_DIR ..."
  TMP_ZIP="$(mktemp -t ai-desktop-assistant.XXXXXX.zip)"
  TMP_DIR="$(mktemp -d -t ai-desktop-assistant.XXXXXX)"
  if command -v curl >/dev/null 2>&1; then
    curl -fL --retry 3 -o "$TMP_ZIP" "$REPO_ZIP" || die "下载失败，请检查网络"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$TMP_ZIP" "$REPO_ZIP" || die "下载失败，请检查网络"
  else
    die "需要 curl 或 wget 来下载源码"
  fi
  if command -v unzip >/dev/null 2>&1; then
    unzip -q "$TMP_ZIP" -d "$TMP_DIR"
  elif command -v python3 >/dev/null 2>&1; then
    python3 -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "$TMP_ZIP" "$TMP_DIR"
  else
    die "需要 unzip 或 python3 来解压安装包"
  fi
  rm -f "$TMP_ZIP"
  INNER=$(find "$TMP_DIR" -mindepth 1 -maxdepth 1 -type d | head -n1)
  [ -n "$INNER" ] && [ -f "$INNER/package.json" ] || die "安装包结构异常（未找到 package.json）"
  if [ -d "$APP_DIR" ]; then
    BAK="${APP_DIR}.bak-$(date +%Y%m%d%H%M%S)"
    warn "已存在 $APP_DIR ，重命名备份为 $BAK"
    mv "$APP_DIR" "$BAK"
  fi
  mv "$INNER" "$APP_DIR"
  rmdir "$TMP_DIR" 2>/dev/null || true
fi

# ---- 3. 安装依赖并构建 ----------------------------------------------
cd "$APP_DIR"
info "安装 npm 依赖（首次较慢）..."
if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
info "构建前端..."
npm run build
ok "依赖安装与构建完成"

# ---- 4. 启动器 & 桌面快捷方式 -----------------------------------------
chmod +x "$APP_DIR/launcher.sh" 2>/dev/null || true
DESKTOP_FILE="$HOME/.local/share/applications/ai-desktop-assistant.desktop"
if [ "$(uname)" = "Darwin" ]; then
  SHORTCUT="$HOME/Desktop/AI Desktop Assistant.command"
  printf '#!/bin/bash\ncd "%s"\nexec bash ./launcher.sh\n' "$APP_DIR" > "$SHORTCUT"
  chmod +x "$SHORTCUT"
  ok "桌面快捷方式: $SHORTCUT"
else
  mkdir -p "$HOME/.local/share/applications"
  cat > "$DESKTOP_FILE" <<EOF2
[Desktop Entry]
Type=Application
Name=智能桌面助手
Comment=AI Desktop Assistant
Exec=bash $APP_DIR/launcher.sh
Path=$APP_DIR
Terminal=false
Categories=Utility;
EOF2
  chmod +x "$DESKTOP_FILE"
  ok "已创建应用菜单项: $DESKTOP_FILE"
fi

# ---- 5. 完成 ----------------------------------------------------------
echo ""
echo "=============================================="
echo "  安装完成！"
echo "  启动方式:"
echo "    1) 双击桌面/应用菜单中的「智能桌面助手」"
echo "    2) 或在终端运行:  cd \"$APP_DIR\" && bash launcher.sh"
echo ""
echo "  打开后即可在浏览器看到界面（默认 http://localhost:7860）"
echo "  想启用 AI 对话：安装 Ollama 并 ollama pull qwen2.5:1.5b，"
echo "  或在网页「设置」里填入云端 API 的 Base URL / Key / 模型。"
echo "=============================================="
