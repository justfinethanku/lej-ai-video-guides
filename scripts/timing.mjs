export const LEAD = 0.5;
export const TAIL = 0.8;

const norm = (w) => w.toLowerCase().replace(/[^a-z0-9']/g, "");

export function atSeconds(at, words) {
  if (at === undefined || at === null) return null;
  if (typeof at === "number") return at;
  const [w, nth] = String(at).split("#");
  const want = norm(w);
  let seen = 0;
  for (const word of words) {
    if (norm(word.text) === want && ++seen === Number(nth || 1)) return word.start;
  }
  throw new Error(`"${at}" is not said in this beat`);
}

export function calloutSpan(c, words, beatSeconds) {
  const start = Math.max(0, LEAD + atSeconds(c.at, words) - 0.15);
  const end = c.until !== undefined && c.until !== null ? LEAD + atSeconds(c.until, words) - 0.05 : beatSeconds - 0.25;
  return { start: +start.toFixed(3), end: +Math.max(start + 0.8, end).toFixed(3) };
}

export function graphicSeconds(beat, voiceSeconds) {
  const hold = beat.graphic?.hold ?? 0;
  if (!Number.isFinite(hold) || hold < 0) throw new Error(`${beat.id}: graphic.hold must be nonnegative seconds`);
  return LEAD + voiceSeconds + TAIL + hold;
}

const HANDOVER_FRAMES = 15;

export function calloutFrames(spans, fps) {
  const out = spans.map((s) => ({ from: Math.round(s.start * fps), to: Math.round(s.end * fps), dim: s.dim }));
  const dimming = out.filter((c) => c.dim).sort((a, b) => a.from - b.from);
  for (const c of dimming) {
    const next = dimming.find((o) => o.from > c.from && o.to > c.to);
    if (!next || Math.abs(next.from - c.to) > HANDOVER_FRAMES) continue;
    c.dimUntil = next.from - c.from;
    c.to = Math.max(c.to, next.from);
    next.dimmed = true;
  }
  return out;
}
