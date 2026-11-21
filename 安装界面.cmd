@echo off
chcp 65001 >nul
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 (
  echo 未找到 npm，请先安装 Node.js 20 以上版本。
  pause
  exit /b 1
)
cd /d "%~dp0ui"
call npm install
if errorlevel 1 goto :fail
if not exist "node_modules\electron\dist\electron.exe" (
  echo 正在补装 Electron 本体...
  call node node_modules\electron\install.js
  if errorlevel 1 goto :fail
)
call npm run build
if errorlevel 1 goto :fail
echo.
echo 界面安装完成。双击“启动界面.cmd”即可打开。
pause
exit /b 0
:fail
echo.
echo 安装失败，请保留此窗口中的错误信息。
pause
exit /b 1
