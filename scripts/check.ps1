# 唯一判据入口。四条都跑（docs 断言 + unittest + self-check + ui build）；任何一条失败 exit 1。
# unittest 的 "OK" 走 stderr，PowerShell 会把它记成 exit 1，所以按输出判断，不看 $LASTEXITCODE。
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
$fail = 0

$py = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path $py)) { Write-Host "missing $py"; exit 1 }

# 0) docs self-check: hot rows / pit index vs pits / links
$script:stepOk = $false
& $py scripts\verify_docs.py
$script:stepOk = ($LASTEXITCODE -eq 0)
if (-not $script:stepOk) { $script:fail++ }
Write-Host "  verify-docs $(if ($script:stepOk) {'ok'} else {'FAIL'})"

# 1) unittest：看输出里的 OK/FAILED，不看退出码
$script:stepOk = $false
$out = & $py -m unittest discover -s tests -q 2>&1 | Out-String
Write-Host $out.TrimEnd()
$script:stepOk = ($out -match '(?m)^OK\b') -and ($out -notmatch '(?m)^(FAILED|ERROR)\b')
if (-not $script:stepOk) { $script:fail++ }
Write-Host "  unittest $(if ($script:stepOk) {'ok'} else {'FAIL'})"

# 2) 数据层冒烟
$script:stepOk = $false
& $py server.py --self-check
$script:stepOk = ($LASTEXITCODE -eq 0)
if (-not $script:stepOk) { $script:fail++ }
Write-Host "  self-check $(if ($script:stepOk) {'ok'} else {'FAIL'})"

# 3) 前端编译
$script:stepOk = $false
Push-Location (Join-Path $root 'ui')
& npm run build
$script:stepOk = ($LASTEXITCODE -eq 0)
Pop-Location
if (-not $script:stepOk) { $script:fail++ }
Write-Host "  ui build $(if ($script:stepOk) {'ok'} else {'FAIL'})"

Pop-Location
if ($fail -gt 0) { Write-Host "check: FAIL ($fail)"; exit 1 }
Write-Host "check: 4 pass"
exit 0
