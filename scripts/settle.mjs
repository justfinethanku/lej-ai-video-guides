export async function loaded(page, { budget = 10_000 } = {}) {
  await page.waitForLoadState("load", { timeout: budget }).catch(() => {});
  await page.evaluate(async (budget) => {
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const deadline = performance.now() + budget;
    const from = window.scrollY;
    for (const img of document.images) if (img.loading === "lazy") img.loading = "eager";
    const end = Math.min(document.documentElement.scrollHeight, 20_000);
    for (let y = 0; y < end && performance.now() < deadline; y += innerHeight * 0.8) {
      window.scrollTo(0, y);
      await wait(80);
    }
    window.scrollTo(0, from);
    const pictures = [...document.images].filter((img) => img.currentSrc || img.src).map((img) => img.decode().catch(() => {}));
    await Promise.race([Promise.all([document.fonts.ready, ...pictures]), wait(Math.max(500, deadline - performance.now()))]);
  }, budget);
  await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(400);
}

export function wordsBox(el) {
  const box = el.getBoundingClientRect();
  const plain = { x: box.x, y: box.y, width: box.width, height: box.height };
  if (!/^(H[1-6]|P|LABEL|LEGEND|DT|CAPTION)$/.test(el.tagName)) return plain;
  const range = document.createRange();
  range.selectNodeContents(el);
  const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
  if (!rects.length) return plain;
  const x = Math.max(box.left, Math.min(...rects.map((r) => r.left)));
  const y = Math.max(box.top, Math.min(...rects.map((r) => r.top)));
  const right = Math.min(box.right, Math.max(...rects.map((r) => r.right)));
  const bottom = Math.min(box.bottom, Math.max(...rects.map((r) => r.bottom)));
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : plain;
}

export function barBottom() {
  let bottom = 0;
  const bars = [...document.querySelectorAll("body *")]
    .filter((node) => ["fixed", "sticky"].includes(getComputedStyle(node).position) && getComputedStyle(node).visibility !== "hidden" && Number(getComputedStyle(node).opacity) !== 0)
    .map((node) => node.getBoundingClientRect())
    .filter((r) => r.width >= innerWidth * 0.5 && r.height >= 16 && r.height <= innerHeight * 0.35)
    .sort((a, b) => a.top - b.top);
  for (const r of bars) if (r.top <= bottom + 4 && r.bottom > bottom) bottom = r.bottom;
  return bottom;
}

function plan(el, { offset, context, keep }) {
  const scrolls = (node) => /(auto|scroll)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight + 4;
  let holder = el.parentElement;
  while (holder && holder !== document.body && holder !== document.documentElement && !scrolls(holder)) holder = holder.parentElement;
  const inner = holder && holder !== document.body && holder !== document.documentElement ? holder : null;
  const scroller = inner ?? document.scrollingElement;
  const frame = inner ? inner.getBoundingClientRect() : { top: 0, bottom: innerHeight };

  let [top, bottom] = [Math.max(0, frame.top), Math.min(innerHeight, frame.bottom)];
  const bars = [];
  for (const node of document.querySelectorAll("body *")) {
    const style = getComputedStyle(node);
    if (style.position !== "fixed" && style.position !== "sticky") continue;
    if (node.contains(el) || el.contains(node) || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
    const r = node.getBoundingClientRect();
    if (r.width < innerWidth * 0.5 || r.height < 16 || r.height > innerHeight * 0.35) continue;
    const rest = style.position === "sticky" ? parseFloat(style.top) : r.top;
    if (Number.isFinite(rest)) bars.push({ from: rest, to: rest + r.height });
  }
  for (const bar of bars.sort((a, b) => a.from - b.from)) if (bar.from <= top + 4 && bar.to > top) top = bar.to;
  for (const bar of bars.sort((a, b) => b.to - a.to)) if (bar.to >= bottom - 4 && bar.from < bottom && bar.from > innerHeight / 2) bottom = bar.from;

  const target = el.getBoundingClientRect();
  const room = bottom - top;
  const tall = target.height > room - 48;
  const range = [-scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop];
  const bound = (d) => Math.min(range[1], Math.max(range[0], d));
  if (keep && target.top >= top + 8 && (target.bottom <= bottom - 8 || (tall && target.top <= top + room * 0.3))) return { move: 0, inner: Boolean(inner) };

  let move = target.top - Math.max(offset, top + 28);
  if (context) {
    const heading = [...document.querySelectorAll("h1, h2, h3")]
      .map((h) => h.getBoundingClientRect())
      .filter((r) => r.height > 0 && r.bottom <= target.top + 1 && target.bottom - r.top <= room * 0.8 && target.top - r.top <= room * 0.45)
      .sort((a, b) => b.top - a.top)[0];
    if (heading) move = Math.min(move, heading.top - top - 36);
  }
  move = bound(move);

  const things = [];
  const lines = document.createRange();
  const walk = document.createTreeWalker(inner ?? document.body, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!node.textContent.trim() || getComputedStyle(node.parentElement).visibility === "hidden") continue;
    lines.selectNodeContents(node);
    for (const r of lines.getClientRects()) if (r.width > 2 && r.height > 2) things.push(r);
  }
  for (const node of (inner ?? document.body).querySelectorAll("input, select, textarea, button, img, svg")) {
    const r = node.getBoundingClientRect();
    if (r.width > 2 && r.height > 2 && r.height <= 90) things.push(r);
  }
  const moving = things.filter((r) => !bars.some((bar) => r.top >= bar.from - 1 && r.bottom <= bar.to + 1));
  const cut = (d) => moving.find((r) => r.top - d < top - 1 && r.bottom - d > top + 1);
  const fits = (d) => {
    const [from, to] = [target.top - d, target.bottom - d];
    return from >= top + 12 && (tall ? from <= top + room * 0.3 : to <= bottom - 12);
  };
  if (cut(move)) {
    const tries = [];
    for (const r of moving) tries.push(r.top - top - 8, r.bottom - top + 3);
    const good = tries.map(bound).filter((d) => !cut(d) && fits(d)).sort((a, b) => Math.abs(a - move) - Math.abs(b - move));
    if (good.length && Math.abs(good[0] - move) < room * 0.3) move = good[0];
  }
  return { move, inner: Boolean(inner) };
}

function glide(el, { move, inner, ms }) {
  let scroller = document.scrollingElement;
  if (inner) {
    let node = el.parentElement;
    while (node && !(/(auto|scroll)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight + 4)) node = node.parentElement;
    scroller = node ?? scroller;
  }
  const from = scroller.scrollTop;
  if (!ms) {
    scroller.scrollTop = from + move;
    return null;
  }
  return new Promise((done) => {
    const began = performance.now();
    const step = (now) => {
      const p = Math.min(1, Math.max(0, (now - began) / ms));
      scroller.scrollTop = from + move * (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
      if (p < 1) requestAnimationFrame(step);
      else done(null);
    };
    requestAnimationFrame(step);
  });
}

function outOfSight(el) {
  const r = el.getBoundingClientRect();
  let [left, top, right, bottom] = [Math.max(r.left, 0), Math.max(r.top, 0), Math.min(r.right, innerWidth), Math.min(r.bottom, innerHeight)];
  for (let node = el.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    if (getComputedStyle(node).overflow === "visible") continue;
    const c = node.getBoundingClientRect();
    [left, top, right, bottom] = [Math.max(left, c.left), Math.max(top, c.top), Math.min(right, c.right), Math.min(bottom, c.bottom)];
  }
  return right - left < Math.min(r.width, innerWidth / 2) - 1 || bottom - top < Math.min(r.height, innerHeight / 2) - 1;
}

export async function settle(page, selector, { offset = 16, smooth = false, context = false, keep = false } = {}) {
  const found = page.locator(selector).first();
  for (let pass = 0; pass < 2; pass++) {
    const { move, inner } = await found.evaluate(plan, { offset, context: context && pass === 0, keep: keep || pass > 0 });
    if (Math.abs(move) < 2) break;
    const ms = smooth ? Math.round(Math.min(1100, 550 + Math.abs(move) * 0.5)) : 0;
    await found.evaluate(glide, { move, inner, ms });
    await page.waitForTimeout(150);
  }
  if (await found.evaluate(outOfSight)) await found.scrollIntoViewIfNeeded();
  await page
    .waitForFunction(() => [...document.images].every((img) => img.complete || img.getBoundingClientRect().bottom < 0 || img.getBoundingClientRect().top > innerHeight), null, { timeout: 4000 })
    .catch(() => {});
}

// Like top, but only move the nearest scrolling panel. Don't settle the
// outer page or try to avoid cutting text in an adjacent panel.
export async function slide(page, { slide, offset = 12, ms = 700 }) {
  if (!Number.isFinite(ms) || ms < 0 || !Number.isFinite(offset)) throw new Error("slide needs a finite offset and nonnegative ms");
  const target = page.locator(slide).first();
  const move = await target.evaluate((el, offset) => {
    let panel = el.parentElement;
    while (panel && !(/auto|scroll/.test(getComputedStyle(panel).overflowY) && panel.scrollHeight > panel.clientHeight + 4)) panel = panel.parentElement;
    const top = panel && panel !== document.scrollingElement ? panel.getBoundingClientRect().top + panel.clientTop : 0;
    return el.getBoundingClientRect().top - top - offset;
  }, offset);
  await target.evaluate(glide, { move, inner: true, ms });
}
