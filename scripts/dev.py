#!/usr/bin/env python3
"""Run the local FastAPI and Vite Studio servers."""

import argparse
from pathlib import Path
import os
import shutil
import signal
import subprocess
import sys
import time
import urllib.request
import webbrowser


ROOT = Path(__file__).resolve().parents[1]
processes: list[subprocess.Popen] = []


def stop(*_args):
    for process in processes:
        if process.poll() is None:
            process.terminate()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--open", action="store_true", help="Open the Studio in the default browser")
    parser.add_argument(
        "--production",
        action="store_true",
        help="Serve the built frontend from FastAPI instead of starting Vite",
    )
    parser.add_argument("--port", type=int, default=5173, help="Port for the Studio UI")
    parser.add_argument("--backend-port", type=int, default=8000, help="Port for the development API")
    args = parser.parse_args()

    env = os.environ.copy()
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    frontend_dist = ROOT / "frontend" / "dist"
    production = args.production or not npm
    ui_port = args.port
    backend_port = ui_port if production else args.backend_port
    backend = [
        sys.executable,
        "-m",
        "uvicorn",
        "app.main:app",
        "--app-dir",
        str(ROOT / "backend"),
        "--host",
        "127.0.0.1",
        "--port",
        str(backend_port),
    ]
    if production:
        if not frontend_dist.exists():
            print(
                "No production frontend exists. Run: npm --prefix frontend run build",
                file=sys.stderr,
            )
            return 1
        frontend = None
        ui_url = f"http://127.0.0.1:{ui_port}"
        if not npm:
            print("Node.js was not found; serving the existing production build through FastAPI")
    else:
        frontend = [
            npm,
            "--prefix",
            str(ROOT / "frontend"),
            "run",
            "dev",
            "--",
            "--port",
            str(ui_port),
        ]
        ui_url = f"http://127.0.0.1:{ui_port}"

    processes.append(subprocess.Popen(backend, env=env))
    if frontend:
        processes.append(subprocess.Popen(frontend, env=env))
    print(f"Studio UI: {ui_url}")
    print(f"Studio API: http://127.0.0.1:{backend_port}/api/health")
    if args.open:
        for _ in range(30):
            try:
                with urllib.request.urlopen(f"{ui_url}/api/health", timeout=1):
                    webbrowser.open(ui_url)
                    break
            except Exception:
                time.sleep(0.5)
    signal.signal(signal.SIGINT, stop)
    if os.name != "nt":
        signal.signal(signal.SIGTERM, stop)
    try:
        return processes[0].wait()
    finally:
        stop()
        for process in processes:
            try:
                process.wait(timeout=8)
            except subprocess.TimeoutExpired:
                process.kill()


if __name__ == "__main__":
    raise SystemExit(main())
