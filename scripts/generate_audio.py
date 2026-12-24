import asyncio
import json
from pathlib import Path
import edge_tts

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = ROOT / 'scripts' / 'phrases_manifest.json'
AUDIO_DIR = ROOT / 'audio'
VOICE = 'de-DE-TanjaNeural'
CONCURRENCY = 8

async def synth_one(sem, item):
    out_path = AUDIO_DIR / f"{item['key']}.mp3"
    if out_path.exists() and out_path.stat().st_size > 1000:
        return ('skipped', item['key'])

    for attempt in range(3):
        try:
            async with sem:
                comm = edge_tts.Communicate(item['text'], voice=VOICE)
                await comm.save(str(out_path))
            if out_path.exists() and out_path.stat().st_size > 1000:
                return ('ok', item['key'])
        except Exception as err:
            if attempt == 2:
                return ('fail', f"{item['key']}: {err}")
            await asyncio.sleep(0.8 * (attempt + 1))
    return ('fail', item['key'])

async def main():
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    items = json.loads(MANIFEST_PATH.read_text(encoding='utf-8'))
    sem = asyncio.Semaphore(CONCURRENCY)
    tasks = [synth_one(sem, item) for item in items]
    results = await asyncio.gather(*tasks)

    ok = sum(1 for r in results if r[0] == 'ok')
    skipped = sum(1 for r in results if r[0] == 'skipped')
    fails = [r[1] for r in results if r[0] == 'fail']

    mp3s = list(AUDIO_DIR.glob('*.mp3'))
    total_bytes = sum(p.stat().st_size for p in mp3s)
    small = [p.name for p in mp3s if p.stat().st_size <= 1000]

    print(f"Generated: {ok}, Skipped existing: {skipped}, Failed: {len(fails)}")
    print(f"Total MP3 files: {len(mp3s)}, Total size: {total_bytes / (1024 * 1024):.2f} MB")
    if fails:
        print("Failures:", fails[:10])
        raise SystemExit(1)
    if small:
        print("Too small MP3s:", small[:10])
        raise SystemExit(1)

if __name__ == '__main__':
    asyncio.run(main())
