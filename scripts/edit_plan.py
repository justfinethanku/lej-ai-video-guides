"""File-based edit planning, independent of Resolve and machine configuration.

The caller supplies the studio and media roots. This module reads only guide inputs;
Resolve operations and writing the resulting versioned plan belong to resolve_build.py.
"""
import heapq
import json
import math
import os

FPS = 30
LEAD = 0.5
LOWER_SECONDS = 4.5
EASE = 0.6


def layout_overlays(overlays):
    """Assign callouts to free video tracks using the frames Resolve will place.

    Keep V2/V3 for ordinary cuts and put titles above every callout track. Sort
    only for allocation; retain the manifest's order and metadata in the result.
    """
    scheduled = [dict(o) for o in overlays]
    intervals = []
    for i, o in enumerate(scheduled):
        values = (o["start"], o["length"])
        if any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) for v in values):
            raise ValueError(f'Callout {o["file"]}: start and length must be finite seconds')
        start, frames = round(o["start"] * FPS), round(o["length"] * FPS)
        if o["start"] < 0 or frames < 1:
            raise ValueError(f'Callout {o["file"]}: requires a nonnegative start and at least one frame')
        intervals.append((start, start + frames, i))
    # Release by end frame, then pick lowest free track; one end-frame heap changes reused track order.
    busy, free = [], []
    slots = 0
    for start, end, i in sorted(intervals, key=lambda span: (span[0], span[2])):
        while busy and busy[0][0] <= start:
            _, released = heapq.heappop(busy)
            heapq.heappush(free, released)
        if free:
            slot = heapq.heappop(free)
        else:
            slot = slots
            slots += 1
        heapq.heappush(busy, (end, slot))
        scheduled[i]["track"] = slot + 2
    return scheduled, max(4, slots + 2)


def read(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def tight_zoom(box, scale, py, where):
    """Keep the mark in view if it fits. A wider mark can fill the crop."""
    def pivot(start, size, extent):
        crop = extent / scale
        travel = extent - crop
        preferred = (start + size / 2) / extent
        if size <= crop:
            pad = min(0.02 * extent, (crop - size) / 2)
            low, high = start + size + pad - crop, start - pad
        else:
            low, high = start, start + size - crop
        origin = min(high, max(low, preferred * travel))
        return min(1, max(0, origin / travel))

    if py is None:
        py = pivot(box["y"], box["h"], 1080)
    elif isinstance(py, bool) or not isinstance(py, (int, float)) or not 0 <= py <= 1:
        raise ValueError(f"{where}: py must be a fraction from 0 (top) to 1 (bottom)")
    return scale, pivot(box["x"], box["w"], 1920), 1 - py


def plan_zooms(beat, cap, words, length):
    """A beat's zooms as pivot (frame fractions, y up), scale and start/end seconds into the take.

    Rejects what would render as a different move from the one written: a zoom on a beat with no filmed take, a
    mark the take did not record, a scale that uncovers the frame, an end before its start, or two zooms whose
    ramps run into each other.
    """
    if not beat.get("zoom"):
        return []
    if cap is None:
        raise ValueError(f'Beat {beat["id"]}: a zoom needs a filmed take; media and graphic beats have no recorded marks')
    zooms = []
    for z in beat["zoom"]:
        where = f'Beat {beat["id"]}: zoom on "{z.get("mark")}"'
        box = cap.get("marks", {}).get(z.get("mark"))
        if not box:
            raise ValueError(f"{where}: the take did not record that mark")
        scale = z.get("scale", 1.5)
        if isinstance(scale, bool) or not isinstance(scale, (int, float)) or not math.isfinite(scale) or scale <= 1:
            raise ValueError(f"{where}: scale must be a number above 1 (a smaller picture leaves the frame uncovered)")
        zs = LEAD + word_time(z["at"], words)
        ze = LEAD + word_time(z["until"], words) if z.get("until") else length - 0.3
        if ze <= zs:
            raise ValueError(f'{where}: "until" must come after "at"')
        if zooms and zs - EASE < zooms[-1]["end"]:
            raise ValueError(f"{where}: starts before the previous zoom has pulled back; leave {EASE:g} s between them")
        if z.get("tight"):
            safe = tight_zoom(box, scale, z.get("py"), where)
        elif "py" in z:
            raise ValueError(f"{where}: py requires a tight zoom")
        elif "content" in box:
            safe = safe_zoom(box, scale)
        else:
            safe = (scale, (box["x"] + box["w"] / 2) / 1920, 1 - (box["y"] + box["h"] / 2) / 1080)
        if safe is None:
            print(f"{where}: left out, the page leaves no room to move")
            continue
        zooms.append({"mark": z["mark"], "x": safe[1], "y": safe[2], "scale": safe[0], "start": zs, "end": ze})
    return zooms


def safe_zoom(box, scale, width=1920, height=1080, margin=24):
    """The largest push in, up to `scale`, that cuts off neither the page's text at the sides nor the marked part.

    Returns (scale, pivot x, pivot y counted up), or None when the page leaves no room to move.
    """
    x0, x1 = box.get("content", (0, width))
    x0, x1 = max(0, x0 - margin), min(width, x1 + margin)
    y0, y1 = max(0, box["y"] - margin), min(height, box["y"] + box["h"] + margin)
    scale = min(scale, width / max(1, x1 - x0), height / max(1, y1 - y0))
    if scale < 1.08:
        return None
    scale = math.floor(scale * 1000) / 1000
    seen_w, seen_h = width / scale, height / scale
    left = min(max(box["x"] + box["w"] / 2 - seen_w / 2, x1 - seen_w, 0), x0, width - seen_w)
    top = min(max(box["y"] + box["h"] / 2 - seen_h / 2, y1 - seen_h, 0), y0, height - seen_h)
    return scale, left / (width - seen_w), 1 - top / (height - seen_h)


def zoom_keys(zooms):
    """Keyframes for a clip's zooms, counted in frames from the clip's first frame.

    Returns (size keys, pivot keys). Each zoom holds 1.0 until EASE before its start, reaches its scale at the
    start, holds it until EASE before the end, and is back at 1.0 at the end. The pivot sits on the element for
    the whole move; scaling about a point inside the frame keeps the frame covered.
    """
    ease = int(EASE * FPS)
    size, pivot = [(0, 1.0)], []
    for z in zooms:
        a, b = int(z["start"] * FPS), int(z["end"] * FPS)
        size += [(max(0, a - ease), 1.0), (a, z["scale"]), (max(a, b - ease), z["scale"]), (b, 1.0)]
        pivot += [(max(0, a - ease), (z["x"], z["y"])), (b, (z["x"], z["y"]))]
    return size, pivot


def word_time(at, words):
    """Seconds into a take at which `at` ("word", "word#2" or a number) is said; mirrors atSeconds in timing.mjs."""
    if isinstance(at, (int, float)):
        return float(at)
    w, _, nth = str(at).partition("#")
    want = "".join(ch for ch in w.lower() if ch.isalnum() or ch == "'")
    seen = 0
    for word in words:
        if "".join(ch for ch in word["text"].lower() if ch.isalnum() or ch == "'") == want:
            seen += 1
            if seen == int(nth or 1):
                return word["start"]
    raise ValueError(f'"{at}" is not said in this beat')


def require_fresh(slug, beats, manifest, media):
    """Stop when a beat's film or graphics were made before the files they come from were last written."""
    film, draw = [], []
    for beat in beats:
        i = beat["id"]
        voice = os.path.join(media, slug, "vo", f"{i}.json")
        made_from = [voice]
        refilm = False
        if not beat.get("media") and not beat.get("graphic"):
            take = os.path.join(media, slug, "capture", f"{i}.json")
            refilm = os.path.getmtime(take) < os.path.getmtime(voice)
            made_from.append(take)
        entry = manifest.get(i)
        redraw = refilm or entry is None
        if entry is not None:
            drawn = [o["file"] for o in entry["overlays"]] + ([entry["graphic"]] if entry.get("graphic") else [])
            newest = max(map(os.path.getmtime, made_from))
            redraw = redraw or any(os.path.isfile(f) and os.path.getmtime(f) < newest for f in drawn)
            redraw = redraw or entry.get("voice") != read(voice).get("hash") and "voice" in entry
        if refilm:
            film.append(i)
        if redraw:
            draw.append(i)
    steps = [f"npm run {step} {slug} {' '.join(ids)}" for step, ids in (("film", film), ("graphics", draw)) if ids]
    if steps:
        stale = " ".join(dict.fromkeys(film + draw))
        raise SystemExit(f"Out of date since an earlier step ran again: beat {stale}. Run: {', then '.join(steps)}")


def plan(slug, studio, media):
    """Where every piece goes, in seconds from the start of the video."""
    guide = read(os.path.join(studio, "content", f"{slug}.json"))
    manifest = read(os.path.join(media, slug, "graphics", "manifest.json"))
    require_fresh(slug, guide["beats"], manifest, media)
    chapters = guide["chapters"]
    t = 0.0
    beats, overlays, titles, markers = [], [], [], []
    chapter_no = 0
    for beat in guide["beats"]:
        vo = read(os.path.join(media, slug, "vo", f"{beat['id']}.json"))
        entry = manifest[beat["id"]]
        media_from = 0.0
        cap = None
        if beat.get("media"):
            picture = entry["media"]["file"]
            media_from = float(entry["media"].get("from", 0))
            length = entry["seconds"]
        elif beat.get("graphic"):
            picture = entry["graphic"]
            length = entry["seconds"]
        else:
            cap = read(os.path.join(media, slug, "capture", f"{beat['id']}.json"))
            picture = os.path.join(media, slug, "capture", f"{beat['id']}.mp4")
            # The take runs a touch past the narration's tail; never ask for more frames than the file has.
            length = int(cap["seconds"] * FPS) / FPS
        length = round(length * FPS) / FPS
        zooms = plan_zooms(beat, cap, vo["words"], length)
        beats.append({"id": beat["id"], "picture": picture, "from": media_from, "start": t, "length": length, "zooms": zooms, "vo": os.path.join(media, slug, "vo", f"{beat['id']}.wav"), "vo_start": t + LEAD, "vo_seconds": vo["seconds"]})
        beats[-1]["filmed"] = cap is not None
        beats[-1]["publish"] = {
            "graphic": bool(entry.get("graphic")),
            "overlays": [{"start": o["start"], "end": o["end"]} for o in entry["overlays"]],
        }
        # Snapshot alignment with the cut; working voice files can change before publication.
        beats[-1]["narration"] = {k: vo.get(k) for k in ("seconds", "words")}
        for o in entry["overlays"]:
            overlays.append({"file": o["file"], "start": t + o["start"], "length": o["end"] - o["start"], "label": o["label"]})
        if beat.get("chapter"):
            chapter_no += 1
            titles.append({"title": beat["chapter"], "text": f"Part {chapter_no} of {len(chapters)}", "start": t + 0.3, "length": min(LOWER_SECONDS, length - 0.4)})
            markers.append({"at": t, "name": beat["chapter"], "note": f"Part {chapter_no} of {len(chapters)} · beat {beat['id']}"})
        if beat.get("lower"):
            lo = beat["lower"]
            start = t + LEAD + (word_time(lo["at"], vo["words"]) if lo.get("at") is not None else 0) - 0.2
            titles.append({"title": lo["title"], "text": lo.get("text", ""), "start": start, "length": min(LOWER_SECONDS, t + length - start - 0.2)})
        t += length
    overlays, title_track = layout_overlays(overlays)
    result = {"beats": beats, "overlays": overlays, "title_track": title_track, "titles": titles, "markers": markers, "seconds": t}
    if guide.get("captionStyle") == "sentence":
        result["captionStyle"] = "sentence"
    return guide, result


def publication_plan(p, version, timeline):
    """Snapshot the cut and still-selection metadata together for later publishing."""
    return {
        **({"captionStyle": p["captionStyle"]} if "captionStyle" in p else {}),
        "schema_version": 2, "version": version, "timeline": timeline, "seconds": p["seconds"],
        "beats": [{k: b[k] for k in ("id", "start", "length", "vo_start", "narration", "publish")} for b in p["beats"]],
    }
