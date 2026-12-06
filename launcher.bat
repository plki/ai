@echo off
chcp 65001 >nul
title 智能桌面助手
cd /d "%~dp0"
setlocal enabledelayedexpansion

echo ========================================
echo   智能桌面助手 启动中...
echo ========================================

set "PORT=7860"
for /f "delims=" %%v in ('node -p "try{require('./config/config.json').web.port}catch(e){7860}" 2^>nul') do set "PORT=%%v"

:: 检查 Ollama（可选，仅本地模型需要）
set "STARTED_OLLAMA=0"
where ollama >nul 2>&1
if not errorlevel 1 (
    curl -s --max-time 2 http://127.0.0.1:11434/api/tags >nul 2>&1
    if errorlevel 1 (
        echo [..] 启动 Ollama ...
        start /min "" ollama serve
        set "STARTED_OLLAMA=1"
        set "WAITED=0"
        :wait_ollama
        timeout /t 2 /nobreak >nul
        set /a WAITED+=2
        curl -s --max-time 2 http://127.0.0.1:11434/api/tags >nul 2>&1
        if errorlevel 1 (
            if !WAITED! lss 30 goto wait_ollama
            echo [警告] Ollama 启动超时，本地模型可能不可用
        )
    ) else (
        echo [OK] Ollama 已在运行
    )
) else (
    echo [..] 未检测到 Ollama（可选，仅本地模型需要）
)

:: 3 秒后自动打开浏览器
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:%PORT%"

echo [..] 启动服务 http://127.0.0.1:%PORT%  ^(按 Ctrl+C 停止^)
call npm start
set "EXIT_CODE=%errorlevel%"

if "%STARTED_OLLAMA%"=="1" (
    taskkill /f /im ollama.exe >nul 2>&1
    echo [OK] 已停止由本启动器启动的 Ollama
)

if %EXIT_CODE% neq 0 (
    echo.
    echo [错误] 程序异常退出（代码 %EXIT_CODE%）
    pause
)
endlocal
