@echo off
chcp 65001 >nul
title EchoStream 快捷启动
echo.
echo   ╔══════════════════════════════════╗
echo   ║     EchoStream 音乐播放器       ║
echo   ║  以 B 站音源为核心 · 启动中    ║
echo   ╚══════════════════════════════════╝
echo.
cd /d "%~dp0"
echo [1/2] 检查依赖...
if not exist "node_modules" (
    echo   首次启动，安装依赖中...
    call npm install
)
echo [2/2] 启动开发服务器...
start "" "%~dp0EchoStream - 快捷方式.lnk" 2>nul
npm run dev
pause
