import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { phonemize } from "./g2p.mjs";

const REPO = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/dd4401a9add81ac692d20e240d22ec9dda82cc29";
export const FILES = {
  "onnx/model.onnx": "651ea8291843a92276a4a003581a215cb07d15e47dde6fcfb1b768f9a1682054",
  "tokenizer.json": "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34",
  "voices/af_heart.bin": "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b",
  "voices/am_michael.bin": "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1",
};
export const VERSION = 2;
export const RATE = 24000;
const HOP = 600;
const MAX = 500;

export const cacheDir = () => process.env.GUIDES_CACHE ?? join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "lej-guides", "kokoro");

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

export async function fetchFile(name) {
  const want = FILES[name];
  if (!want) throw new Error(`Unknown voice file ${name}. Voices: ${Object.keys(FILES).filter((f) => f.startsWith("voices/")).map((f) => f.slice(7, -4)).join(", ")}`);
  const file = join(cacheDir(), name);
  if (existsSync(file)) return file;
  mkdirSync(dirname(file), { recursive: true });
  console.log(`Downloading the local voice: ${name} (once, to ${cacheDir()})`);
  const res = await fetch(`${REPO}/${name}`);
  if (!res.ok) throw new Error(`Download ${name}: ${res.status}`);
  const part = `${file}.${process.pid}.part`;
  try {
    await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
    const got = await sha256(part);
    if (got !== want) throw new Error(`Download ${name}: checksum mismatch (${got})`);
    renameSync(part, file);
  } finally {
    rmSync(part, { force: true });
  }
  return file;
}

export function chunks(words, vocab) {
  const out = [];
  let cur = { ids: [], spans: [] };
  const push = (s) => {
    for (const c of s) if (vocab[c] !== undefined) cur.ids.push(vocab[c]);
  };
  const flush = () => {
    if (cur.ids.length) out.push(cur);
    cur = { ids: [], spans: [] };
  };
  for (const word of words) {
    const length = word.phonemes.length + word.punct.length + 1;
    if (length > MAX) throw new Error(`"${word.text.slice(0, 40)}" is too long to voice`);
    if (cur.ids.length + length > MAX) flush();
    if (cur.ids.length) push(" ");
    const from = cur.ids.length;
    push(word.phonemes);
    cur.spans.push({ text: word.text, from, to: cur.ids.length });
    push(word.punct);
    if (/[.!?]/.test(word.punct) && cur.ids.length > MAX * 0.7) flush();
  }
  flush();
  return out;
}

export function wordTimes(spans, durations) {
  const edge = [0];
  for (const d of durations) edge.push(edge.at(-1) + Math.max(1, Math.round(Number(d))));
  const sec = (token) => +((edge[token] * HOP) / RATE).toFixed(3);
  return spans.map((s) => ({ text: s.text, start: sec(s.from + 1), end: sec(Math.max(s.to, s.from) + 1) }));
}

export async function localVoice({ name = "af_heart", speed = 1, pronounce = {} } = {}) {
  const [model, tokenizer, voice] = await Promise.all(["onnx/model.onnx", "tokenizer.json", `voices/${name}.bin`].map(fetchFile));
  const { default: ort } = await import("onnxruntime-node");
  const vocab = JSON.parse(readFileSync(tokenizer, "utf8")).model.vocab;
  const bytes = readFileSync(voice);
  const styles = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const session = await ort.InferenceSession.create(model, { intraOpNumThreads: Math.min(8, availableParallelism()) });
  const warned = new Set();
  return async (text) => {
    const { words, unknown } = phonemize(text, pronounce);
    for (const w of unknown) {
      if (!warned.has(w)) console.warn(`  "${w}" is not in the dictionary and will be spelled out. Set voice.pronounce["${w}"] in the config.`);
      warned.add(w);
    }
    const parts = [];
    const timed = [];
    let offset = 0;
    for (const { ids, spans } of chunks(words, vocab)) {
      const out = await session.run({
        input_ids: new ort.Tensor("int64", BigInt64Array.from([0, ...ids, 0], BigInt), [1, ids.length + 2]),
        style: new ort.Tensor("float32", styles.slice(ids.length * 256, (ids.length + 1) * 256), [1, 256]),
        speed: new ort.Tensor("float32", [speed], [1]),
      });
      const samples = out.waveform.data;
      for (const w of wordTimes(spans, out.durations.data)) timed.push({ text: w.text, start: +(w.start + offset).toFixed(3), end: +(w.end + offset).toFixed(3) });
      parts.push(samples);
      offset += samples.length / RATE;
    }
    const samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => (samples.set(p, at), at + p.length), 0);
    return { samples, words: timed };
  };
}

export function silentTake(text, { speed = 1 } = {}) {
  let t = 0.3;
  const words = text.split(/\s+/).filter(Boolean).map((word) => {
    const start = t;
    const end = start + (0.14 + 0.055 * word.replace(/[^A-Za-z0-9]/g, "").length) / speed;
    t = end + (/[.!?]$/.test(word) ? 0.45 : /[,;:]$/.test(word) ? 0.2 : 0.04) / speed;
    return { text: word, start: +start.toFixed(3), end: +end.toFixed(3) };
  });
  return { samples: new Float32Array(Math.ceil((t + 0.3) * RATE)), words };
}

export function wavBytes(samples, rate = RATE) {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + samples.length * 2, 4);
  out.write("WAVEfmt ", 8);
  [16, 0x00010001, rate, rate * 2, 0x00100002].forEach((v, i) => out.writeUInt32LE(v, 16 + i * 4));
  out.write("data", 36);
  out.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  return out;
}
