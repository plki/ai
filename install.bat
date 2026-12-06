@echo off
chcp 65001 >nul
title AI Desktop Assistant - 一键安装
setlocal enabledelayedexpansion

echo ==============================================
echo   智能桌面助手 AI Desktop Assistant - 安装
echo ==============================================
echo.

:: ---------- 1. Node.js ----------
echo [1/4] 检查 Node.js ...
where node >nul 2>&1
if errorlevel 1 (
    echo   [..] 未找到 Node.js，尝试用 winget 自动安装...
    where winget >nul 2>&1
    if not errorlevel 1 (
        winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
        if errorlevel 1 (
            echo   [FAIL] winget 安装失败，请手动安装后重试：
            echo          https://nodejs.org/
            pause
            exit /b 1
        )
        set "PATH=%PATH%;%ProgramFiles%\nodejs"
    ) else (
        echo   [FAIL] 未检测到 winget，请手动安装 Node.js 18+：
        echo          https://nodejs.org/
        start https://nodejs.org/
        pause
        exit /b 1
    )
)
for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"
echo   [OK] Node.js %NODE_VER%

:: ---------- 2. 定位源码目录 ----------
echo [2/4] 准备源码 ...
set "APP_DIR=%~dp0"
if exist "%APP_DIR%package.json" if exist "%APP_DIR%server" if exist "%APP_DIR%web" (
    echo   [OK] 使用当前目录: %APP_DIR%
) else (
    set "APP_DIR=%USERPROFILE%\ai-desktop-assistant"
    set "ZIP=%TEMP%\ai-desktop-assistant.zip"
    echo   [..] 下载最新源码到 %APP_DIR% ...
    powershell -NoProfile -Command "try { Invoke-WebRequest -Uri 'https://github.com/plki/ai/archive/refs/heads/main.zip' -OutFile '%ZIP%' } catch { exit 1 }"
    if errorlevel 1 (
        echo   [FAIL] 下载失败，请检查网络后重试
        pause
        exit /b 1
    )
    set "EXTRACT=%TEMP%\ada-extract"
    if exist "%EXTRACT%" rmdir /s /q "%EXTRACT%"
    powershell -NoProfile -Command "Expand-Archive -Path '%ZIP%' -DestinationPath '%EXTRACT%' -Force"
    if errorlevel 1 (
        echo   [FAIL] 解压失败
        pause
        exit /b 1
    )
    del "%ZIP%"
    if exist "%APP_DIR%" ren "%APP_DIR%" "ai-desktop-assistant.bak-%RANDOM%"
    move "%EXTRACT%\ai-main" "%APP_DIR%" >nul
    if errorlevel 1 (
        echo   [FAIL] 安装包结构异常（未找到 ai-main 目录）
        pause
        exit /b 1
    )
    rmdir /s /q "%EXTRACT%"
    echo   [OK] 源码已下载到 %APP_DIR%
)
cd /d "%APP_DIR%"

:: ---------- 3. 安装依赖并构建 ----------
echo [3/4] 安装依赖并构建（首次较慢）...
if exist package-lock.json (
    call npm ci --no-audit --no-fund
) else (
    call npm install --no-audit --no-fund
)
if errorlevel 1 (
    echo   [FAIL] 依赖安装失败
    pause
    exit /b 1
)
call npm run build
if errorlevel 1 (
    echo   [FAIL] 构建失败
    pause
    exit /b 1
)
echo   [OK] 构建完成

:: ---------- 4. 桌面快捷方式 ----------
echo [4/4] 创建桌面快捷方式 ...
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('%USERPROFILE%\Desktop\智能桌面助手.lnk');$s.TargetPath='%APP_DIR%launcher.bat';$s.WorkingDirectory='%APP_DIR%';$s.Save()" 2>nul
if exist "%USERPROFILE%\Desktop\智能桌面助手.lnk" (
    echo   [OK] 已创建桌面快捷方式「智能桌面助手」
) else (
    echo   [提示] 未能创建桌面快捷方式，可直接双击 launcher.bat 启动
)

echo.
echo ==============================================
echo   安装完成！
echo.
echo   启动方式：
echo     1) 双击桌面「智能桌面助手」快捷方式
echo     2) 或双击 %APP_DIR%launcher.bat
echo.
echo   启动后浏览器会自动打开 http://localhost:7860
echo   启用 AI 对话：安装 Ollama 并执行 ollama pull qwen2.5:1.5b
echo   或在网页「设置」填入云端 API 的 Base URL / Key / 模型
echo ==============================================
pause
endlocal
