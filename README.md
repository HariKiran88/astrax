---
title: Astrax
emoji: 🎬
colorFrom: indigo
colorTo: yellow
sdk: docker
app_port: 7860
pinned: false
license: mit
---

# Astrax

AI animation studio: turn a story into a p5.js film with scenes, subtitles and narration.
Powered by [p5.js](https://p5js.org) and [p5.brush](https://github.com/acamposuribe/p5.brush).

## Install (Windows)

Download **Astrax Setup x.y.z.exe** from the [latest release](https://github.com/HariKiran88/astrax/releases/latest)
and run it. The installer shows what it installs and lets you choose the folder. Astrax then
updates itself: when a new release is published it downloads it in the background and asks
you to restart.

Your projects and API keys are stored in `%APPDATA%\Astrax` and survive updates and uninstalls.

## API keys

Open **Settings** in the app and paste the keys you want (all optional, free tiers work):
Gemini, Groq, OpenRouter, Anthropic, Sketchfab. Keys stay on your machine in `.env`.

## Develop

```powershell
python -m venv .venv
.venv\Scripts\pip install -r backend\requirements-test.txt
npm --prefix frontend install
npm --prefix frontend run build
.venv\Scripts\python scripts\dev.py --production    # web UI at http://127.0.0.1:5173
npm --prefix desktop install
npm --prefix desktop start                          # desktop shell from source
.venv\Scripts\python -m pytest backend\tests -q
```

Layout: `backend/` FastAPI server, `frontend/` React UI, `shared/` prompts and scene engine,
`desktop/` Electron shell and installer config, `scripts/` dev helpers.

## Build the installer

```powershell
.\scripts\build-installer.ps1      # output: release\Astrax Setup <version>.exe
```

## Release and auto-update

1. Bump `version` in `desktop/package.json`.
2. `git tag v0.1.1 && git push --tags`.
3. GitHub Actions builds the installer and attaches it, with `latest.yml`, to the release.
   Installed apps pick it up on next launch.

The installer is unsigned, so Windows SmartScreen shows "More info → Run anyway" the first time.

## Hugging Face Space

The same backend and web UI run as a Docker Space (see `Dockerfile`). Add API keys as Space
secrets (`GEMINI_API_KEY`, `GROQ_API_KEY`, ...). Spaces are shared and have no local disk
persistence, so saved projects are lost on restart.

# Try the bundled example

Open **Story → Film** and load `examples/arin-and-the-dragon.txt` to create a
full sample project. A matching project JSON can include separate `dialogue`
English subtitles plus optional `narration.hindi` and `narration.telugu` tracks.

## Licence

MIT. Bundled p5.js and p5.brush keep their own licences.
