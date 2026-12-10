import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { activePortEndpoint, activePortFile, chromePath } from "./browser.mjs";
import { CONFIG, DEMO, MEDIA, STUDIO } from "./paths.mjs";

const results = [];
const check = async (name, fn) => {
  try {
    const detail = await fn();
    results.push([true, name, detail ?? ""]);
  } catch (e) {
    results.push([false, name, e.message]);
  }
};
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  if (r.error || r.status !== 0) throw new Error((r.stderr || r.error?.message || "failed").trim().split("\n")[0]);
  return (r.stdout || r.stderr).trim().split("\n")[0];
};

await check("Node 20 or newer", () => {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 20) throw new Error(`Node ${process.versions.node}. Install Node 20+ from nodejs.org.`);
  return `Node ${process.versions.node}`;
});
await check("ffmpeg and ffprobe", () => {
  run("ffprobe", ["-version"]);
  return run("ffmpeg", ["-version"]).replace(/ Copyright.*/, "");
});
await check("FFmpeg edit step", () => {
  run("python3", ["-c", "import sys; sys.path.insert(0, sys.argv[1]); from ffmpeg_build import preflight; preflight()", join(STUDIO, "scripts")]);
  return "Python 3 and the filters it uses";
});
await check("Chromium for filming", async () => {
  const executablePath = chromePath();
  const browser = await chromium.launch({ executablePath, headless: true, timeout: 10000 });
  await browser.close();
  return `${executablePath} (headless launch OK)`;
});
await check("Project dependencies", () => {
  if (!existsSync(join(STUDIO, "node_modules", "remotion"))) throw new Error("Run: npx --yes pnpm@10.33.2 install --frozen-lockfile");
  return "installed";
});
await check("guides.config.json", () => `${CONFIG.product} · ${CONFIG.site}`);
const engine = CONFIG.voice?.engine ?? (CONFIG.voice?.id ? "elevenlabs" : "local");
if (engine === "local") {
  await check("Local voice", async () => {
    await import("onnxruntime-node");
    const { cacheDir, FILES } = await import("./tts-local.mjs");
    const name = CONFIG.voice?.name ?? "af_heart";
    if (!FILES[`voices/${name}.bin`]) throw new Error(`Unknown voice.name "${name}"`);
    return `${name} · ${existsSync(join(cacheDir(), "onnx", "model.onnx")) ? "model cached" : "the model (about 330 MB) downloads on first use"}`;
  });
} else if (engine === "none") {
  await check("Voice", () => "captions only, no narration audio");
} else {
  await check("ElevenLabs key", async () => {
    const name = CONFIG.voice?.keyEnv ?? "ELEVENLABS_API_KEY";
    const key = process.env[name];
    if (!key) throw new Error(`Provide ${name} in the process environment or an existing .env next to guides.config.json. Get a key at elevenlabs.io/app/settings/api-keys.`);
    const res = await fetch(`https://api.elevenlabs.io/v1/voices/${CONFIG.voice.id}`, { headers: { "xi-api-key": key } });
    if (res.status === 401) throw new Error("ElevenLabs rejected the key. Check it, and that it can use Text to Speech and Voices.");
    if (!res.ok) throw new Error(`Voice ${CONFIG.voice.id}: ${res.status}. Check voice.id in the config.`);
    const v = await res.json();
    return `voice "${v.name}" · model ${CONFIG.voice.model ?? "eleven_v4"}`;
  });
}
await check("Media folder", () => {
  return MEDIA;
});
await check("Music bed", () => {
  if (!CONFIG.music) return "none (config has no music)";
  const f = join(MEDIA, CONFIG.music.file);
  if (!existsSync(f)) throw new Error(`${f} not found. Run: npm run music (or put your own track there).`);
  return CONFIG.music.file;
});
if (process.argv.includes("--resolve")) await check("DaVinci Resolve Studio scripting", () => {
  const py = `
import sys, os
sys.path.append("/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting/Modules")
sys.path.append(os.path.expandvars("%PROGRAMDATA%/Blackmagic Design/DaVinci Resolve/Support/Developer/Scripting/Modules"))
sys.path.append("/opt/resolve/Developer/Scripting/Modules")
import DaVinciResolveScript as d
r = d.scriptapp("Resolve")
print(r.GetProductName() + " " + r.GetVersionString() if r else "NOT_RUNNING")`;
  const out = run("python3", ["-c", py]);
  if (out === "NOT_RUNNING") throw new Error("Resolve isn't reachable. Open DaVinci Resolve Studio and set Preferences > System > General > External scripting using: Local.");
  if (!/Studio/i.test(out)) throw new Error(`${out}: external scripting needs DaVinci Resolve Studio (the paid version).`);
  return out;
});
if ((CONFIG.session?.from ?? "none") === "chrome") {
  await check("Signed-in Chrome", async () => {
    const port = CONFIG.session.cdpPort ?? 9222;
    if (!process.env.CHROME_DEVTOOLS_ACTIVE_PORT_FILE && (await fetch(`http://127.0.0.1:${port}/json/version`).catch(() => null))?.ok) return `Chrome on port ${port}`;
    const file = activePortFile();
    if (existsSync(file)) return `${activePortEndpoint(file)} (from ${file})`;
    throw new Error(`No Chrome on port ${port} or in ${file}. Run: npm run chrome, then sign in to your app there.`);
  });
}

for (const [ok, name, detail] of results) console.log(`${ok ? "✓" : "✗"} ${name}${detail ? `  ${detail}` : ""}`);
const failed = results.filter((r) => !r[0]).length;
console.log(failed ? `\n${failed} to fix. Fix the ✗ lines, then run npm run doctor again.` : `\nReady. Next: npm run ${DEMO ? "first-video" : "make <page>"}`);
process.exit(failed ? 1 : 0);
