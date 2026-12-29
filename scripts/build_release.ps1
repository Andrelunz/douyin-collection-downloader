# 构建 Windows x64 免安装绿色发行包（Electron 界面 + PyInstaller 内置 Python 后端）
# 用法：powershell -ExecutionPolicy Bypass -File scripts\build_release.ps1
param(
    [switch]$SkipZip
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$uiDir = Join-Path $root 'ui'
$pkg = Get-Content (Join-Path $uiDir 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$version = [string]$pkg.version
$releaseName = "douyin-collection-downloader-v$version-win-x64"
$releaseRoot = Join-Path $root 'release'
$stageDir = Join-Path $releaseRoot $releaseName
$zipPath = Join-Path $releaseRoot "$releaseName.zip"
$pyWork = Join-Path $env:TEMP 'douyin-pyinstaller-build'
$pyVenv = Join-Path $env:TEMP 'douyin-pyinstaller-venv'
$pyExe = Join-Path $pyVenv 'Scripts\python.exe'
$electronDist = Join-Path $uiDir 'node_modules\electron\dist'

if (-not (Test-Path (Join-Path $electronDist 'electron.exe'))) {
    throw "缺少 Electron 运行时：$electronDist\electron.exe（请先在 ui 目录执行 npm install）"
}

Write-Host "[1/4] 构建前端 (ui/dist)..."
Push-Location $uiDir
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build 失败 (exit=$LASTEXITCODE)" }
} finally {
    Pop-Location
}

Write-Host "[2/4] 准备 PyInstaller 构建环境并打包后端 (server.exe)..."
if (-not (Test-Path $pyExe)) {
    uv venv --python 3.11 $pyVenv
    if ($LASTEXITCODE -ne 0) { throw "uv venv 失败" }
}
uv pip install --python $pyExe -r (Join-Path $root 'requirements.txt') pyinstaller
if ($LASTEXITCODE -ne 0) { throw "uv pip install 失败" }

if (Test-Path $pyWork) { Remove-Item -Recurse -Force $pyWork }
New-Item -ItemType Directory -Path $pyWork -Force | Out-Null

Push-Location $root
try {
    & $pyExe -m PyInstaller `
        --onedir `
        --console `
        --noconfirm `
        --clean `
        --name server `
        --distpath (Join-Path $pyWork 'dist') `
        --workpath (Join-Path $pyWork 'work') `
        --specpath $pyWork `
        --collect-data DrissionPage `
        --collect-submodules DrissionPage `
        --collect-data tldextract `
        --hidden-import favorites `
        --hidden-import app_settings `
        --hidden-import reorganizer `
        --hidden-import douyin_api `
        --hidden-import downloader_core `
        --hidden-import douyin_collection_downloader `
        (Join-Path $root 'server.py')
    if ($LASTEXITCODE -ne 0) { throw "PyInstaller 打包失败 (exit=$LASTEXITCODE)" }
} finally {
    Pop-Location
}

Write-Host "[3/4] 组装免安装便携目录：$stageDir"
if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
New-Item -ItemType Directory -Path $stageDir -Force | Out-Null

# 复制 Electron 运行时（排除默认演示包 default_app.asar）
Copy-Item -Path (Join-Path $electronDist '*') -Destination $stageDir -Recurse -Force
$defaultAsar = Join-Path $stageDir 'resources\default_app.asar'
if (Test-Path $defaultAsar) { Remove-Item -Force $defaultAsar }
Rename-Item -Path (Join-Path $stageDir 'electron.exe') -NewName 'douyin-downloader.exe'

# 写入应用资源 resources/app
$appDir = Join-Path $stageDir 'resources\app'
New-Item -ItemType Directory -Path $appDir -Force | Out-Null
Copy-Item -Path (Join-Path $uiDir 'dist') -Destination (Join-Path $appDir 'dist') -Recurse -Force
Copy-Item -Path (Join-Path $uiDir 'electron') -Destination (Join-Path $appDir 'electron') -Recurse -Force

$appPkg = @{
    name    = 'douyin-collection-downloader'
    version = $version
    private = $true
    main    = 'electron/main.cjs'
} | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText((Join-Path $appDir 'package.json'), $appPkg, (New-Object System.Text.UTF8Encoding($false)))

# 写入内置 Python 后端 resources/backend
$backendSrc = Join-Path $pyWork 'dist\server'
$backendDst = Join-Path $stageDir 'resources\backend'
Copy-Item -Path $backendSrc -Destination $backendDst -Recurse -Force

# 附带协议空脚本与使用说明
Copy-Item -Path (Join-Path $root '_noop_protocol.vbs') -Destination $stageDir -Force
Copy-Item -Path (Join-Path $root 'README.md') -Destination $stageDir -Force

if (-not $SkipZip) {
    Write-Host "[4/4] 压缩发行包：$zipPath"
    if (Test-Path $zipPath) { Remove-Item -Force $zipPath }
    & $pyExe -c @"
import os, pathlib, zipfile
stage = pathlib.Path(r'$stageDir')
out = pathlib.Path(r'$zipPath')
root_parent = stage.parent
with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for p in sorted(stage.rglob('*')):
        if p.is_file():
            zf.write(p, p.relative_to(root_parent).as_posix())
size_mb = out.stat().st_size / (1024 * 1024)
print(f'ZIP OK: {out} ({size_mb:.1f} MB)')
"@
    if ($LASTEXITCODE -ne 0) { throw "压缩发行包失败" }
    $hash = (Get-FileHash -Path $zipPath -Algorithm SHA256).Hash
    Write-Host "SHA256: $hash"
} else {
    Write-Host "[4/4] 跳过压缩 (-SkipZip)，目录就绪：$stageDir"
}
