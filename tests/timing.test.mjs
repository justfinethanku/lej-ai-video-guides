import assert from "node:assert/strict";
import { test } from "node:test";
import { atSeconds, calloutFrames, calloutSpan, LEAD, TAIL } from "../scripts/timing.mjs";

const words = [
  { text: "Send,", start: 1 },
  { text: "follow-up", start: 2 },
  { text: "SEND!", start: 4 },
];

test("word cues preserve punctuation, repeated-word and numeric timing without machine config", () => {
  assert.equal(atSeconds("send", words), 1);
  assert.equal(atSeconds("Send#2", words), 4);
  assert.equal(atSeconds("followup", words), 2);
  assert.equal(atSeconds(0, words), 0);
  assert.equal(atSeconds(2.75, words), 2.75);
  assert.equal(atSeconds(null, words), null);
  assert.equal(atSeconds(undefined, words), null);
  assert.throws(() => atSeconds("send#3", words), /is not said/);
  assert.throws(() => atSeconds("missing", words), /is not said/);
  assert.equal(LEAD, 0.5);
  assert.equal(TAIL, 0.8);
});

test("callouts share cue timing, minimum duration and explicit zero end cues", () => {
  assert.deepEqual(calloutSpan({ at: "send", until: "send#2" }, words, 10), { start: 1.35, end: 4.45 });
  assert.deepEqual(calloutSpan({ at: 0 }, words, 10), { start: 0.35, end: 9.75 });
  assert.deepEqual(calloutSpan({ at: 0, until: 0 }, words, 10), { start: 0.35, end: 1.15 });
  assert.deepEqual(calloutSpan({ at: "send", until: null }, words, 10), { start: 1.35, end: 9.75 });
});

test("the page stays dimmed while one callout hands over to the next", () => {
  const dim = true;
  const [c, a, b] = calloutFrames([{ start: 5.5, end: 7, dim }, { start: 1, end: 3, dim }, { start: 2.9, end: 5, dim }], 30);
  assert.deepEqual(a, { from: 30, to: 90, dim, dimUntil: 57 });
  assert.deepEqual(b, { from: 87, to: 165, dim, dimUntil: 78, dimmed: true });
  assert.deepEqual(c, { from: 165, to: 210, dim, dimmed: true });
});

test("callouts that are apart, run together or don't dim keep their own fades", () => {
  const alone = (...spans) => assert.ok(calloutFrames(spans, 30).every((s) => !s.dimmed && s.dimUntil === undefined));
  alone({ start: 1, end: 2, dim: true }, { start: 2 + 16 / 30, end: 4, dim: true });
  alone({ start: 1, end: 9, dim: true }, { start: 3, end: 9, dim: true });
  alone({ start: 1, end: 5, dim: true }, { start: 2, end: 4, dim: true });
  alone({ start: 1, end: 2, dim: true }, { start: 2, end: 4, dim: false });
});
