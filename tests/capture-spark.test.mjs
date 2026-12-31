import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import {
  buildScrollPayload,
  buildSparkLaunchOptions,
  ClickOutOfFrameError,
  parseArgs,
  resolveChromePath,
  validateClickTarget,
} from "../scripts/capture-spark.mjs";
import { checkJpeg } from "../scripts/pictures.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SCRIPT = join(ROOT, "scripts", "capture-spark.mjs");

const TEST_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Spark Capture Sharpness &amp; Bounds Harness</title>
<style>
  html { scroll-behavior: smooth; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #ffffff;
    color: #111827;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    min-height: 2200px;
  }
  header {
    padding: 20px 32px;
    border-bottom: 1px solid #111827;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .grid {
    margin: 24px 32px;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 12px;
  }
  .card {
    border: 1px solid #111827;
    padding: 12px;
    font-size: 13px;
    line-height: 1.4;
  }
  .hairlines {
    margin: 20px 32px;
    height: 120px;
    border: 1px solid #000;
    background-image:
      repeating-linear-gradient(90deg, #000 0, #000 1px, #fff 1px, #fff 3px),
      repeating-linear-gradient(0deg, rgba(0,0,0,0.45) 0, rgba(0,0,0,0.45) 1px, transparent 1px, transparent 4px);
  }
  .below-fold {
    position: absolute;
    top: 1120px;
    left: 64px;
    width: 720px;
    border: 2px solid #111827;
    padding: 24px;
    background: #f9fafb;
  }
  .offscreen-right {
    position: absolute;
    top: 180px;
    left: 1520px;
    padding: 12px 18px;
    border: 2px solid #b91c1c;
    background: #fee2e2;
  }
  button {
    font: 600 14px ui-monospace, monospace;
    padding: 10px 16px;
    border: 2px solid #111827;
    background: #111827;
    color: #ffffff;
    cursor: pointer;
  }
  #status {
    margin-top: 12px;
    font-size: 14px;
    font-weight: 700;
    color: #065f46;
  }
</style>
</head>
<body>
  <header>
    <strong>Spark Double-Scale Capture Verification</strong>
    <span>1280x720 CSS / 2560x1440 @ 2x</span>
  </header>
  <div class="grid">
    <div class="card"><strong>Check 01</strong><br>--force-device-scale-factor=2<br>viewport: null</div>
    <div class="card"><strong>Check 02</strong><br>CDP Page.screencastFrame<br>JPEG 2560x1440</div>
    <div class="card"><strong>Check 03</strong><br>scrollTo behavior: instant<br>Overrides CSS smooth</div>
    <div class="card"><strong>Check 04</strong><br>Click bounds guard<br>Rejects off-frame clicks</div>
  </div>
  <div class="hairlines"></div>
  <section class="below-fold">
    <h2>Action Panel Below Fold</h2>
    <p>Fine 13px monospace typography and crisp 1px borders verify 2x sharpness after instant scrolling.</p>
    <button id="confirm-btn" type="button">Confirm Action</button>
    <div id="status">Waiting for click</div>
  </section>
  <button id="offscreen-right" class="offscreen-right" type="button">Offscreen Right</button>
  <script>
    const btn = document.getElementById("confirm-btn");
    const status = document.getElementById("status");
    btn.addEventListener("click", () => {
      status.textContent = "Clicked: confirmed";
      document.title = "Clicked: confirmed";
    });
  </script>
</body>
</html>`;

async function startTestServer(t) {
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(TEST_PAGE_HTML);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  return `http://127.0.0.1:${port}/`;
}

function runCli(args, { timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`capture-spark timed out after ${timeout} ms`));
    }, timeout);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

function laplacianVariance(imagePath, width, height) {
  const gray = execFileSync("ffmpeg", [
    "-loglevel", "error",
    "-i", imagePath,
    "-vf", `scale=${width}:${height}:flags=lanczos`,
    "-f", "rawvideo",
    "-pix_fmt", "gray",
    "-",
  ], { maxBuffer: width * height * 2 });
  assert.equal(gray.length, width * height);
  let sum = 0;
  let sumSq = 0;
  const count = (width - 2) * (height - 2);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x;
      const lap = -4 * gray[i] + gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width];
      sum += lap;
      sumSq += lap * lap;
    }
  }
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

test("buildSparkLaunchOptions enforces double scale, viewport null, and 2x screencast bounds", () => {
  const opts = buildSparkLaunchOptions({ width: 1280, height: 720, scale: 2, executablePath: "/fake/chrome" });
  assert.equal(opts.launchOptions.executablePath, "/fake/chrome");
  assert.equal(opts.launchOptions.headless, true);
  assert.ok(opts.launchOptions.args.includes("--force-device-scale-factor=2"));
  assert.ok(opts.launchOptions.args.includes("--window-size=1280,720"));
  assert.equal(opts.contextOptions.viewport, null);
  assert.equal(opts.screencastOptions.format, "jpeg");
  assert.equal(opts.screencastOptions.maxWidth, 2560);
  assert.equal(opts.screencastOptions.maxHeight, 1440);
  assert.equal(opts.screencastOptions.everyNthFrame, 1);

  assert.throws(() => buildSparkLaunchOptions({ scale: 1, executablePath: "/fake/chrome" }), RangeError);
  assert.throws(() => buildSparkLaunchOptions({ scale: 0, executablePath: "/fake/chrome" }), RangeError);
  assert.throws(() => buildSparkLaunchOptions({ width: 0, executablePath: "/fake/chrome" }), RangeError);
});

test("buildScrollPayload always enforces behavior instant", () => {
  assert.deepEqual(buildScrollPayload(480), { left: 0, top: 480, behavior: "instant" });
  assert.deepEqual(buildScrollPayload(480, 32), { left: 32, top: 480, behavior: "instant" });
  assert.throws(() => buildScrollPayload(Number.NaN), RangeError);
});

test("validateClickTarget accepts strictly in-frame clicks and rejects out-of-frame clicks with clear bounds", () => {
  const ok = validateClickTarget({ x: 640, y: 360, frameWidth: 1280, frameHeight: 720, scale: 2, label: "#confirm-btn", stepIndex: 1 });
  assert.deepEqual(ok.point, { x: 640, y: 360 });
  assert.deepEqual(ok.recordedPoint, { x: 1280, y: 720 });

  for (const bad of [
    { x: -1, y: 200, match: /left of visible frame/ },
    { x: 1280, y: 200, match: /past right edge/ },
    { x: 1400, y: 200, match: /past right edge/ },
    { x: 200, y: -5, match: /above visible frame/ },
    { x: 200, y: 720, match: /below bottom edge/ },
    { x: 200, y: 1180, match: /below bottom edge/ },
    { x: Number.NaN, y: 100, match: /non-finite/ },
  ]) {
    assert.throws(
      () => validateClickTarget({ x: bad.x, y: bad.y, frameWidth: 1280, frameHeight: 720, scale: 2, label: "#offscreen", stepIndex: 3 }),
      (err) => {
        assert.ok(err instanceof ClickOutOfFrameError);
        assert.match(err.message, /outside the visible recorded frame/);
        assert.match(err.message, /0\.\.1280x0\.\.720 CSS px \(2560x1440 recorded px\)/);
        assert.match(err.message, bad.match);
        return true;
      },
    );
  }

  assert.throws(
    () => validateClickTarget({ x: 8, y: 100, frameWidth: 1280, frameHeight: 720, margin: 16, label: "#edge", stepIndex: 0 }),
    ClickOutOfFrameError,
  );
});

test("parseArgs reads CLI flags and plan files and rejects malformed input", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "spark-args-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const planPath = join(dir, "plan.json");
  await writeFile(planPath, JSON.stringify({
    url: "http://127.0.0.1:9999/",
    width: 1280,
    height: 720,
    steps: [{ scrollTo: 300 }, { click: "#go" }],
  }));
  const parsed = parseArgs(["--plan", planPath, "--out", "take.mp4", "--no-cursor", "--json"]);
  assert.equal(parsed.url, "http://127.0.0.1:9999/");
  assert.equal(parsed.out, "take.mp4");
  assert.equal(parsed.cursor, false);
  assert.equal(parsed.json, true);
  assert.deepEqual(parsed.steps, [{ scrollTo: 300 }, { click: "#go" }]);

  assert.throws(() => parseArgs(["--unknown"]), /Unknown argument/);
  assert.throws(() => parseArgs(["--scale", "two"]), /must be an integer/);
});

test("capture-spark stays idle on import and runs from a symlinked path with spaces", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "Spark Capture #100% test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "scripts"));
  for (const file of ["capture-spark.mjs", "filming.mjs", "pictures.mjs"]) {
    await copyFile(join(ROOT, "scripts", file), join(dir, "scripts", file));
  }
  const pkg = join(dir, "node_modules", "playwright-core");
  await mkdir(pkg, { recursive: true });
  await writeFile(join(pkg, "package.json"), '{"exports":"./index.mjs"}');
  await writeFile(join(pkg, "index.mjs"), "export const chromium = { executablePath: () => '/nonexistent' };");
  await symlink("scripts/capture-spark.mjs", join(dir, "link.mjs"));

  const idle = spawnSync(process.execPath, ["--input-type=module", "-e", 'import "./scripts/capture-spark.mjs"'], { cwd: dir, encoding: "utf8", timeout: 10000 });
  assert.equal(idle.status, 0, idle.stderr);

  const help = spawnSync(process.execPath, ["link.mjs", "--help"], { cwd: dir, encoding: "utf8", timeout: 10000 });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Page\.screencastFrame/);
});

test("a page that keeps moving is filmed at its real speed", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "spark-speed-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const out = join(dir, "take.mp4");
  const page = "<style>@keyframes m{to{transform:translateX(900px)}}p{width:80px;height:80px;background:%23000;animation:m 2s linear infinite}</style><p>";
  const run = await runCli(["--url", `data:text/html,${page}`, "--out", out, "--steps", '[{"wait":1500}]', "--json"]);
  assert.equal(run.status, 0, run.stderr);
  const { frames, seconds } = JSON.parse(run.stdout);
  assert.ok(frames / seconds > 35, `${frames} pictures in ${seconds} s`);
  const filmed = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out], { encoding: "utf8" }));
  assert.ok(Math.abs(filmed - seconds) < 0.25, `${filmed} s of video for ${seconds} s of page`);
});

test("live Spark capture produces sharp 2x 2560x1440 frames with instant scroll and validated in-frame click", async (t) => {
  const url = await startTestServer(t);
  const dir = await mkdtemp(join(tmpdir(), "spark-live-ok-"));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const outMp4 = join(dir, "take.mp4");
  const framesDir = join(dir, "frames");
  const sampleJpg = join(dir, "sample-2x.jpg");
  const steps = [
    { scrollToSelector: "#confirm-btn", offset: 220, ms: 160 },
    { click: "#confirm-btn", label: "Confirm Action" },
    { wait: 150 },
  ];

  const run = await runCli([
    "--url", url,
    "--out", outMp4,
    "--frames-dir", framesDir,
    "--sample-frame", sampleJpg,
    "--steps", JSON.stringify(steps),
    "--settle", "150",
    "--tail", "150",
    "--json",
  ]);
  assert.equal(run.status, 0, run.stderr);

  const result = JSON.parse(run.stdout);
  assert.deepEqual(result.cssSize, { width: 1280, height: 720 });
  assert.equal(result.scale, 2);
  assert.deepEqual(result.recordedSize, { width: 2560, height: 1440 });
  assert.equal(result.scrollBehavior, "instant");
  assert.equal(result.scrollEvents.length, 1);
  assert.equal(result.scrollEvents[0].behavior, "instant");
  assert.ok(result.scrollEvents[0].top > 700);
  assert.equal(result.clicksValidated.length, 1);
  assert.ok(result.frames >= 1);

  assert.ok(existsSync(outMp4));
  assert.ok(existsSync(sampleJpg));
  assert.ok(existsSync(join(framesDir, "take.json")));

  const sampleSize = checkJpeg(readFileSync(sampleJpg), "Sample 2x frame");
  assert.deepEqual(sampleSize, { width: 2560, height: 1440 });

  const probe = JSON.parse(execFileSync("ffprobe", [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "stream=codec_name,width,height:format=duration",
    "-of", "json",
    outMp4,
  ], { encoding: "utf8" }));
  assert.equal(probe.streams[0].codec_name, "h264");
  assert.equal(probe.streams[0].width, 2560);
  assert.equal(probe.streams[0].height, 1440);
  assert.ok(Number(probe.format.duration) > 0);

  const control1xJpg = join(dir, "control-1x.jpg");
  const controlBrowserPath = resolveChromePath();
  const browser = await chromium.launch({
    ...(controlBrowserPath ? { executablePath: controlBrowserPath } : {}),
    headless: true,
    args: ["--hide-scrollbars", "--window-size=1280,720", "--force-color-profile=srgb", "--font-render-hinting=none"],
  });
  try {
    const context = await browser.newContext({ viewport: null, locale: "en-US", timezoneId: "America/New_York" });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "load" });
    await page.evaluate((top) => window.scrollTo({ left: 0, top, behavior: "instant" }), result.scrollEvents[0].top);
    await page.click("#confirm-btn");
    const cdp = await context.newCDPSession(page);
    let softFrame = null;
    cdp.on("Page.screencastFrame", async (f) => {
      if (!softFrame) softFrame = Buffer.from(f.data, "base64");
      await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 93, maxWidth: 2560, maxHeight: 1440, everyNthFrame: 1 });
    await page.mouse.move(10, 10);
    for (let i = 0; i < 40 && !softFrame; i++) await page.waitForTimeout(50);
    await cdp.send("Page.stopScreencast");
    assert.ok(softFrame, "expected a 1x control frame");
    assert.deepEqual(checkJpeg(softFrame, "Control 1x frame"), { width: 1280, height: 720 });
    await writeFile(control1xJpg, softFrame);
  } finally {
    await browser.close();
  }

  const sharp2x = laplacianVariance(sampleJpg, 2560, 1440);
  const soft1xUpscaled = laplacianVariance(control1xJpg, 2560, 1440);
  assert.ok(
    sharp2x > soft1xUpscaled * 2,
    `expected 2x capture Laplacian variance (${sharp2x.toFixed(1)}) to exceed 2x the upscaled 1x control (${soft1xUpscaled.toFixed(1)})`,
  );
});

test("out-of-frame clicks are caught and rejected before keeping any take artifacts", async (t) => {
  const url = await startTestServer(t);
  const dir = await mkdtemp(join(tmpdir(), "spark-live-reject-"));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const cases = [
    { name: "below-fold", steps: [{ click: "#confirm-btn", label: "Confirm Action" }], match: /below bottom edge/ },
    { name: "offscreen-right", steps: [{ click: "#offscreen-right", label: "Offscreen Right" }], match: /past right edge/ },
    { name: "raw-coords", steps: [{ clickAt: [1320, 400], label: "Offscreen Coord" }], match: /past right edge/ },
  ];

  for (const item of cases) {
    const outMp4 = join(dir, `${item.name}.mp4`);
    const framesDir = join(dir, `${item.name}-frames`);
    const sampleJpg = join(dir, `${item.name}.jpg`);

    const run = await runCli([
      "--url", url,
      "--out", outMp4,
      "--frames-dir", framesDir,
      "--sample-frame", sampleJpg,
      "--steps", JSON.stringify(item.steps),
      "--settle", "100",
      "--tail", "100",
    ]);

    assert.equal(run.status, 1, `expected non-zero exit for ${item.name}`);
    assert.match(run.stderr, /outside the visible recorded frame/);
    assert.match(run.stderr, /0\.\.1280x0\.\.720 CSS px \(2560x1440 recorded px\)/);
    assert.match(run.stderr, item.match);
    assert.equal(existsSync(outMp4), false, `${item.name} must not keep MP4`);
    assert.equal(existsSync(framesDir), false, `${item.name} must not keep frames dir`);
    assert.equal(existsSync(sampleJpg), false, `${item.name} must not keep sample frame`);
  }
});
