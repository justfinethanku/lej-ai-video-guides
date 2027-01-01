import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { openSite, SITE, VIEW } from "./browser.mjs";
import { CONFIG, isMain, media, script } from "./paths.mjs";

import { atSeconds, LEAD, TAIL } from "./timing.mjs";
import { concatFile, filmEach, stuckSlides } from "./filming.mjs";
import { checkJpeg, checkPng, frameInput, NotAPicture } from "./pictures.mjs";
import { barBottom, loaded, settle, slide, wordsBox } from "./settle.mjs";
import { arrow, cursorFilters, ease } from "./cursor.mjs";
export { atSeconds } from "./timing.mjs";
const K = 1920 / VIEW.width;

const CURSOR = `
(() => {
  const install = () => {
    if (document.getElementById("__gcur")) return;
    const c = document.createElement("div");
    c.id = "__gcur";
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="${arrow}" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: "fixed", left: "0", top: "0", zIndex: 2147483647, pointerEvents: "none", transform: "translate(-4px,-2px)", filter: "drop-shadow(0 1px 2px rgba(0,0,0,.35))" });
    const r = document.createElement("div");
    r.id = "__gring";
    Object.assign(r.style, { position: "fixed", width: "36px", height: "36px", marginLeft: "-18px", marginTop: "-18px", borderRadius: "50%", border: "3px solid __ACCENT__", opacity: "0", zIndex: 2147483646, pointerEvents: "none" });
    document.documentElement.append(r, c);
    const p = JSON.parse(sessionStorage.getItem("__gpos") || '{"x":720,"y":420}');
    c.style.left = p.x + "px"; c.style.top = p.y + "px";
  };
  addEventListener("mousemove", (e) => {
    install();
    const c = document.getElementById("__gcur");
    c.style.left = e.clientX + "px"; c.style.top = e.clientY + "px";
    sessionStorage.setItem("__gpos", JSON.stringify({ x: e.clientX, y: e.clientY }));
  }, true);
  addEventListener("mousedown", (e) => {
    const r = document.getElementById("__gring");
    if (!r) return;
    r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px";
    r.animate([{ transform: "scale(.4)", opacity: 1 }, { transform: "scale(1.4)", opacity: 0 }], { duration: 450, easing: "ease-out" });
  }, true);
  if (document.readyState !== "loading") install(); else addEventListener("DOMContentLoaded", install);
})();`;

async function glide(page, pos, x, y, ms = 550, track) {
  const a = track?.now();
  const n = Math.max(8, Math.round(ms / 16));
  for (let i = 1; i <= n; i++) {
    if (track && ms > 0) i = Math.min(n, Math.max(i, Math.round((track.now() - a) * 1000 * n / ms)));
    const t = ease(i / n);
    await page.mouse.move(pos.x + (x - pos.x) * t, pos.y + (y - pos.y) * t);
    const delay = track ? ms * i / n - (track.now() - a) * 1000 : ms / n;
    if (delay > 0) await page.waitForTimeout(delay);
  }
  if (track) track.moves.push({ a, b: track.now(), x: pos.x, y: pos.y, toX: x, toY: y });
  pos.x = x;
  pos.y = y;
}

async function box(page, sel, smooth = false) {
  const loc = page.locator(sel).first();
  await loc.waitFor({ state: "visible", timeout: 15000 });
  await settle(page, sel, { offset: VIEW.height * 0.2, keep: true, smooth });
  return loc.boundingBox();
}

const shownBox = (page, sel) => page.locator(sel).first().evaluate(wordsBox);

const BEAT_DEADLINE = 420000;

async function filmBeat(page, cdp, slug, beat, pos, fresh, prevUrl, post) {
  const vo = JSON.parse(readFileSync(media(slug, "vo", `${beat.id}.json`), "utf8"));
  const shot = beat.shot;
  const start = shot.continue && fresh && prevUrl ? prevUrl : shot.url;
  if (start && (!shot.continue || fresh)) {
    await page.goto(/^https?:/.test(start) ? start : SITE + start, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(shot.settle ?? 3000);
    await loaded(page);
  }
  const frames = [];
  const slides = [];
  const dir = resolve(media(slug, "capture", `.frames-${beat.id}`, "x"));
  rmSync(join(dir, ".."), { recursive: true, force: true });
  mkdirSync(join(dir, ".."), { recursive: true });
  const onFrame = async ({ data, metadata, sessionId }) => {
    frames.push({ t: metadata.timestamp, data });
    await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  };
  let t0 = Date.now() / 1000;
  const marks = {};
  const events = [];
  const until = async (sec) => {
    const wait = (t0 + LEAD + sec) * 1000 - Date.now();
    if (wait > 0) await page.waitForTimeout(wait);
  };
  const markBox = async (name, b) => {
    if (!b) return;
    const span = await page.evaluate(() => {
      let x0 = innerWidth, x1 = 0;
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const widen = (r) => {
        if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || r.right <= 0 || r.left >= innerWidth) return;
        x0 = Math.min(x0, Math.max(0, r.left));
        x1 = Math.max(x1, Math.min(innerWidth, r.right));
      };
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        if (!node.textContent.trim() || getComputedStyle(node.parentElement).visibility === "hidden") continue;
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) widen(r);
      }
      for (const el of document.querySelectorAll("input, select, textarea, button, img, svg")) widen(el.getBoundingClientRect());
      return x1 > x0 ? [x0, x1] : [0, innerWidth];
    });
    marks[name] = { x: Math.round(b.x * K), y: Math.round(b.y * K), w: Math.round(b.width * K), h: Math.round(b.height * K), t: +(Date.now() / 1000 - t0).toFixed(2), content: span.map((v) => Math.round(v * K)), bar: Math.round((await page.evaluate(barBottom)) * K) };
  };

  let track;
  const move = (x, y, ms) => glide(page, pos, x, y, ms, track);
  const run = async (step, timed) => {
    const at = timed ? atSeconds(step.at, vo.words) : null;
    const sel = step.click ?? step.hover ?? step.move ?? step.into ?? step.select ?? step.drag;
    if (sel) {
      if (at !== null) await until(Math.max(0, at - 0.6));
      if (step.drag) await box(page, step.to, timed);
      const b = await box(page, sel, timed);
      const shown = await shownBox(page, sel);
      await markBox(step.name ?? sel, shown);
      const beside = Boolean(step.move);
      const x = beside ? Math.min(VIEW.width - 8, shown.x + shown.width - 4) : b.x + Math.min(b.width / 2, step.dx ?? b.width / 2);
      const y = beside ? Math.min(VIEW.height - 8, shown.y + shown.height) : b.y + b.height / 2;
      await move(x, y, step.drag ? 550 : step.ms);
      if (at !== null) await until(at);
      if (step.click || step.into || step.select || step.drag) track?.clicks.push({ t: track.now(), x, y });
      if (step.select) {
        await page.locator(sel).first().selectOption(step.option);
      } else if (step.drag) {
        const target = await page.locator(step.to).first().boundingBox();
        if (!target) throw new Error(`Missing drag target: ${step.to}`);
        const tx = target.x + target.width / 2, ty = target.y + target.height / 2;
        if (tx < 0 || tx >= VIEW.width || ty < 0 || ty >= VIEW.height) throw new Error("Drag target must be on screen");
        await page.mouse.down();
        try {
          await move(tx, ty, step.ms ?? 1300);
          await page.mouse.move(tx, ty);
        } finally {
          await page.mouse.up();
        }
      } else if (step.click || step.into) await page.mouse.click(x, y);
      if (step.type) await page.keyboard.type(step.type, { delay: step.delay ?? 45 });
    } else {
      if (at !== null) await until(at);
      if (step.press) await page.keyboard.press(step.press);
      if (step.type) await page.keyboard.type(step.type, { delay: step.delay ?? 45 });
      if (step.scroll) {
        if (step.over) {
          const b = await page.locator(step.over).first().boundingBox();
          await move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 300));
        }
        const n = Math.max(10, Math.round(Math.abs(step.scroll) / 25));
        for (let i = 0; i < n; i++) {
          await page.mouse.wheel(0, step.scroll / n);
          await page.waitForTimeout(16);
        }
      }
      if (step.slide) {
        const moved = await slide(page, step);
        if (moved) slides.push(moved);
      }
      if (step.top) {
        await settle(page, step.top, { offset: step.offset ?? 16, context: true, smooth: timed });
      }
      if (step.wait) await page.waitForTimeout(step.wait);
      if (step.waitFor) await page.locator(step.waitFor).first().waitFor({ state: "visible", timeout: step.timeout ?? 60000 });
      if (step.waitGone) await page.locator(step.waitGone).first().waitFor({ state: "detached", timeout: step.timeout ?? 180000 });
      if (step.goto) {
        await page.goto(SITE + step.goto, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(step.settle ?? 2500);
        if (!timed) await loaded(page);
      }
      if (step.mark) {
        await box(page, step.sel, timed);
        await markBox(step.mark, await shownBox(page, step.sel));
      }
      if (step.still) {
        const path = media(slug, "stills", `${step.still}.png`);
        let picture;
        if (step.sel) {
          const b = await box(page, step.sel);
          const pad = step.pad ?? 16;
          const clip = { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: Math.min(VIEW.width, b.width + 2 * pad), height: Math.min(VIEW.height - Math.max(0, b.y - pad), b.height + 2 * pad) };
          picture = await page.screenshot({ clip });
        } else {
          picture = await page.screenshot();
        }
        checkPng(picture, `The picture for ${step.still}`);
        writeFileSync(path, picture);
        events.push({ still: step.still, t: +(Date.now() / 1000 - t0).toFixed(2) });
      }
    }
    events.push({ step: Object.keys(step)[0], at: step.at ?? null, t: +(Date.now() / 1000 - t0).toFixed(2) });
  };
  for (const step of shot.prep ?? []) await run(step, false);
  for (const k of Object.keys(marks)) delete marks[k];
  events.length = 0;
  slides.length = 0;
  cdp.on("Page.screencastFrame", onFrame);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
  // Nudge a repaint so the first frame arrives now, not at the first change.
  await page.mouse.move(pos.x + 0.5, pos.y);
  t0 = Date.now() / 1000;
  if (post) track = { from: { ...pos }, moves: [], clicks: [], now: () => Date.now() / 1000 - t0 };
  for (const step of shot.steps ?? []) await run(step, true);
  const end = Math.max(vo.seconds + TAIL, shot.min ?? 0);
  await until(end);
  await cdp.send("Page.stopScreencast");
  cdp.off("Page.screencastFrame", onFrame);
  const tEnd = Date.now() / 1000;

  const list = [];
  const kept = frames.filter((f) => f.t >= t0 - 0.2).sort((a, b) => a.t - b.t);
  if (!kept.length && frames.length) kept.push({ ...frames[frames.length - 1], t: t0 });
  kept.forEach((f, i) => {
    const file = join(dir, "..", `${String(i).padStart(5, "0")}.jpg`);
    const picture = Buffer.from(f.data, "base64");
    checkJpeg(picture, `Frame ${i + 1} from the browser`);
    writeFileSync(file, picture);
    const next = i + 1 < kept.length ? kept[i + 1].t : tEnd;
    list.push(concatFile(file), `duration ${Math.max(0.001, next - Math.max(f.t, t0)).toFixed(4)}`);
  });
  list.push(list[list.length - 2]);
  const listFile = join(dir, "..", "list.txt");
  writeFileSync(listFile, list.join("\n"));
  const out = media(slug, "capture", `${beat.id}.mp4`);
  const encode = ["-c:v", "libx264", "-preset", "slow", "-crf", "14", "-tune", "animation", "-movflags", "+faststart", resolve(out)];
  if (track) {
    track.seconds = tEnd - t0;
    const filters = await cursorFilters(page.context().browser(), dirname(listFile), track, 2880 / VIEW.width, CONFIG.brand?.accent ?? "#14a155");
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...frameInput(listFile), ...filters, ...encode], { cwd: dirname(listFile) });
  } else {
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...frameInput(listFile), "-vf", "fps=30,scale=2880:1620:flags=lanczos,format=yuv420p", ...encode]);
  }
  rmSync(join(dir, ".."), { recursive: true, force: true });
  const seconds = +(tEnd - t0).toFixed(2);
  writeFileSync(media(slug, "capture", `${beat.id}.json`), JSON.stringify({ id: beat.id, lead: LEAD, seconds, frames: kept.length, marks, events, url: (({ pathname, search, hash }) => pathname + search + hash)(new URL(page.url())) }, null, 2));
  console.log(`${beat.id}  ${seconds.toFixed(1)} s  ${kept.length} frames  marks: ${Object.keys(marks).join(", ") || "-"}`);
  for (const { from, still } of stuckSlides(kept.map((f) => f.t), slides)) {
    console.log(`${beat.id}  SLOW: the picture stood still for ${still.toFixed(2)} s in the slide at ${(from - t0).toFixed(1)} s. Close other work, film it again with "npm run film ${slug} ${beat.id}", then rebuild the guide.`);
  }
}

if (isMain(import.meta.url)) {
  const [slug, ...only] = process.argv.slice(2);
  const guide = script(slug);
  const { browser, context, page } = await openSite();
  let ok = false;
  try {
    const post = (guide.cursor ?? CONFIG.cursor) === "post";
    if (!post) await context.addInitScript(CURSOR.replace("__ACCENT__", CONFIG.brand?.accent ?? "#14a155"));
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(SITE).origin }).catch(() => {});
    const cdp = await context.newCDPSession(page);
    const pos = { x: Math.round(VIEW.width * 0.72), y: Math.round(VIEW.height * 0.86) };
    let prevFilmed = null;
    const film = async (beat) => {
      const i = guide.beats.indexOf(beat);
      const prevShot = guide.beats.slice(0, i).reverse().find((b) => b.shot);
      const prevJson = prevShot && media(slug, "capture", `${prevShot.id}.json`);
      const prevUrl = prevJson && existsSync(prevJson) ? JSON.parse(readFileSync(prevJson, "utf8")).url : null;
      await filmBeat(page, cdp, slug, beat, pos, !prevShot || prevFilmed !== prevShot.id, prevUrl, post);
      prevFilmed = beat.id;
    };
    const failed = async (beat, e) => {
      console.log(`${beat.id}  FAILED: ${e.message.split("\n")[0]}`);
      if (e instanceof NotAPicture) {
        console.log(`${beat.id}  Stopped filming.`);
        await browser.close().catch(() => {});
        process.exit(1);
      }
      await page.screenshot({ path: media(slug, "capture", `${beat.id}.error.png`) }).catch(() => {});
      await cdp.send("Page.stopScreencast").catch(() => {});
    };
    const wanted = guide.beats.filter((beat) => beat.shot && (!only.length || only.includes(beat.id)));
    const voiced = wanted.filter((beat) => {
      const has = existsSync(media(slug, "vo", `${beat.id}.json`));
      if (!has) console.log(`${beat.id}  no voiceover yet; run voice.mjs first`);
      return has;
    });
    ok = await filmEach(voiced, { film, failed, close: () => browser.close() }, BEAT_DEADLINE);
  } finally {
    await browser.close();
  }
  process.exit(ok ? 0 : 1);
}
