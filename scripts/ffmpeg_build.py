#!/usr/bin/env python3
"""The default edit: the plan cut into a finished 1080p video with FFmpeg.

    python3 scripts/ffmpeg_build.py <slug> [version]

Text is drawn by Remotion into transparent pictures, so FFmpeg needs no text filters.
"""
import json
import os
import re
from datetime import datetime
import shutil
import subprocess
import sys

import zoom_check
from edit_plan import EASE, FPS, plan, publication_plan
from render_artifacts import RenderArtifacts

STUDIO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FADE = 10 / FPS
CAPTION_STRIP = 960
NEEDED = {"filters": ("overlay", "perspective", "amix", "adelay", "tpad", "alimiter"), "encoders": ("libx264", "aac")}


def preflight(run=subprocess.run):
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            raise SystemExit(f"{tool} is not installed. macOS: brew install ffmpeg. Ubuntu: sudo apt-get install ffmpeg.")
    for kind, names in NEEDED.items():
        listed = run(["ffmpeg", "-hide_banner", f"-{kind}"], capture_output=True, text=True).stdout
        have = {line.split()[1] for line in listed.splitlines() if len(line.split()) > 1}
        missing = [n for n in names if n not in have]
        if missing:
            raise SystemExit(f"This ffmpeg has no {', '.join(missing)} ({kind}). Install a full build: macOS: brew install ffmpeg-full and put it first on PATH.")


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", *args], check=True)


def next_version(media, slug):
    renders = os.path.join(media, slug, "renders")
    names = os.listdir(renders) if os.path.isdir(renders) else []
    taken = re.compile(rf"\.?{re.escape(slug)}-guide-v(\d+)\.")
    return 1 + max((int(m[1]) for m in map(taken.match, names) if m), default=0)


def zoom_filter(zooms):
    """The Resolve build's push in, hold and pull back, as a per-frame source rectangle for `perspective`."""
    if not zooms:
        return []
    ease = int(EASE * FPS)
    scale, xs, ys = [], [], []
    for z in zooms:
        a, b = int(z["start"] * FPS), int(z["end"] * FPS)
        out_from = max(a, b - ease)
        n = "(on-1)"
        up = f"clip(({n}-{a - ease})/{ease},0,1)"
        down = f"clip(({n}-{out_from})/{max(1, b - out_from)},0,1)"
        smooth = lambda t: f"({t}*{t}*(3-2*{t}))"  # noqa: E731
        scale.append(f"{z['scale'] - 1}*({smooth(up)}-{smooth(down)})")
        inside = f"between({n},{a - ease},{b})"
        xs.append(f"{z['x']}*{inside}")
        ys.append(f"{1 - z['y']}*{inside}")
    s = f"(1+{'+'.join(scale)})"
    left = f"(W*({'+'.join(xs)})*(1-1/{s}))"
    top = f"(H*({'+'.join(ys)})*(1-1/{s}))"
    right, bottom = f"{left}+W/{s}", f"{top}+H/{s}"
    corners = [left, top, right, top, left, bottom, right, bottom]
    keys = ["x0", "y0", "x1", "y1", "x2", "y2", "x3", "y3"]
    options = ":".join(f"{k}='{v}'" for k, v in zip(keys, corners))
    return [f"perspective={options}:sense=source:eval=frame:interpolation=cubic"]


def framing(frame):
    colour = frame.get("background", "#ffffff").lstrip("#")
    return [f"scale={frame['w']}:{frame['h']}:flags=lanczos", f"drawbox=x=0:y=0:w=iw:h=ih:color=0x{frame.get('line', '#e4e4e7').lstrip('#')}:t=2",
            f"pad=1920:1080:{frame['x']}:{frame['y']}:color=0x{colour}", "setsar=1", "format=yuv420p"]


def segment(beat, overlays, titles, out, frame=None):
    """One beat as its own exact-length clip: picture, zooms, its callouts, lower thirds and narration.

    Late-starting overlays stall a long single-pass graph, so everything timed inside a beat is drawn here.
    """
    frames = int(round(beat["length"] * FPS))
    inputs = ["-ss", f"{beat['from']:.4f}", "-i", beat["picture"], "-i", beat["vo"]]
    chain = [f"fps={FPS}", "tpad=stop_mode=clone:stop=-1", f"trim=end_frame={frames}", "setpts=PTS-STARTPTS",
             *zoom_filter(beat["zooms"]), "scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos:out_range=tv",
             "pad=1920:1080:(ow-iw)/2:(oh-ih)/2", "setsar=1", "format=yuv420p"]
    graph = [f"[0:v]{','.join(chain)}[v0]"]
    last = "v0"
    for i, o in enumerate(overlays):
        offset = round(o["start"] * FPS) - round(beat["start"] * FPS)
        inputs += ["-i", o["file"]]
        graph.append(f"[{i + 2}:v]fps={FPS},trim=end_frame={int(round(o['length'] * FPS))},setpts=PTS-STARTPTS+{offset}[c{i}]")
        graph.append(f"[{last}][c{i}]overlay=eof_action=pass[v{i + 1}]")
        last = f"v{i + 1}"
    if frame and beat.get("filmed"):
        graph.append(f"[{last}]{','.join(framing(frame))}[framed]")
        last = "framed"
    for j, t in enumerate(titles):
        index = 2 + len(overlays) + j
        offset, length = t["start"] - beat["start"], max(2 * FADE, t["length"])
        inputs += ["-loop", "1", "-framerate", str(FPS), "-t", f"{length:.4f}", "-i", t["file"]]
        graph.append(f"[{index}:v]format=rgba,fade=t=in:st=0:d={FADE:.4f}:alpha=1,fade=t=out:st={length - FADE:.4f}:d={FADE:.4f}:alpha=1,setpts=PTS+{offset:.4f}/TB[t{j}]")
        graph.append(f"[{last}][t{j}]overlay=x='-19*clip(1-(t-{offset:.4f})/{FADE:.4f},0,1)':eof_action=pass[w{j}]")
        last = f"w{j}"
    delay = int(round((beat["vo_start"] - beat["start"]) * 1000))
    graph.append(f"[1:a]aresample=48000,adelay={delay}:all=1,apad,atrim=end_sample={frames * 48000 // FPS},aformat=channel_layouts=stereo[a]")
    ffmpeg(*inputs, "-filter_complex", ";".join(graph), "-map", f"[{last}]", "-map", "[a]", "-frames:v", str(frames),
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-c:a", "pcm_s16le", out)


def top_caption_spans(p, guide, media, slug):
    """When captions belong at the top: the beat points at something in the bottom strip, or its script says so."""
    wanted = {b["id"]: b.get("captions") for b in guide["beats"]}
    spans = []
    for beat in p["beats"]:
        take = os.path.join(media, slug, "capture", f"{beat['id']}.json")
        low = False
        if not wanted.get(beat["id"]) and os.path.isfile(take):
            with open(take, encoding="utf-8") as f:
                low = any(m["y"] + m["h"] > CAPTION_STRIP for m in json.load(f).get("marks", {}).values())
        if wanted.get(beat["id"]) == "top" or low:
            spans.append([beat["start"], beat["start"] + beat["length"]])
    return spans


def concat_list(path, entries):
    quoted = lambda p: "'" + p.replace("'", "'\\''") + "'"  # noqa: E731
    with open(path, "w", encoding="utf-8") as f:
        for file, duration in entries:
            f.write(f"file {quoted(file)}\n" + (f"duration {duration:.4f}\n" if duration is not None else ""))


def caption_track(cues, blank, seconds):
    """Caption pictures and the blank between them, as (file, duration) covering the whole video."""
    entries, at = [], 0.0
    for c in cues:
        start = max(at, round(c["start"] * FPS) / FPS)
        end = max(start, round(c["end"] * FPS) / FPS)
        if start > at:
            entries.append((blank, start - at))
        if end > start:
            entries.append((c["file"], end - start))
        at = end
    entries.append((blank, max(1 / FPS, seconds - at)))
    return entries + [(blank, None)]


def assemble(work, segments, text, seconds, music, music_db, out):
    concat_list(os.path.join(work, "beats.txt"), [(s, None) for s in segments])
    inputs = ["-f", "concat", "-safe", "0", "-i", os.path.join(work, "beats.txt")]
    graph, last, n = [], "0:v", 1
    if text["captions"]:
        concat_list(os.path.join(work, "captions.txt"), caption_track(text["captions"], text["blank"], seconds))
        inputs += ["-f", "concat", "-safe", "0", "-i", os.path.join(work, "captions.txt")]
        graph.append(f"[{n}:v]fps={FPS},format=rgba[cap]")
        graph.append(f"[{last}][cap]overlay=eof_action=pass[o{n}]")
        last, n = f"o{n}", n + 1
    graph.append(f"[{last}]format=yuv420p[v]")
    audio = "0:a"
    if music:
        inputs += ["-stream_loop", "-1", "-i", music]
        graph.append(f"[{n}:a]aresample=48000,aformat=channel_layouts=stereo,volume={music_db}dB,atrim=end={seconds:.4f},afade=t=in:d=1,afade=t=out:st={max(0, seconds - 3):.4f}:d=3[bed]")
        graph.append("[0:a][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=false[a]")
        audio = "[a]"
    ffmpeg(*inputs, "-filter_complex", ";".join(graph), "-map", "[v]", "-map", audio, "-frames:v", str(int(round(seconds * FPS))),
           "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-r", str(FPS), "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
           "-movflags", "+faststart", out)


def media_root(config, studio=STUDIO, env=os.environ):
    value = env.get("GUIDES_MEDIA")
    dotenv = os.path.join(studio, ".env")
    if not value and os.path.isfile(dotenv):
        with open(dotenv, encoding="utf-8") as f:
            found = re.search(r"^\s*GUIDES_MEDIA\s*=[ \t]*(.*?)\s*$", f.read(), re.M)
        value = found and re.sub(r"""^["']|["']$""", "", found[1])
    return os.path.expanduser(value or config["media"])


def build(slug, version, config, media, studio=STUDIO):
    preflight()
    guide, p = plan(slug, studio, media)
    edit = config.get("edit") or {}
    burn = edit.get("captions", True)
    bed = config.get("music") or {}
    music = os.path.join(media, bed["file"]) if bed.get("file") else None
    if music and not os.path.isfile(music):
        raise SystemExit(f"music.file {music} not found. Put your own track there, or set \"music\": null.")
    artifacts = RenderArtifacts(media, slug, version)
    work = str(artifacts.pending / "work")
    os.mkdir(work)
    spec = os.path.join(work, "spec.json")
    with open(spec, "w", encoding="utf-8") as f:
        top = [] if edit.get("frame") else top_caption_spans(p, guide, media, slug)
        json.dump({"titles": p["titles"], "plan": publication_plan(p, version, "ffmpeg"), "burn": burn, "top": top}, f)
    print("Drawing titles and captions", flush=True)
    subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "titles.mjs"), spec, work], check=True)
    with open(os.path.join(work, "titles.json"), encoding="utf-8") as f:
        text = json.load(f)
    segments = []
    for i, beat in enumerate(p["beats"]):
        print(f"Cutting beat {beat['id']} ({i + 1}/{len(p['beats'])})", flush=True)
        end = beat["start"] + beat["length"]
        inside = lambda items: [x for x in items if beat["start"] - 1e-6 <= x["start"] < end]  # noqa: E731
        segments.append(os.path.join(work, f"beat-{i:03d}.mkv"))
        segment(beat, inside(p["overlays"]), inside(text["titles"]), segments[-1], edit.get("frame"))
    print("Joining the cut", flush=True)
    assemble(work, segments, text, p["seconds"], music, float(bed.get("db", -24)), str(artifacts.staged_video))
    artifacts.seal()
    zooms = "none"
    if any(b["zooms"] for b in p["beats"]):
        zooms = zoom_check.require(artifacts.staged_video, p, edit.get("frame"))
    vtt = artifacts.video.with_suffix(".vtt")
    shutil.copyfile(os.path.join(work, "captions.vtt"), vtt)
    artifacts.commit(publication_plan(p, version, f"{guide['title']} guide v{version}"))
    log = [f"## v{version} · {datetime.now().strftime('%Y-%m-%d %H:%M')} · FFmpeg edit", "",
           f"- Length: {int(p['seconds'] // 60)} min {int(p['seconds'] % 60)} s · {len(p['beats'])} beats · {len(p['overlays'])} callouts · {len(p['titles'])} titles",
           f"- Captions: {'burned in and ' if burn else ''}{vtt.name}",
           f"- Music: {os.path.basename(music) if music else 'none'}",
           f"- Zooms: {zooms}"]
    with open(os.path.join(media, slug, "EDIT-LOG.md"), "a", encoding="utf-8") as f:
        f.write("\n".join(log) + "\n\n")
    return artifacts.video


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    slug = sys.argv[1]
    with open(os.path.join(STUDIO, "guides.config.json"), encoding="utf-8") as f:
        config = json.load(f)
    media = media_root(config)
    version = int(sys.argv[2]) if len(sys.argv) > 2 else next_version(media, slug)
    video = build(slug, version, config, media)
    print(f"Video: {video}")
    print(f"Captions: {video.with_suffix('.vtt')}")


if __name__ == "__main__":
    main()
