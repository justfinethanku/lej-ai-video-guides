import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { concatFile } from "./filming.mjs";
import { checkJpeg, frameInput } from "./pictures.mjs";

export const DEFAULT_WIDTH = 1280;
export const DEFAULT_HEIGHT = 720;
export const DEFAULT_SCALE = 2;
export const DEFAULT_QUALITY = 93;
export const DEFAULT_FPS = 30;
export const DEFAULT_SETTLE_MS = 300;
export const DEFAULT_TAIL_MS = 300;
export const DEFAULT_CURSOR_MS = 280;

export class ClickOutOfFrameError extends Error {
  constructor(message, details) {
    super(message);
    this.name = "ClickOutOfFrameError";
    this.details = details;
  }
}

export class CaptureScaleError extends Error {
  constructor(message, details) {
    super(message);
    this.name = "CaptureScaleError";
    this.details = details;
  }
}

function isMain(moduleUrl) {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const file = fileURLToPath(moduleUrl);
  if (entry === file) return true;
  try {
    return realpathSync(entry) === realpathSync(file);
  } catch {
    return false;
  }
}

export function resolveChromePath(env = process.env) {
  if (env.PATCHREEL_BROWSER) {
    if (!existsSync(env.PATCHREEL_BROWSER)) {
      throw new Error(`Chromium executable missing: ${env.PATCHREEL_BROWSER}. Run: npx playwright-core install chromium`);
    }
    return env.PATCHREEL_BROWSER;
  }
  return undefined;
}

export function buildSparkLaunchOptions({
  width = DEFAULT_WIDTH,
  height = DEFAULT_HEIGHT,
  scale = DEFAULT_SCALE,
  quality = DEFAULT_QUALITY,
  locale = "en-US",
  timezoneId = "America/New_York",
  executablePath,
} = {}) {
  if (!Number.isInteger(width) || width <= 0) {
    throw new RangeError(`width must be a positive integer (got ${width})`);
  }
  if (!Number.isInteger(height) || height <= 0) {
    throw new RangeError(`height must be a positive integer (got ${height})`);
  }
  if (!Number.isInteger(scale) || scale < 2) {
    throw new RangeError(`scale must be an integer >= 2 to prevent soft recordings (got ${scale})`);
  }
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) {
    throw new RangeError(`quality must be an integer between 1 and 100 (got ${quality})`);
  }
  const resolvedBrowser = executablePath ?? resolveChromePath();
  const launchOptions = {
    headless: true,
    args: [
      `--force-device-scale-factor=${scale}`,
      "--hide-scrollbars",
      `--window-size=${width},${height}`,
      "--force-color-profile=srgb",
      "--font-render-hinting=none",
    ],
  };
  if (resolvedBrowser) launchOptions.executablePath = resolvedBrowser;
  return {
    launchOptions,
    contextOptions: {
      viewport: null,
      locale,
      timezoneId,
    },
    screencastOptions: {
      format: "jpeg",
      quality,
      maxWidth: width * scale,
      maxHeight: height * scale,
      everyNthFrame: 1,
    },
  };
}

export function buildScrollPayload(top, left = 0) {
  if (!Number.isFinite(top) || !Number.isFinite(left)) {
    throw new RangeError(`scroll coordinates must be finite numbers (got left=${left}, top=${top})`);
  }
  return { left, top, behavior: "instant" };
}

export function validateClickTarget({
  x,
  y,
  frameWidth,
  frameHeight,
  scale = DEFAULT_SCALE,
  margin = 0,
  label = "click",
  stepIndex = 0,
}) {
  if (!Number.isFinite(frameWidth) || frameWidth <= 0 || !Number.isFinite(frameHeight) || frameHeight <= 0) {
    throw new RangeError(`visible frame dimensions must be positive numbers (got ${frameWidth}x${frameHeight})`);
  }
  if (!Number.isFinite(margin) || margin < 0 || margin * 2 >= frameWidth || margin * 2 >= frameHeight) {
    throw new RangeError(`margin must be non-negative and fit within frame ${frameWidth}x${frameHeight} (got ${margin})`);
  }
  const reasons = [];
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    reasons.push(`non-finite click coordinates (${x}, ${y})`);
  } else {
    const minX = margin;
    const minY = margin;
    const maxX = frameWidth - margin;
    const maxY = frameHeight - margin;
    if (x < minX) reasons.push(`x=${x.toFixed(1)} is left of visible frame [${minX}, ${maxX})`);
    if (margin === 0 ? x >= maxX : x > maxX) reasons.push(`x=${x.toFixed(1)} is past right edge of visible frame [${minX}, ${maxX})`);
    if (y < minY) reasons.push(`y=${y.toFixed(1)} is above visible frame [${minY}, ${maxY})`);
    if (margin === 0 ? y >= maxY : y > maxY) reasons.push(`y=${y.toFixed(1)} is below bottom edge of visible frame [${minY}, ${maxY})`);
  }
  const recordedWidth = Math.round(frameWidth * scale);
  const recordedHeight = Math.round(frameHeight * scale);
  const details = {
    stepIndex,
    label,
    point: { x, y },
    recordedPoint: Number.isFinite(x) && Number.isFinite(y) ? { x: +(x * scale).toFixed(1), y: +(y * scale).toFixed(1) } : null,
    frame: { width: frameWidth, height: frameHeight, margin },
    recordedFrame: { width: recordedWidth, height: recordedHeight },
    scale,
    reasons,
  };
  if (reasons.length) {
    const cssPoint = Number.isFinite(x) && Number.isFinite(y) ? `(${x.toFixed(1)}, ${y.toFixed(1)})` : `(${x}, ${y})`;
    const recPoint = details.recordedPoint ? `(${details.recordedPoint.x}, ${details.recordedPoint.y})` : "(invalid)";
    throw new ClickOutOfFrameError(
      `Click target "${label}" (step ${stepIndex}) falls outside the visible recorded frame: point ${cssPoint} CSS px / ${recPoint} recorded px is outside frame 0..${frameWidth}x0..${frameHeight} CSS px (${recordedWidth}x${recordedHeight} recorded px): ${reasons.join("; ")}`,
      details,
    );
  }
  return details;
}

const CURSOR_SCRIPT = `
(() => {
  const install = () => {
    if (document.getElementById("__spark_cur")) return;
    const c = document.createElement("div");
    c.id = "__spark_cur";
    c.innerHTML = '<svg viewBox="0 0 24 27" width="26" height="30"><path d="M3 2v19l5-4.6 3.2 7.6 3.6-1.5-3.2-7.4H19z" fill="#141413" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, {
      position: "fixed",
      left: "0",
      top: "0",
      zIndex: "2147483647",
      pointerEvents: "none",
      transform: "translate(640px, 360px)",
    });
    document.documentElement.append(c);
    addEventListener("mousemove", (e) => {
      c.style.transform = "translate(" + (e.clientX - 3) + "px," + (e.clientY - 2) + "px)";
    }, true);
  };
  if (document.readyState !== "loading") install();
  else addEventListener("DOMContentLoaded", install);
})();`;

const ease = (t) => t * t * (3 - 2 * t);

async function glideCursor(page, pos, x, y, ms = DEFAULT_CURSOR_MS) {
  const steps = Math.max(4, Math.round(ms / 16));
  for (let i = 1; i <= steps; i++) {
    const s = ease(i / steps);
    await page.mouse.move(pos.x + (x - pos.x) * s, pos.y + (y - pos.y) * s);
    await page.waitForTimeout(Math.max(8, Math.round(ms / steps)));
  }
  pos.x = x;
  pos.y = y;
}

export async function scrollInstant(page, { top = 0, left = 0, ms = 0 } = {}) {
  const target = buildScrollPayload(top, left);
  if (!ms || ms <= 0) {
    await page.evaluate((payload) => {
      window.scrollTo({ left: payload.left, top: payload.top, behavior: "instant" });
    }, target);
    return target;
  }
  await page.evaluate(([toTop, toLeft, durationMs]) => new Promise((done) => {
    const fromTop = window.scrollY;
    const fromLeft = window.scrollX;
    const t0 = performance.now();
    const step = (now) => {
      const e = Math.min(1, Math.max(0, (now - t0) / durationMs));
      const s = e * e * (3 - 2 * e);
      window.scrollTo({
        left: fromLeft + (toLeft - fromLeft) * s,
        top: fromTop + (toTop - fromTop) * s,
        behavior: "instant",
      });
      if (e < 1) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  }), [target.top, target.left, ms]);
  return target;
}

async function resolveClickPoint(page, step, stepIndex, liveFrame, scale, margin) {
  const target = step.click ?? step.clickAt;
  if (Array.isArray(target) && target.length === 2) {
    const [x, y] = target;
    return validateClickTarget({
      x,
      y,
      frameWidth: liveFrame.width,
      frameHeight: liveFrame.height,
      scale,
      margin,
      label: step.label ?? `(${x}, ${y})`,
      stepIndex,
    });
  }
  if (target && typeof target === "object") {
    return validateClickTarget({
      x: target.x,
      y: target.y,
      frameWidth: liveFrame.width,
      frameHeight: liveFrame.height,
      scale,
      margin,
      label: step.label ?? `(${target.x}, ${target.y})`,
      stepIndex,
    });
  }
  if (typeof target !== "string" || !target.trim()) {
    throw new Error(`Step ${stepIndex} click target must be a CSS selector string or {x, y} coordinates`);
  }
  const locator = page.locator(target).first();
  const count = await locator.count();
  if (!count) {
    throw new ClickOutOfFrameError(
      `Click target "${step.label ?? target}" (step ${stepIndex}) was not found on the page`,
      { stepIndex, label: step.label ?? target, frame: liveFrame, scale, reasons: ["element not found"] },
    );
  }
  const box = await locator.boundingBox();
  if (!box || box.width <= 0 || box.height <= 0) {
    throw new ClickOutOfFrameError(
      `Click target "${step.label ?? target}" (step ${stepIndex}) has no visible bounding box in frame 0..${liveFrame.width}x0..${liveFrame.height} CSS px`,
      { stepIndex, label: step.label ?? target, frame: liveFrame, scale, reasons: ["no visible bounding box"] },
    );
  }
  const x = box.x + box.width / 2 + (step.dx ?? 0);
  const y = box.y + box.height / 2 + (step.dy ?? 0);
  return validateClickTarget({
    x,
    y,
    frameWidth: liveFrame.width,
    frameHeight: liveFrame.height,
    scale,
    margin,
    label: step.label ?? target,
    stepIndex,
  });
}

function commitFile(src, dest) {
  const absDest = resolve(dest);
  mkdirSync(dirname(absDest), { recursive: true });
  const tempDest = `${absDest}.tmp-${process.pid}-${Date.now()}`;
  copyFileSync(src, tempDest);
  renameSync(tempDest, absDest);
}

function commitDirectory(srcDir, destDir, files) {
  const absDest = resolve(destDir);
  mkdirSync(dirname(absDest), { recursive: true });
  const tempDir = `${absDest}.tmp-${process.pid}-${Date.now()}`;
  mkdirSync(tempDir, { recursive: true });
  try {
    for (const name of files) {
      copyFileSync(join(srcDir, name), join(tempDir, name));
    }
    rmSync(absDest, { recursive: true, force: true });
    renameSync(tempDir, absDest);
  } catch (err) {
    rmSync(tempDir, { recursive: true, force: true });
    throw err;
  }
}

export async function captureSpark({
  url,
  out = null,
  framesDir = null,
  sampleFrame = null,
  width = DEFAULT_WIDTH,
  height = DEFAULT_HEIGHT,
  scale = DEFAULT_SCALE,
  quality = DEFAULT_QUALITY,
  fps = DEFAULT_FPS,
  settleMs = DEFAULT_SETTLE_MS,
  tailMs = DEFAULT_TAIL_MS,
  margin = 0,
  cursor = true,
  steps = [],
  locale = "en-US",
  timezoneId = "America/New_York",
  executablePath,
} = {}) {
  if (!url) throw new Error("url is required");
  if (!out && !framesDir && !sampleFrame) {
    throw new Error("at least one output is required (--out, --frames-dir, or --sample-frame)");
  }
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new RangeError(`fps must be a positive number (got ${fps})`);
  }
  const { launchOptions, contextOptions, screencastOptions } = buildSparkLaunchOptions({
    width,
    height,
    scale,
    quality,
    locale,
    timezoneId,
    executablePath,
  });
  const stageDir = mkdtempSync(join(tmpdir(), "spark-capture-"));
  let browser;
  let cdp;
  let screencastActive = false;
  try {
    browser = await chromium.launch(launchOptions);
    const context = await browser.newContext(contextOptions);
    if (cursor) await context.addInitScript(CURSOR_SCRIPT);
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "load" });
    if (settleMs > 0) await page.waitForTimeout(settleMs);
    cdp = await context.newCDPSession(page);
    let liveFrame = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
      outerWidth: window.outerWidth,
      outerHeight: window.outerHeight,
      dpr: window.devicePixelRatio,
    }));
    if (liveFrame.width !== width || liveFrame.height !== height) {
      const { windowId } = await cdp.send("Browser.getWindowForTarget");
      const extraW = Math.max(0, liveFrame.outerWidth - liveFrame.width);
      const extraH = Math.max(0, liveFrame.outerHeight - liveFrame.height);
      await cdp.send("Browser.setWindowBounds", {
        windowId,
        bounds: { width: width + extraW, height: height + extraH },
      });
      await page.waitForTimeout(80);
      liveFrame = await page.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
        outerWidth: window.outerWidth,
        outerHeight: window.outerHeight,
        dpr: window.devicePixelRatio,
      }));
    }
    if (liveFrame.dpr < scale) {
      throw new CaptureScaleError(
        `Browser reported devicePixelRatio=${liveFrame.dpr}, expected >= ${scale} with --force-device-scale-factor=${scale}`,
        { liveFrame, expectedScale: scale },
      );
    }
    const expectedPixelWidth = Math.round(liveFrame.width * scale);
    const expectedPixelHeight = Math.round(liveFrame.height * scale);

    const frames = [];
    let frameError = null;
    const onFrame = async ({ data, metadata, sessionId }) => {
      await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      if (frameError) return;
      try {
        const picture = Buffer.from(data, "base64");
        const size = checkJpeg(picture, `Screencast frame ${frames.length + 1}`);
        if (size.width !== expectedPixelWidth || size.height !== expectedPixelHeight) {
          throw new CaptureScaleError(
            `Screencast frame ${frames.length + 1} arrived at ${size.width}x${size.height} px, expected ${expectedPixelWidth}x${expectedPixelHeight} px (${liveFrame.width}x${liveFrame.height} at ${scale}x scale)`,
            { actual: size, expected: { width: expectedPixelWidth, height: expectedPixelHeight }, liveFrame, scale },
          );
        }
        frames.push({
          t: metadata.timestamp,
          data: picture,
          width: size.width,
          height: size.height,
        });
      } catch (err) {
        frameError = err;
      }
    };
    cdp.on("Page.screencastFrame", onFrame);
    await cdp.send("Page.startScreencast", screencastOptions);
    screencastActive = true;

    const pos = { x: Math.round(liveFrame.width * 0.5), y: Math.round(liveFrame.height * 0.5) };
    const t0 = Date.now() / 1000;
    await page.mouse.move(pos.x, pos.y);
    await page.mouse.move(pos.x + 1, pos.y);
    for (let i = 0; i < 40 && frames.length === 0 && !frameError; i++) {
      await page.waitForTimeout(50);
    }
    if (frameError) throw frameError;

    const validatedClicks = [];
    const scrollEvents = [];
    const marks = {};
    for (let stepIndex = 0; stepIndex < steps.length; stepIndex++) {
      if (frameError) throw frameError;
      const step = steps[stepIndex];
      if (step.wait) {
        await page.waitForTimeout(step.wait);
      }
      if (step.scrollTo !== undefined) {
        const payload = await scrollInstant(page, {
          top: step.scrollTo,
          left: step.left ?? 0,
          ms: step.ms ?? 0,
        });
        scrollEvents.push({ stepIndex, ...payload, ms: step.ms ?? 0 });
      }
      if (step.scrollBy !== undefined) {
        const current = await page.evaluate(() => ({ top: window.scrollY, left: window.scrollX }));
        const payload = await scrollInstant(page, {
          top: Math.max(0, current.top + step.scrollBy),
          left: Math.max(0, current.left + (step.scrollByX ?? 0)),
          ms: step.ms ?? 0,
        });
        scrollEvents.push({ stepIndex, ...payload, ms: step.ms ?? 0 });
      }
      if (step.scrollToSelector) {
        const locator = page.locator(step.scrollToSelector).first();
        await locator.waitFor({ state: "attached", timeout: step.timeout ?? 10000 });
        const offset = step.offset ?? 160;
        const targetTop = await locator.evaluate((el, off) => {
          const maxTop = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
          const raw = el.getBoundingClientRect().top + window.scrollY - off;
          return Math.min(maxTop, Math.max(0, Math.round(raw)));
        }, offset);
        const payload = await scrollInstant(page, { top: targetTop, left: 0, ms: step.ms ?? 0 });
        scrollEvents.push({ stepIndex, selector: step.scrollToSelector, ...payload, ms: step.ms ?? 0 });
      }
      if (step.click !== undefined || step.clickAt !== undefined) {
        const currentFrame = await page.evaluate(() => ({
          width: window.innerWidth,
          height: window.innerHeight,
        }));
        const checked = await resolveClickPoint(page, step, stepIndex, currentFrame, scale, margin);
        if (cursor) {
          await glideCursor(page, pos, checked.point.x, checked.point.y, step.ms ?? DEFAULT_CURSOR_MS);
        } else {
          await page.mouse.move(checked.point.x, checked.point.y);
          pos.x = checked.point.x;
          pos.y = checked.point.y;
        }
        await page.mouse.down();
        await page.waitForTimeout(50);
        await page.mouse.up();
        validatedClicks.push(checked);
      }
      if (step.type) {
        await page.keyboard.type(step.type, { delay: step.delay ?? 30 });
      }
      if (step.press) {
        await page.keyboard.press(step.press);
      }
      if (step.mark) {
        marks[step.mark] = +((Date.now() / 1000) - t0).toFixed(3);
      }
    }

    if (tailMs > 0) await page.waitForTimeout(tailMs);
    await page.mouse.move(pos.x, pos.y + 1);
    await page.waitForTimeout(80);
    await cdp.send("Page.stopScreencast");
    screencastActive = false;
    cdp.off("Page.screencastFrame", onFrame);
    const tEnd = Date.now() / 1000;

    if (frameError) throw frameError;
    if (!frames.length) {
      throw new Error("No Page.screencastFrame JPEG frames were received from Chromium");
    }

    const sorted = [...frames].sort((a, b) => a.t - b.t);
    const firstT = sorted[0].t;
    const frameFiles = [];
    const concatLines = [];
    for (let i = 0; i < sorted.length; i++) {
      const name = `${String(i + 1).padStart(5, "0")}.jpg`;
      const fullPath = join(stageDir, name);
      writeFileSync(fullPath, sorted[i].data);
      frameFiles.push(name);
      const nextT = i + 1 < sorted.length ? sorted[i + 1].t : Math.max(sorted[i].t + 1 / fps, firstT + Math.max(0.25, tEnd - t0));
      const duration = Math.max(1 / fps, nextT - sorted[i].t);
      concatLines.push(concatFile(fullPath), `duration ${duration.toFixed(4)}`);
    }
    concatLines.push(concatLines[concatLines.length - 2]);
    const listFile = join(stageDir, "list.txt");
    writeFileSync(listFile, concatLines.join("\n") + "\n");

    const stagedMp4 = join(stageDir, "take.mp4");
    if (out) {
      execFileSync("ffmpeg", [
        "-loglevel", "error",
        "-y",
        ...frameInput(listFile),
        "-vf", `fps=${fps},scale=${expectedPixelWidth}:${expectedPixelHeight}:flags=lanczos,format=yuv420p`,
        "-c:v", "libx264",
        "-preset", "medium",
        "-crf", "16",
        "-tune", "animation",
        "-movflags", "+faststart",
        stagedMp4,
      ]);
    }

    const sampleIndex = Math.max(0, sorted.length - 1);
    const sampleSource = join(stageDir, frameFiles[sampleIndex]);
    const metadata = {
      url,
      finalUrl: page.url(),
      cssSize: { width: liveFrame.width, height: liveFrame.height },
      scale,
      recordedSize: { width: expectedPixelWidth, height: expectedPixelHeight },
      fps,
      frames: sorted.length,
      seconds: +Math.max(0.1, tEnd - t0).toFixed(3),
      scrollBehavior: "instant",
      scrollEvents,
      clicksValidated: validatedClicks,
      marks,
      out: out ? resolve(out) : null,
      framesDir: framesDir ? resolve(framesDir) : null,
      sampleFrame: sampleFrame ? resolve(sampleFrame) : null,
    };

    if (out) commitFile(stagedMp4, out);
    if (sampleFrame) commitFile(sampleSource, sampleFrame);
    if (framesDir) {
      writeFileSync(join(stageDir, "take.json"), JSON.stringify(metadata, null, 2) + "\n");
      commitDirectory(stageDir, framesDir, [...frameFiles, "take.json"]);
    }

    return metadata;
  } finally {
    if (cdp && screencastActive) await cdp.send("Page.stopScreencast").catch(() => {});
    if (cdp) await cdp.detach().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    rmSync(stageDir, { recursive: true, force: true });
  }
}

export function parseArgs(argv) {
  const opts = {
    url: null,
    out: null,
    framesDir: null,
    sampleFrame: null,
    plan: null,
    steps: null,
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
    scale: DEFAULT_SCALE,
    quality: DEFAULT_QUALITY,
    fps: DEFAULT_FPS,
    settleMs: DEFAULT_SETTLE_MS,
    tailMs: DEFAULT_TAIL_MS,
    margin: 0,
    cursor: true,
    json: false,
    help: false,
  };
  const nextVal = (i, flag) => {
    if (i + 1 >= argv.length) throw new Error(`Missing value for ${flag}`);
    return argv[i + 1];
  };
  const parseIntFlag = (value, flag) => {
    const n = Number(value);
    if (!Number.isInteger(n)) throw new Error(`${flag} must be an integer (got ${value})`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--url") {
      opts.url = nextVal(i++, arg);
    } else if (arg === "--out") {
      opts.out = nextVal(i++, arg);
    } else if (arg === "--frames-dir") {
      opts.framesDir = nextVal(i++, arg);
    } else if (arg === "--sample-frame") {
      opts.sampleFrame = nextVal(i++, arg);
    } else if (arg === "--plan") {
      opts.plan = nextVal(i++, arg);
    } else if (arg === "--steps") {
      opts.steps = JSON.parse(nextVal(i++, arg));
    } else if (arg === "--width") {
      opts.width = parseIntFlag(nextVal(i++, arg), arg);
    } else if (arg === "--height") {
      opts.height = parseIntFlag(nextVal(i++, arg), arg);
    } else if (arg === "--scale") {
      opts.scale = parseIntFlag(nextVal(i++, arg), arg);
    } else if (arg === "--quality") {
      opts.quality = parseIntFlag(nextVal(i++, arg), arg);
    } else if (arg === "--fps") {
      opts.fps = parseIntFlag(nextVal(i++, arg), arg);
    } else if (arg === "--settle") {
      opts.settleMs = parseIntFlag(nextVal(i++, arg), arg);
    } else if (arg === "--tail") {
      opts.tailMs = parseIntFlag(nextVal(i++, arg), arg);
    } else if (arg === "--margin") {
      opts.margin = Number(nextVal(i++, arg));
    } else if (arg === "--no-cursor") {
      opts.cursor = false;
    } else if (arg === "--json") {
      opts.json = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (opts.plan) {
    const planData = JSON.parse(readFileSync(opts.plan, "utf8"));
    if (Array.isArray(planData)) {
      if (!opts.steps) opts.steps = planData;
    } else if (planData && typeof planData === "object") {
      if (!opts.url && planData.url) opts.url = planData.url;
      if (opts.width === DEFAULT_WIDTH && planData.width !== undefined) opts.width = planData.width;
      if (opts.height === DEFAULT_HEIGHT && planData.height !== undefined) opts.height = planData.height;
      if (opts.scale === DEFAULT_SCALE && planData.scale !== undefined) opts.scale = planData.scale;
      if (!opts.steps && Array.isArray(planData.steps)) opts.steps = planData.steps;
    } else {
      throw new Error(`Invalid plan file ${opts.plan}: expected JSON object or array of steps`);
    }
  }
  if (!opts.steps) opts.steps = [];
  if (!Array.isArray(opts.steps)) throw new Error("steps must be a JSON array");
  return opts;
}

const USAGE = `Usage: node scripts/capture-spark.mjs --url <url> --out <take.mp4> [options]

Records a live web page at 2x device scale using CDP Page.screencastFrame,
instant scrolling (behavior: "instant"), and strict click-bounds validation
before keeping the take.

Options:
  --url <url>             Live page URL to record
  --out <path.mp4>        Output MP4 path (committed only after all checks pass)
  --frames-dir <dir>      Optional directory for raw JPEG frames and take.json
  --sample-frame <path>   Optional path for a sample recorded JPEG frame
  --plan <file.json>      JSON file with { url?, width?, height?, scale?, steps }
  --steps <json>          JSON array of steps (scrollTo, scrollBy, scrollToSelector, click, clickAt, wait, type, press, mark)
  --width <px>            CSS viewport width (default: 1280)
  --height <px>           CSS viewport height (default: 720)
  --scale <n>             Device scale factor >= 2 (default: 2)
  --quality <1-100>       JPEG screencast quality (default: 93)
  --fps <n>               Output MP4 frame rate (default: 30)
  --settle <ms>           Wait after page load before recording (default: 300)
  --tail <ms>             Wait after last step before stopping (default: 300)
  --margin <px>           Inner CSS pixel margin required for clicks (default: 0)
  --no-cursor             Disable the drawn pointer overlay
  --json                  Print full capture metadata as JSON
  -h, --help              Show this help`;

if (isMain(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(USAGE);
      process.exit(0);
    }
    if (!opts.url || (!opts.out && !opts.framesDir && !opts.sampleFrame)) {
      console.error("Error: --url and at least one of --out, --frames-dir, or --sample-frame are required.\n");
      console.error(USAGE);
      process.exit(2);
    }
    const result = await captureSpark(opts);
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(
        `captured ${result.frames} frames at ${result.recordedSize.width}x${result.recordedSize.height} (${result.cssSize.width}x${result.cssSize.height} @ ${result.scale}x), ${result.clicksValidated.length} click(s) verified, scroll=${result.scrollBehavior}${result.out ? ` -> ${result.out}` : ""}`,
      );
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
