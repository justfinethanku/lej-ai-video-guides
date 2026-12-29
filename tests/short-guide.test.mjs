import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";
import { chromium } from "playwright-core";
import { renderToStaticMarkup } from "react-dom/server";
import { pointerOverlay } from "../scripts/cursor.mjs";
import { graphicSeconds, LEAD, TAIL } from "../scripts/timing.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const demo = JSON.parse(await readFile(join(root, "content/queue.json"), "utf8"));

test("graphic hold extends the picture after narration without changing other beats", () => {
  assert.equal(graphicSeconds(demo.beats[0], 5), LEAD + 5 + TAIL + 0.5);
  assert.equal(graphicSeconds(demo.beats[1], 5), LEAD + 5 + TAIL);
  assert.throws(() => graphicSeconds({ graphic: { hold: -1 } }, 5), /hold/);
});

for (const { graphic } of demo.beats.filter(b => b.graphic)) {
  test(`${graphic.kind} renders the demo copy in project colors`, async () => {
    const source = await readFile(join(root, "src", graphic.kind + ".tsx"), "utf8");
    const { code } = transformSync(source, { loader: "tsx", jsx: "automatic", format: "cjs" });
    const module = { exports: {} };
    const T = { white: "#fafafa", green: "#982056", text: "#242234", muted: "#545368", line: "#ccddee" };
    const mocks = {
      "./theme": { T, fontFamily: "sans-serif" },
      remotion: { AbsoluteFill: "div", useCurrentFrame: () => 10, useVideoConfig: () => ({ fps: 30, durationInFrames: 90 }),
        interpolate: () => 1, spring: ({ frame }) => frame < 0 ? 0 : 1 },
    };
    new Function("module", "require", code)(module, id => mocks[id] ?? createRequire(import.meta.url)(id));
    const html = renderToStaticMarkup(module.exports[graphic.kind]({ ...graphic.props, cues: [0, 20] }));
    assert.ok(html.includes(T.white) && html.includes(T.green) && html.includes(T.text));
    assert.match(html, /opacity:0/);
    if (graphic.kind === "Ask") {
      assert.ok(html.includes(graphic.props.question));
      assert.ok(html.includes(graphic.props.answer[0].text));
    } else {
      assert.ok(html.includes(graphic.props.head));
      assert.ok(html.includes(graphic.props.rows[0][0].text));
    }
  });
}

test("post cursor samples a glide at 30 fps between sparse page paints", () => {
  const overlay = pointerOverlay({ from: { x: 40, y: 40 }, moves: [{ a: 0, b: 1, x: 40, y: 40, toX: 140, toY: 80 }] }, 1);
  const result = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=white:s=180x100:r=30",
    "-f", "lavfi", "-i", "color=black:s=8x8:r=30", "-filter_complex", overlay,
    "-frames:v", "31", "-pix_fmt", "gray", "-f", "rawvideo", "-"]);
  assert.equal(result.status, 0, result.stderr.toString());
  const points = Array.from({ length: 31 }, (_, i) => {
    const pixel = result.stdout.subarray(i * 18000, (i + 1) * 18000).findIndex(v => v < 50);
    return [pixel % 180, Math.floor(pixel / 180)];
  });
  assert.deepEqual(points[0], [8, 8]);
  assert.deepEqual(points[15], [58, 28]);
  assert.deepEqual(points.at(-1), [108, 48]);
  assert.ok(new Set(points.map(p => p[0])).size > 15);
});

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "short guide-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp(join(root, "scripts"), join(dir, "scripts"), { recursive: true });
  await symlink(join(root, "node_modules"), join(dir, "node_modules"), "junction");
  await writeFile(join(dir, "guides.config.json"), JSON.stringify({
    media: dir, site: "http://localhost:4400", serveDir: "app", localOnly: true, stayOff: ["blocked.test"],
  }));
  return dir;
}

test("stayOff matches whole hosts and subdomains on either protocol", async t => {
  const dir = await fixture(t);
  const { blockedSites } = await import(pathToFileURL(join(dir, "scripts/browser.mjs")));
  const { matches } = blockedSites(["Blocked.test"]);
  assert.ok(matches(new URL("http://blocked.test:8080/path")));
  assert.ok(matches(new URL("https://cdn.blocked.test./")));
  assert.ok(!matches(new URL("https://unblocked.test/")));
  assert.ok(!matches(new URL("https://blocked.test.example/")));
  assert.throws(() => blockedSites(["https://blocked.test"]), /hostnames/);
});

test("slide scrolls one panel, select changes the option and drag reaches a second row", async t => {
  if (!existsSync(process.env.PATCHREEL_BROWSER ?? chromium.executablePath())) return t.skip("Install Chromium for the filming fixture");
  const dir = await fixture(t);
  for (const d of ["app", "content", "demo/vo", "bin"]) await mkdir(join(dir, d), { recursive: true });
  await writeFile(join(dir, "app/index.html"), `<!doctype html>
    <div id="panel" style="height:100px;overflow:auto"><div style="height:300px"></div>
      <div id="row">Row</div><div style="height:200px"></div></div>
    <select id="pick"><option>One</option><option>Two</option></select>
    <div id="start" draggable="true">Start</div><div style="height:80px"></div>
    <div id="end" ondragover="event.preventDefault()" ondrop="finish()">Drop</div>
    <script>
      function finish() {
        if (panel.scrollTop === 288 && scrollY === 0 && pick.value === 'Two' && !document.getElementById('__gcur'))
          document.body.insertAdjacentHTML('beforeend', '<div id="done">Done</div>');
      }
    </script>`);
  const steps = [{ slide: "#row", ms: 50, at: 0 }, { select: "#pick", option: "Two", ms: 50 },
    { drag: "#start", to: "#end", ms: 150 }, { waitFor: "#done", timeout: 2000 }];
  await writeFile(join(dir, "content/demo.json"), JSON.stringify({ cursor: "post", beats: [{ id: "one", shot: { url: "/", settle: 0, steps } }] }));
  await writeFile(join(dir, "demo/vo/one.json"), JSON.stringify({ seconds: 1, words: [] }));
  // The real browser must finish all three interactions. Skip the expensive video encode.
  await writeFile(join(dir, "bin/ffmpeg"), '#!/bin/sh\ntest -s cursor.png && test -s ring-1.png\n', { mode: 0o755 });
  const run = spawnSync(process.execPath, ["scripts/capture.mjs", "demo"], {
    cwd: dir, encoding: "utf8", timeout: 30000,
    env: { ...process.env, GUIDES_MEDIA: dir, GUIDES_SITE: "http://localhost:4400", PATH: join(dir, "bin") + ":" + process.env.PATH },
  });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const take = JSON.parse(await readFile(join(dir, "demo/capture/one.json"), "utf8"));
  assert.deepEqual(Object.keys(take.marks), ["#pick", "#start"]);
});

test("stayOff wins even when the same URL could be fulfilled from the demo folder", async t => {
  if (!existsSync(process.env.PATCHREEL_BROWSER ?? chromium.executablePath())) return t.skip("Install Chromium for the filming fixture");
  const dir = await fixture(t);
  await mkdir(join(dir, "app"));
  await writeFile(join(dir, "app/index.html"), "<p>Should never load</p>");
  await writeFile(join(dir, "guides.config.json"), JSON.stringify({
    media: dir, site: "http://localhost:4400", serveDir: "app", localOnly: true, stayOff: ["localhost"],
  }));
  const { openSite, SITE } = await import(pathToFileURL(join(dir, "scripts/browser.mjs")));
  const { browser, page } = await openSite();
  try {
    await assert.rejects(page.goto(SITE + "/"), /ERR_ABORTED/);
  } finally {
    await browser.close();
  }
});
