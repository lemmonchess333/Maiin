#!/usr/bin/env python3
"""Record a coach's clips with ElevenLabs, one file a sentence.

    npx tsx --tsconfig tsconfig.app.json scripts/voice/list.ts > list.json
    ELEVENLABS_API_KEY=... python3 scripts/voice/record.py list.json out/ VOICE_ID [clip ...]

A clip already in out/ is left alone, so a stopped run carries on where it
was; name clips to record only those. In a cloud session with the key saved
as a network secret, leave ELEVENLABS_API_KEY unset: the proxy adds it.
"""
import hashlib, json, os, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

MODEL = "eleven_v4_turbo"
URL = "https://api.elevenlabs.io/v1/text-to-speech/{}?output_format=mp3_44100_128"
# The Starter plan runs three requests at once.
AT_ONCE = 3


def file_for(clip: str) -> str:
    return hashlib.sha256(clip.encode()).hexdigest()[:16] + ".mp3"


def record(out: str, voice: str, clip: str, said: str, seed: int = 7) -> int:
    path = os.path.join(out, file_for(clip))
    if os.path.exists(path) and os.path.getsize(path) > 2000:
        return 0
    headers = {"content-type": "application/json"}
    if os.environ.get("ELEVENLABS_API_KEY"):
        headers["xi-api-key"] = os.environ["ELEVENLABS_API_KEY"]
    body = json.dumps(
        {"text": said, "model_id": MODEL, "language_code": "en", "seed": seed}
    ).encode()
    for attempt in range(8):
        try:
            reply = urllib.request.urlopen(
                urllib.request.Request(URL.format(voice), body, headers), timeout=60
            )
            data = reply.read()
            with open(path + ".part", "wb") as f:
                f.write(data)
            os.replace(path + ".part", path)
            return int(reply.headers.get("character-cost") or 0)
        except urllib.error.HTTPError as e:
            message = e.read()[:300]
            if e.code not in (409, 429) and e.code < 500:
                raise SystemExit(f"{clip!r}: {e.code} {message}")
        except OSError:
            pass
        time.sleep(1.5 * (attempt + 1))
    raise SystemExit(f"{clip!r}: gave up")


def main() -> None:
    listing, out, voice, *only = sys.argv[1:]
    seed = int(os.environ.get("SEED", "7"))
    os.makedirs(out, exist_ok=True)
    jobs = [x for x in json.load(open(listing)) if not only or x["clip"] in only]
    spent = done = 0
    with ThreadPoolExecutor(AT_ONCE) as pool:
        for cost in pool.map(
            lambda x: record(out, voice, x["clip"], x["said"], seed), jobs
        ):
            spent, done = spent + cost, done + 1
            if done % 100 == 0:
                print(f"{done}/{len(jobs)} clips, {spent} credits", flush=True)
    print(f"{done}/{len(jobs)} clips, {spent} credits")


if __name__ == "__main__":
    main()
