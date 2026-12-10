import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { captionCues } from "../scripts/captions.mjs";
import { numberWords, phonemize } from "../scripts/g2p.mjs";
import { cacheDir, chunks, localVoice, RATE, silentTake, wavBytes, wordTimes } from "../scripts/tts-local.mjs";

const said = (text, pronounce) => phonemize(text, pronounce).words.map((w) => w.phonemes);

test("words keep their written form and punctuation, and get phonemes", () => {
  const { words, unknown } = phonemize("Press Send. It's gone!");
  assert.deepEqual(words.map((w) => [w.text, w.punct]), [["Press", ""], ["Send.", "."], ["It's", ""], ["gone!", "!"]]);
  assert.ok(words.every((w) => w.phonemes.length));
  assert.deepEqual(unknown, []);
});

test("numbers, acronyms, compounds and unknown names are all spoken", () => {
  assert.equal(numberWords(1205), "one thousand two hundred five");
  assert.equal(said("5 days")[0], said("five days")[0]);
  assert.equal(said("1st")[0], said("first")[0]);
  assert.equal(said("20th")[0], said("twentieth")[0]);
  assert.equal(said("API")[0], "ˈApˈiˈI");
  assert.equal(said("OpenTabs")[0], `${said("open")[0]} ${said("tabs")[0]}`);
  assert.deepEqual(phonemize("Zyxqv").unknown, ["Zyxqv"]);
  assert.ok(said("Zyxqv")[0].length > 3);
});

test("a config pronunciation replaces the dictionary, as words or as IPA", () => {
  assert.equal(said("Relay", { relay: "real a" })[0].split(" ").length, 2);
  assert.equal(said("Relay", { Relay: "/ɹˈilA/" })[0], "ɹˈilA");
});

test("word times come from the frame counts, padding included", () => {
  const vocab = Object.fromEntries([..."ab ."].map((c, i) => [c, i + 1]));
  const [chunk] = chunks([{ text: "A.", phonemes: "a", punct: "." }, { text: "B", phonemes: "bb", punct: "" }], vocab);
  assert.equal(chunk.ids.length, 5);
  const times = wordTimes(chunk.spans, [10, 4, 8, 2, 4.4, 4, 6]);
  assert.deepEqual(times, [{ text: "A.", start: 0.25, end: 0.35 }, { text: "B", start: 0.6, end: 0.8 }]);
});

test("long narration is split without losing a word", () => {
  const vocab = { a: 1, " ": 2 };
  const words = Array.from({ length: 200 }, (_, i) => ({ text: `w${i}`, phonemes: "aaaaaa", punct: "" }));
  const parts = chunks(words, vocab);
  assert.ok(parts.length > 1 && parts.every((p) => p.ids.length <= 500));
  assert.equal(parts.flatMap((p) => p.spans).length, 200);
});

async function studio(t, voice) {
  const root = await mkdtemp(join(tmpdir(), "guides captions only "));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const sub of ["scripts", "content"]) await mkdir(join(root, sub));
  for (const name of ["voice.mjs", "paths.mjs", "tts-local.mjs", "g2p.mjs"]) await copyFile(new URL(`../scripts/${name}`, import.meta.url), join(root, "scripts", name));
  await symlink(fileURLToPath(new URL("../node_modules", import.meta.url)), join(root, "node_modules"), "junction");
  await writeFile(join(root, "guides.config.json"), JSON.stringify({ media: join(root, "media"), voice }));
  await writeFile(join(root, "content/demo.json"), JSON.stringify({ beats: [{ id: "a", say: "Press Send. Then wait, please." }] }));
  const r = spawnSync(process.execPath, [join(root, "scripts/voice.mjs"), "demo"], { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(await readFile(join(root, "media/demo/vo/a.json"), "utf8"));
}

test("captions only needs no voice or key, works from a path with spaces, and gives ordered captions", async (t) => {
  const take = await studio(t, { engine: "none" });
  assert.deepEqual(take.words.map((w) => w.text), ["Press", "Send.", "Then", "wait,", "please."]);
  assert.ok(take.words.every((w, i) => w.end > w.start && (!i || w.start >= take.words[i - 1].end)));
  assert.ok(take.words.at(-1).end < take.seconds);
  const cues = captionCues({ seconds: take.seconds + 1, beats: [{ id: "a", start: 0, length: take.seconds + 1, vo_start: 0.5, narration: take }] });
  assert.equal(cues[0].start, +(0.5 + take.words[0].start).toFixed(3));
  assert.equal(silentTake("one two").words.length, 2);
});

function silences(samples, floor = 0.01, least = 0.12) {
  const step = RATE / 100;
  const runs = [];
  let from = null;
  for (let i = 0; i <= samples.length; i += step) {
    const slice = samples.subarray(i, i + step);
    const quiet = slice.length > 0 && Math.sqrt(slice.reduce((n, s) => n + s * s, 0) / slice.length) < floor;
    if (quiet) from ??= i / RATE;
    else if (from !== null) {
      if (i / RATE - from >= least) runs.push({ from, to: i / RATE });
      from = null;
    }
  }
  return runs;
}

const cached = existsSync(join(cacheDir(), "onnx", "model.onnx")) || process.env.GUIDES_TEST_VOICE === "1";

test("the local voice's word times match the pauses in its own audio", { skip: cached ? false : "voice model not downloaded", timeout: 600000 }, async () => {
  const speak = await localVoice();
  const { samples, words } = await speak("Press the green button. Then open your settings. Finally, close the window.");
  assert.equal(words.length, 12);
  const quiet = silences(samples);
  for (const [i, word] of words.entries()) {
    if (i && /[.]$/.test(words[i - 1].text)) {
      const pause = quiet.find((q) => Math.abs(q.to - word.start) < 0.15);
      assert.ok(pause, `"${word.text}" is captioned at ${word.start} s, but no pause ends there: ${JSON.stringify(quiet)}`);
      assert.ok(Math.abs(pause.from - words[i - 1].end) < 0.3, `"${words[i - 1].text}" ends at ${words[i - 1].end} s, the pause starts at ${pause.from} s`);
    }
  }
  assert.ok(Math.abs(quiet[0].to - words[0].start) < 0.15);
  assert.equal(wavBytes(samples).length, 44 + samples.length * 2);
});
