import os
import sys
from pathlib import Path
from instagrapi import Client


def main():
    if len(sys.argv) < 4:
        raise SystemExit("Usage: upload_story.py <account_id> <video_path> <thumb_path>")

    account_id, video_path, thumb_path = sys.argv[1], sys.argv[2], sys.argv[3]
    session_file = Path(__file__).parent / f"session-{account_id}.json"
    sessionid = os.environ.get("IG_SESSIONID", "").strip()

    cl = Client()
    if session_file.exists():
        cl.load_settings(session_file)

    if sessionid:
        cl.login_by_sessionid(sessionid)
        cl.dump_settings(session_file)
    elif not session_file.exists():
        raise SystemExit("Log into this account inside the app first so sessionid is available.")

    cl.video_upload_to_story(Path(video_path), thumbnail=Path(thumb_path))
    print("OK")


if __name__ == "__main__":
    main()
