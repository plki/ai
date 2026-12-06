#!/usr/bin/env bash
# 智能桌面助手 - 启动器（Linux / macOS）
set -euo pipefail
cd "$(dirname "$0")"

PORT=$(node -p "try{require('./config/config.json').web.port}catch(e){7860}" 2>/dev/null || echo 7860)
STARTED_OLLAMA=0
OLLAMA_PID=""

if command -v ollama >/dev/null 2>&1; then
  if ! curl -s --max-time 2 "http://127.0.0.1:11434/api/tags" >/dev/null 2>&1; then
    echo "[..] 启动 Ollama ..."
    ollama serve >/dev/null 2>&1 &
    OLLAMA_PID=$!
    STARTED_OLLAMA=1
    for i in $(seq 1 15); do
      sleep 2
      if curl -s --max-time 2 "http://127.0.0.1:11434/api/tags" >/dev/null 2>&1; then break; fi
    done
  else
    echo "[OK] Ollama 已在运行"
  fi
else
  echo "[..] 未检测到 Ollama（可选，仅本地模型需要）"
fi

( sleep 3
  URL="http://127.0.0.1:${PORT}"
  if command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1
  elif command -v open >/dev/null 2>&1; then open "$URL" >/dev/null 2>&1
  fi ) &

echo "启动中… 浏览器将自动打开 http://127.0.0.1:${PORT}  （Ctrl+C 停止）"
set +e
npm start
CODE=$?
set -e

if [ "$STARTED_OLLAMA" = "1" ] && [ -n "$OLLAMA_PID" ]; then
  kill "$OLLAMA_PID" 2>/dev/null || true
  echo "[OK] 已停止由本启动器启动的 Ollama"
fi
exit $CODE
