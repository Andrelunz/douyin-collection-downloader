@echo off
chcp 65001 >nul
setlocal
rem 抖音网页里「打开 App」的按钮会请求 bytedance:// 和 douyin-pc:// 协议。
rem 本机没注册这两个协议的处理程序，Windows 就弹「获取打开此链接的应用」+ 跳微软商店。
rem 这里把两个协议注册成「立刻退出的空处理器」，弹窗彻底消失。
rem 卸载：reg delete "HKCU\Software\Classes\bytedance"  /f
rem       reg delete "HKCU\Software\Classes\douyin-pc" /f

set "NOOP=%~dp0_noop_protocol.vbs"
> "%NOOP%" echo WScript.Quit 0

for %%P in (bytedance douyin-pc) do (
  reg add "HKCU\Software\Classes\%%P" /ve /d "URL:%%P Protocol" /f >nul
  reg add "HKCU\Software\Classes\%%P" /v "URL Protocol" /d "" /f >nul
  reg add "HKCU\Software\Classes\%%P\shell\open\command" /ve /d "wscript.exe \"%NOOP%\" \"%%1\"" /f >nul
  if errorlevel 1 (
    echo [失败] 注册 %%P 协议失败。
    pause
    exit /b 1
  )
)

echo [完成] 已注册 bytedance:// 与 douyin-pc:// 的静默处理器，以后不会再弹选择应用的窗口。
echo 如需还原：
echo   reg delete "HKCU\Software\Classes\bytedance"  /f
echo   reg delete "HKCU\Software\Classes\douyin-pc" /f
pause
