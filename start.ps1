param([int]$Port=8086, [string]$BindAddress="127.0.0.1")
$ErrorActionPreference="Stop"
Set-Location $PSScriptRoot
if (Test-Path .tools/packages/fastapi) {
    $pythonPath = .tools/uv.exe python find --managed-python --system 3.12
    $env:PYTHONPATH="$PSScriptRoot/.tools/packages"
} elseif (Test-Path .venv/Scripts/python.exe) {
    $pythonPath = ".venv/Scripts/python.exe"
} else {
    $pythonPath = "python"
}
if (!(Test-Path frontend/dist/index.html)) {
    throw "Executa npm.cmd --prefix frontend run build primer."
}
& $pythonPath -m uvicorn backend.main:app --host $BindAddress --port $Port
