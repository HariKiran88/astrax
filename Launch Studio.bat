@echo off
rem Starts Astrax Studio and opens it in the browser. Close this window to stop it.
cd /d "%~dp0"
for /d %%D in (".tools\node\node-*") do set "PATH=%~dp0%%D;%PATH%"
set "PY=python"
if exist ".venv\Scripts\python.exe" set "PY=.venv\Scripts\python.exe"
"%PY%" scripts\dev.py --open
if errorlevel 1 pause
