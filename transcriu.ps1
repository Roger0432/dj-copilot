# Resume the private catalog on the original analysis computer.
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
$previousPath = $env:PYTHONPATH
try {
    if ((Test-Path .tools/asr) -and (Test-Path .tools/ai)) {
        $python = .tools/uv.exe python find --managed-python --system 3.12
        $env:PYTHONPATH = "$PWD/.tools/asr;$PWD/.tools/ai;$PWD"
    } else {
        $python = 'python'
    }
    & $python desktop/lyrics.py @args
    if ($LASTEXITCODE -ne 0) { throw 'Transcripció incompleta. Reprèn-la amb el mateix script.' }
} finally {
    $env:PYTHONPATH = $previousPath
    Pop-Location
}
