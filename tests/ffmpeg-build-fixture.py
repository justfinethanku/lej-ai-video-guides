"""Cut small synthetic beats with real FFmpeg and read the finished file back."""
import json
import os
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import ffmpeg_build as fb
import zoom_check
from edit_plan import plan


def make(*args):
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", *args], check=True)


def pixel(video, at, x, y):
    raw = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-ss", str(at), "-i", video, "-frames:v", "1", "-vf", f"crop=2:2:{x}:{y},format=rgb24", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    return tuple(raw[:3])


def probe(video, entry, stream="v:0"):
    return subprocess.run(["ffprobe", "-v", "error", "-select_streams", stream, "-show_entries", entry, "-of", "csv=p=0", video], capture_output=True, text=True, check=True).stdout.strip()


class Build(unittest.TestCase):
    def test_a_cut_has_the_zoom_callout_title_caption_voice_and_music(self):
        with tempfile.TemporaryDirectory(prefix="guides cut ") as d:
            at = lambda name: os.path.join(d, name)  # noqa: E731
            make("-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=30:duration=3", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "12", at("take.mp4"))
            make("-f", "lavfi", "-i", "sine=frequency=440:duration=1.5", "-ar", "48000", at("vo.wav"))
            make("-f", "lavfi", "-i", "sine=frequency=200:duration=1", "-ar", "48000", at("bed.wav"))
            for name, color, box in (("callout", "red", "200:200:100:100"), ("title", "green", "300:100:100:800"), ("caption", "white", "600:60:660:1000"), ("blank", "black", None)):
                draw = f",drawbox=x={box.split(':')[2]}:y={box.split(':')[3]}:w={box.split(':')[0]}:h={box.split(':')[1]}:color={color}:t=fill:replace=1" if box else ""
                make("-f", "lavfi", "-i", "color=c=black@0.0:s=1920x1080,format=rgba" + draw, "-frames:v", "1", at(f"{name}.png"))
            make("-loop", "1", "-framerate", "30", "-t", "1", "-i", at("callout.png"), "-c:v", "qtrle", at("callout.mov"))
            zooms = [{"mark": "m", "x": 0.3, "y": 0.6, "scale": 1.8, "start": 1.0, "end": 2.4}]
            beat = {"id": "a", "picture": at("take.mp4"), "from": 0.0, "start": 0.0, "length": 3.0, "zooms": zooms, "vo": at("vo.wav"), "vo_start": 0.5}
            fb.segment(beat, [{"file": at("callout.mov"), "start": 0.0, "length": 0.5}], [{"file": at("title.png"), "start": 0.0, "length": 0.9}], at("seg.mkv"))
            text = {"captions": [{"file": at("caption.png"), "start": 2.6, "end": 2.9}], "blank": at("blank.png")}
            fb.assemble(d, [at("seg.mkv")], text, 3.0, at("bed.wav"), -12.0, at("out.mp4"))

            self.assertEqual(probe(at("out.mp4"), "stream=width,height,nb_frames"), "1920,1080,90")
            self.assertIn("aac", probe(at("out.mp4"), "stream=codec_name", "a:0"))
            self.assertAlmostEqual(float(probe(at("out.mp4"), "format=duration")), 3.0, delta=0.1)
            self.assertGreater(pixel(at("out.mp4"), 0.25, 200, 200)[0], 200)
            self.assertGreater(pixel(at("out.mp4"), 0.45, 250, 850)[1], 80)
            self.assertGreater(min(pixel(at("out.mp4"), 2.75, 960, 1030)), 200)
            self.assertLess(pixel(at("out.mp4"), 2.45, 960, 1030)[0], 100)
            self.assertEqual([r for r in zoom_check.verify(at("out.mp4"), {"beats": [beat]}) if not r["ok"]], [])
            flat = dict(beat, zooms=[])
            fb.segment(flat, [], [], at("flat.mkv"))
            self.assertTrue([r for r in zoom_check.verify(at("flat.mkv"), {"beats": [beat]}) if not r["ok"]])

    def test_a_callout_starts_on_the_frame_resolve_uses(self):
        with tempfile.TemporaryDirectory() as d:
            at = lambda name: os.path.join(d, name)  # noqa: E731
            make("-f", "lavfi", "-i", "color=c=black:s=1920x1080:rate=30:duration=2", "-pix_fmt", "yuv420p", "-c:v", "libx264", at("take.mp4"))
            make("-f", "lavfi", "-i", "color=c=red:s=1920x1080:rate=30:duration=0.5", "-c:v", "qtrle", at("callout.mov"))
            make("-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-ar", "48000", at("vo.wav"))
            beat = {"id": "a", "picture": at("take.mp4"), "from": 0.0, "start": 0.0, "length": 2.0, "zooms": [], "vo": at("vo.wav"), "vo_start": 0.5}
            fb.segment(beat, [{"file": at("callout.mov"), "start": 1.36, "length": 0.5}], [], at("seg.mkv"))
            red = [pixel(at("seg.mkv"), (frame - 0.5) / 30, 200, 200)[0] > 200 for frame in (40, 41, 55, 56)]
            self.assertEqual(red, [False, True, True, False])

    def test_a_short_zoom_pulls_back_by_its_end_and_media_keeps_its_shape(self):
        with tempfile.TemporaryDirectory() as d:
            at = lambda name: os.path.join(d, name)  # noqa: E731
            make("-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=30:duration=3", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "12", at("take.mp4"))
            make("-f", "lavfi", "-i", "color=c=red:s=640x480:rate=30:duration=1", "-pix_fmt", "yuv420p", "-c:v", "libx264", at("square.mp4"))
            make("-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-ar", "48000", at("vo.wav"))
            zooms = [{"mark": "m", "x": 0.3, "y": 0.6, "scale": 1.6, "start": 1.0, "end": 1.2}]
            beat = {"id": "a", "picture": at("take.mp4"), "from": 0.0, "start": 0.0, "length": 3.0, "zooms": zooms, "vo": at("vo.wav"), "vo_start": 0.5}
            fb.segment(beat, [], [], at("seg.mkv"))
            zoom_check.require(at("seg.mkv"), {"beats": [beat]})
            square = dict(beat, picture=at("square.mp4"), length=1.0, zooms=[])
            fb.segment(square, [], [], at("square.mkv"))
            self.assertLess(pixel(at("square.mkv"), 0.5, 100, 540)[0], 40)
            self.assertGreater(pixel(at("square.mkv"), 0.5, 960, 540)[0], 200)

    def test_the_edit_refuses_films_and_graphics_older_than_what_they_came_from(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)

            def put(name, value, when):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(json.dumps(value))
                os.utime(path, (when, when))
                return str(path)

            put("content/g.json", {"chapters": [], "beats": [{"id": "s", "shot": {}}, {"id": "m", "media": {"file": "x.mp4"}}, {"id": "q", "shot": {}}]}, 1)
            for i in ("s", "m", "q"):
                put(f"g/vo/{i}.json", {"seconds": 2, "words": [], "hash": "one"}, 100)
            put("g/capture/s.json", {"seconds": 3.3, "marks": {}}, 200)
            put("g/capture/q.json", {"seconds": 3.3, "marks": {}}, 200)
            ring = put("g/graphics/ring.mov", "", 300)
            manifest = {
                "s": {"seconds": 3.3, "overlays": [{"file": ring, "start": 0, "end": 1, "label": "x"}]},
                "m": {"seconds": 3.3, "voice": "one", "media": {"file": "x.mp4"}, "overlays": []},
                "q": {"seconds": 3.3, "overlays": []},
            }
            put("g/graphics/manifest.json", manifest, 300)
            plan("g", d, d)

            def refused():
                with self.assertRaises(SystemExit) as stop:
                    plan("g", d, d)
                return str(stop.exception).split("Run: ")[1]

            os.utime(root / "g/capture/s.json", (400, 400))
            self.assertEqual(refused(), "npm run graphics g s")
            os.utime(root / "g/vo/s.json", (500, 500))
            self.assertEqual(refused(), "npm run film g s, then npm run graphics g s")
            os.utime(root / "g/capture/s.json", (600, 600))
            os.utime(ring, (700, 700))
            plan("g", d, d)
            put("g/vo/m.json", {"seconds": 4, "words": [], "hash": "two"}, 800)
            self.assertEqual(refused(), "npm run graphics g m")

    def test_versions_captions_and_a_slim_ffmpeg(self):
        with tempfile.TemporaryDirectory() as d:
            renders = Path(d) / "g" / "renders"
            self.assertEqual(fb.next_version(d, "g"), 1)
            renders.mkdir(parents=True)
            (renders / "g-guide-v1.mp4").touch()
            (renders / ".g-guide-v2.pending").mkdir()
            self.assertEqual(fb.next_version(d, "g"), 3)
            (renders / "g-guide-v1.mp4").unlink()
            (renders / "g-guide-v7.plan.json").touch()
            (renders / "other-guide-v9.mp4").touch()
            self.assertEqual(fb.next_version(d, "g"), 8)
            capture = Path(d) / "g" / "capture"
            capture.mkdir()
            (capture / "low.json").write_text(json.dumps({"marks": {"toast": {"x": 0, "y": 1000, "w": 10, "h": 40}}}))
            plan = {"beats": [{"id": "low", "start": 0, "length": 2}, {"id": "high", "start": 2, "length": 2}, {"id": "asked", "start": 4, "length": 2}]}
            guide = {"beats": [{"id": "low"}, {"id": "high"}, {"id": "asked", "captions": "top"}]}
            self.assertEqual(fb.top_caption_spans(plan, guide, d, "g"), [[0, 2], [4, 6]])
        entries = fb.caption_track([{"file": "a", "start": 1.0, "end": 2.0}], "blank", 3.0)
        self.assertEqual([(f, d if d is None else round(d, 2)) for f, d in entries], [("blank", 1.0), ("a", 1.0), ("blank", 1.0), ("blank", None)])
        slim = lambda *a, **k: types.SimpleNamespace(stdout=" T.C overlay V->V\n")  # noqa: E731
        with self.assertRaisesRegex(SystemExit, "perspective"):
            fb.preflight(run=slim)


if __name__ == "__main__":
    unittest.main()
