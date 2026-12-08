@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo 未找到虚拟环境。请在项目根目录执行：
  echo   uv venv --python 3.11 .venv
  echo   uv pip install --python .venv\Scripts\python.exe -r requirements.txt
  pause
  exit /b 1
)
if not exist "ui\node_modules\electron\dist\electron.exe" (
  echo 界面还没装好。请在 ui 目录依次执行：
  echo   npm install
  echo   npm run build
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
