import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CONFIG, isMain, media, script } from "./paths.mjs";

const V = CONFIG.voice ?? {};
export const ENGINE = V.engine ?? (V.id ? "elevenlabs" : "local");
export const VOICE = V.id;
export const MODEL = V.model ?? "eleven_v4";
export const SETTINGS = { stability: V.stability ?? 0.65, similarity_boost: V.similarity ?? 0.8 };
const LUFS = V.lufs ?? -16;

export function level(wav) {
  const measuredRun = spawnSync("ffmpeg", ["-hide_banner", "-i", wav, "-af", "ebur128=framelog=quiet", "-f", "null", "-"]);
  if (measuredRun.error) throw measuredRun.error;
  if (measuredRun.status !== 0) throw new Error("ffmpeg loudness measurement failed");
  const report = measuredRun.stderr.toString();
  const measured = [...report.matchAll(/ I:\s+(-?[\d.]+) LUFS/g)].pop();
  if (!measured) return;
  const gain = (LUFS - Number(measured[1])).toFixed(2);
  const tmp = `${wav}.tmp.wav`;
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", wav, "-af", `volume=${gain}dB,alimiter=limit=0.89:level=false`, "-ar", "48000", tmp]);
  renameSync(tmp, wav);
}

const key = () => {
  const name = V.keyEnv ?? "ELEVENLABS_API_KEY";
  if (!process.env[name]) throw new Error(`Set ${name} (in your shell, or in .env next to guides.config.json).`);
  return process.env[name];
};

export function wordsFrom(alignment) {
  const words = [];
  let cur = null;
  alignment.characters.forEach((ch, i) => {
    const s = alignment.character_start_times_seconds[i];
    const e = alignment.character_end_times_seconds[i];
    if (/\s/.test(ch)) {
      if (cur) words.push(cur);
      cur = null;
      return;
    }
    if (!cur) cur = { text: "", start: s, end: e };
    cur.text += ch;
    cur.end = e;
  });
  if (cur) words.push(cur);
  return words;
}

// Keep the written tokens and their spans. Guessing from the synthesized
// words would also replace unrelated phrases that happen to sound alike.
function pronunciation(text, said) {
  const keys = Object.keys(said).sort((a, b) => b.length - a.length);
  if (!keys.length) return { text, restore: words => words };
  for (const key of keys) {
    if (!key.trim() || typeof said[key] !== "string" || !said[key].trim()) throw new Error("voice.said needs nonempty spellings and pronunciations");
  }
  const escaped = keys.map(key => key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const match = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${escaped.join("|")})(?![\\p{L}\\p{N}_])`, "gu");
  // Attach punctuation to its word before grouping a multi-word spelling.
  const spans = [];
  let from = 0, aloud = "";
  for (const m of text.matchAll(match)) {
    if (m.index < from) continue;
    const left = text.slice(0, m.index).search(/\S*$/);
    const right = m.index + m[0].length;
    const end = right + text.slice(right).match(/^\S*/)[0].length;
    const before = text.slice(from, left);
    const written = text.slice(left, end);
    const spoken = written.replace(match, key => said[key].trim());
    spans.push({
      skip: before.match(/\S+/g)?.length ?? 0,
      tokens: written.split(/\s+/),
      count: spoken.split(/\s+/).length,
    });
    aloud += before + spoken;
    from = end;
  }
  if (!spans.length) return { text, restore: words => words };
  aloud += text.slice(from);
  return {
    text: aloud,
    restore(words) {
      if (words.length !== aloud.match(/\S+/g)?.length) throw new Error("voice.said alignment does not match spoken words");
      const aligned = [];
      let i = 0;
      for (const { skip, tokens, count } of spans) {
        aligned.push(...words.slice(i, i + skip));
        i += skip;
        const run = words.slice(i, i + count);
        if (run.length !== count) throw new Error("voice.said alignment is incomplete");
        i += count;
        const start = run[0].start, end = run.at(-1).end;
        const time = n => start + (end - start) * n / tokens.length;
        tokens.forEach((text, n) => {
          if (tokens.length === count) aligned.push({ ...run[n], text });
          else aligned.push({ text, start: time(n), end: n === tokens.length - 1 ? end : time(n + 1) });
        });
      }
      return aligned.concat(words.slice(i));
    },
  };
}

async function voice(beat, prev, next, apiKey) {
  const body = { text: beat.say, model_id: MODEL, voice_settings: SETTINGS };
  if (prev) body.previous_text = prev;
  if (next) body.next_text = next;
  let res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/with-timestamps?output_format=pcm_48000`, {
    method: "POST",
    headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok && (prev || next)) {
    // Some models refuse the neighbouring-text hints; take the line on its own.
    delete body.previous_text;
    delete body.next_text;
    res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/with-timestamps?output_format=pcm_48000`, {
      method: "POST",
      headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }
  if (!res.ok) throw new Error(`${beat.id}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

async function elevenLabsTake(beat, prev, next, apiKey, staging, take) {
  const out = await voice(beat, prev, next, apiKey);
  const pcm = join(staging, "take.pcm");
  writeFileSync(pcm, Buffer.from(out.audio_base64, "base64"));
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "s16le", "-ar", "48000", "-ac", "1", "-i", pcm, take]);
  level(take);
  return wordsFrom(out.alignment);
}

async function engine() {
  if (ENGINE === "elevenlabs") {
    const apiKey = key();
    return { settings: { model: MODEL, voice: VOICE, settings: SETTINGS, lufs: LUFS }, take: (...args) => elevenLabsTake(args[0], args[1], args[2], apiKey, args[3], args[4]) };
  }
  if (ENGINE !== "local" && ENGINE !== "none") throw new Error(`voice.engine "${ENGINE}": use "local", "elevenlabs" or "none" (captions only)`);
  const { localVoice, silentTake, wavBytes, VERSION } = await import("./tts-local.mjs");
  const options = { name: V.name ?? "af_heart", speed: V.speed ?? 1, pronounce: V.pronounce ?? {} };
  let speak;
  return {
    settings: { engine: ENGINE, ...options, lufs: LUFS, ...(ENGINE === "local" && { version: VERSION }) },
    take: async (beat, prev, next, staging, take) => {
      speak ??= ENGINE === "local" ? await localVoice(options) : (text) => silentTake(text, options);
      const { samples, words } = await speak(beat.say);
      if (ENGINE === "none") writeFileSync(take, wavBytes(samples));
      else {
        const raw = join(staging, "raw.wav");
        writeFileSync(raw, wavBytes(samples));
        execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", raw, "-ar", "48000", take]);
        level(take);
      }
      return words;
    },
  };
}

if (isMain(import.meta.url)) {
  const [slug, ...only] = process.argv.slice(2);
  const guide = script(slug);
  const { settings, take: makeTake } = await engine();
  const spoken = guide.beats.filter((b) => b.say);
  const lines = spoken.map(beat => pronunciation(beat.say, V.said ?? {}));
  for (const [i, beat] of spoken.entries()) {
    if (only.length && !only.includes(beat.id)) continue;
    const line = lines[i];
    const prev = lines[i - 1]?.text;
    const next = lines[i + 1]?.text;
    const context = ENGINE === "elevenlabs" ? { prev, next } : {};
    const hash = createHash("sha1").update(JSON.stringify({ ...settings, text: beat.say, ...context, ...(line.text !== beat.say && { aloud: line.text }) })).digest("hex").slice(0, 12);
    const meta = media(slug, "vo", `${beat.id}.json`);
    const wav = media(slug, "vo", `${beat.id}.wav`);
    const audio = existsSync(wav) ? statSync(wav) : null;
    if (existsSync(meta) && audio?.isFile() && audio.size > 0 && JSON.parse(readFileSync(meta, "utf8")).hash === hash) continue;
    const staging = mkdtempSync(join(dirname(wav), ".voice-"));
    try {
      const take = join(staging, "take.wav");
      const metadata = join(staging, "take.json");
      const words = line.restore(await makeTake({ ...beat, say: line.text }, prev, next, staging, take));
      const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", take]).toString());
      if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(`${beat.id}: invalid audio duration`);
      writeFileSync(metadata, JSON.stringify({ id: beat.id, hash, say: beat.say, seconds, words }, null, 2));
      renameSync(take, wav);
      renameSync(metadata, meta);
      console.log(`${beat.id}  ${seconds.toFixed(1)} s`);
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
}
