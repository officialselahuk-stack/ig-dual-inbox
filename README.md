# IG Dual Inbox

[![Syntax Check](https://github.com/officialselahuk-stack/ig-dual-inbox/actions/workflows/syntax-check.yml/badge.svg)](https://github.com/officialselahuk-stack/ig-dual-inbox/actions/workflows/syntax-check.yml)

Desktop Electron wrapper for keeping two personal Instagram accounts logged in side by side with isolated session partitions, unread title badges, feed suggestion filtering, and video Story uploading from a URL.

## Features

- **Two isolated sessions:** Uses persistent Electron partitions (`persist:ig-1` and `persist:ig-2`) so cookies never collide.
- **Quick switching:** Click an account card in the sidebar or press `Ctrl+1` / `Ctrl+2` (`Cmd+1` / `Cmd+2` on macOS).
- **Unread badge tracking:** Reads unread counts from each inbox page title and updates the sidebar and window title.
- **Suggestion filtering:** Hides common `Suggested for you`, `Suggested posts`, and `Suggested accounts` sections inside each view.
- **Video Story uploader:** Downloads a pasted video URL (direct file links or links supported by `yt-dlp`), encodes a 9:16 H.264/AAC MP4 capped at 59 seconds with `ffmpeg`, and uploads it via `upload_story.py` using `instagrapi`.

## Prerequisites

- Node.js and `npm`
- Python 3 with `venv` support
- `ffmpeg` and `yt-dlp`

On Ubuntu / Debian:

```bash
sudo apt update && sudo apt install -y ffmpeg yt-dlp python3-venv
```

## Setup

1. Install Node dependencies:

```bash
npm install
```

2. Create the Python virtual environment and install `instagrapi`:

```bash
python3 -m venv .venv
.venv/bin/pip install --upgrade pip instagrapi
```

3. Customize account labels and initials in `ACCOUNTS` inside `main.js` if you want your own display names.

## Run

```bash
npm start
```

Sign into each account once inside its pane. Electron stores web sessions locally under your OS user data directory, and `upload_story.py` writes `session-ig-1.json` / `session-ig-2.json` locally when uploading Stories.

## Privacy & Caveats

- Never commit or share `session-*.json`, `cookies.txt`, `.env*`, or Electron's profile directory—they grant access to your logged-in accounts. All of these are ignored in `.gitignore`.
- Video Story uploading relies on unofficial tooling (`instagrapi` and `yt-dlp`), which may trigger Instagram session resets or verification checkpoints.
- Only download and upload media you have permission to share.

## License

MIT — see [LICENSE](LICENSE).
