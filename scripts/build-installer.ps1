$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$python = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) {
  python -m venv .venv
  & $python -m pip install -r backend\requirements.txt pyinstaller
}

npm --prefix frontend ci
npm --prefix frontend run build

Push-Location backend
& $python -m PyInstaller server.py --name astrax-server --onedir --noconfirm --clean `
  --distpath ..\build\server --workpath ..\build\work --specpath ..\build --paths . `
  --collect-submodules uvicorn --collect-submodules app --collect-all piper_tts `
  --hidden-import dotenv
Pop-Location

npm --prefix desktop install
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npm --prefix desktop run dist
Write-Host "Installer: $root\release"
