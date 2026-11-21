@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo 未找到虚拟环境，请先双击运行 安装.cmd
  pause
  exit /b 1
)
if not exist "ui\node_modules\electron\dist\electron.exe" (
  echo 界面还没装好，请先双击运行 安装界面.cmd
  pause
  exit /b 1
)
if not exist "ui\dist\index.html" (
  echo 正在构建界面...
  cd /d "%~dp0ui"
  call npm run build
  cd /d "%~dp0"
)
set "NO_PROXY=*"
set "no_proxy=*"
rem 某些环境会带上这个变量（Electron 会退化成 node，窗口打不开）
set "ELECTRON_RUN_AS_NODE="
start "" "%~dp0ui\node_modules\electron\dist\electron.exe" "%~dp0ui"
exit /b 0
