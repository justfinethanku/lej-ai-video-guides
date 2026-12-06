import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG, CONTENT, media, script, STUDIO } from "./paths.mjs";
import { stillTime, verifyRender } from "./publish-plan.mjs";
import { uploadResumable } from "./resumable-upload.mjs";
import { webVtt } from "./captions.mjs";

const P = CONFIG.publish ?? { type: "folder" };
const SUPABASE = P.type === "supabase";
const BUCKET = P.bucket ?? "guides";
const TABLE = P.table ?? "guides";
let BASE = "";
let auth = {};
if (SUPABASE) {
  const envFile = join(STUDIO, P.envFile ?? "../.env.local");
  if (!existsSync(envFile)) throw new Error(`publish.envFile ${envFile} not found`);
  const env = Object.fromEntries(
    readFileSync(envFile, "utf8")
      .split("\n")
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "").trim()]),
  );
  BASE = env.SUPABASE_URL;
  const KEY = env.SUPABASE_SERVICE_ROLE_KEY;
  auth = { apikey: KEY, Authorization: `Bearer ${KEY}` };
}

async function upload(path, file, type) {
  const size = statSync(file).size;
  if (!SUPABASE) {
    copyFileSync(file, media(path.split("/")[0], "site", ...path.split("/").slice(1)));
    console.log(`  ${path}  ${(size / 1e6).toFixed(1)} MB (folder)`);
    return;
  }
  if (size > 20e6) {
    await uploadResumable(path, file, type, { base: BASE, bucket: BUCKET, auth });
    console.log(`  ${path}  ${(size / 1e6).toFixed(1)} MB (resumable)`);
    return;
  }
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${BASE}/storage/v1/object/${BUCKET}/${path}`, {
        method: "POST",
        headers: { ...auth, "Content-Type": type, "x-upsert": "true", "cache-control": "max-age=3600" },
        body: readFileSync(file),
        duplex: "half",
      });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
      break;
    } catch (e) {
      if (attempt >= 4) throw new Error(`upload ${path} (${(size / 1e6).toFixed(1)} MB): ${e.message}`);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  console.log(`  ${path}  ${(size / 1e6).toFixed(1)} MB`);
}

const ff = (...args) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args]);

const [slug, v] = process.argv.slice(2);
const version = Number(v);
const guide = script(slug);
const plan = JSON.parse(readFileSync(media(slug, "renders", `${slug}-guide-v${version}.plan.json`), "utf8"));
const render = media(slug, "renders", `${slug}-guide-v${version}.mp4`);
await verifyRender(plan, render, version);
const legacyNarration = plan.beats.every(beat => !Object.hasOwn(beat, "narration"));
const captions = legacyNarration ? null : webVtt(plan);
if (legacyNarration) console.warn("Legacy edit plan: publishing without captions; build a new cut version to include aligned narration.");
let manifest;
if (plan.beats.some((beat) => !beat.publish)) {
  console.warn("Legacy edit plan: still selection uses the current graphics manifest. Rebuild the cut with a new version to snapshot its metadata.");
  manifest = JSON.parse(readFileSync(media(slug, "graphics", "manifest.json"), "utf8"));
}
const beatAt = Object.fromEntries(plan.beats.map((b) => [b.id, b]));
const dir = `${slug}/v${version}`;
const out = (name) => media(slug, "publish", `v${version}`, name);
const captionName = `${slug}-guide-v${version}.vtt`;
if (captions !== null) writeFileSync(out(captionName), captions);

let body = readFileSync(join(CONTENT, `${slug}.md`), "utf8");
const refs = [...body.matchAll(/\]\((shot|loop):([a-z0-9]+)\)/g)].map((m) => ({ kind: m[1], beat: m[2] }));
for (const { kind, beat } of refs) {
  const b = beatAt[beat];
  if (!b) throw new Error(`${slug}.md refers to ${kind}:${beat}, which is not a beat in the video`);
  if (kind === "shot") {
    const t = stillTime(b, b.publish ?? manifest?.[beat] ?? {});
    const file = out(`${beat}-shot.jpg`);
    ff("-ss", t.toFixed(2), "-i", render, "-frames:v", "1", "-vf", "scale=1600:-2", "-q:v", "3", file);
    await upload(`${dir}/${beat}-shot.jpg`, file, "image/jpeg");
    body = body.replaceAll(`(shot:${beat})`, `(asset:${dir}/${beat}-shot.jpg)`);
  } else {
    const file = out(`${beat}-loop.mp4`);
    ff("-ss", (b.start + 0.2).toFixed(2), "-t", Math.max(1, b.length - 0.5).toFixed(2), "-i", render, "-an", "-vf", "scale=1280:-2", "-c:v", "libx264", "-preset", "slow", "-crf", "27", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file);
    await upload(`${dir}/${beat}-loop.mp4`, file, "video/mp4");
    body = body.replaceAll(`(loop:${beat})`, `(asset:${dir}/${beat}-loop.mp4)`);
  }
}

const poster = out("poster.jpg");
ff("-ss", "3", "-i", render, "-frames:v", "1", "-vf", "scale=1920:-2", "-q:v", "2", poster);
await upload(`${dir}/poster.jpg`, poster, "image/jpeg");
await upload(`${dir}/${slug}-guide-v${version}.mp4`, render, "video/mp4");
if (captions !== null) await upload(`${dir}/${captionName}`, out(captionName), "text/vtt; charset=utf-8");

const row = {
  slug,
  position: guide.position,
  title: guide.title,
  summary: guide.summary,
  video_path: `${dir}/${slug}-guide-v${version}.mp4`,
  captions_path: captions !== null ? `${dir}/${captionName}` : null,
  poster_path: `${dir}/poster.jpg`,
  video_seconds: Math.round(plan.seconds),
  body_md: body,
  as_of: guide.asOf,
  version,
  hidden: false,
  updated_by: P.updatedBy ?? "guides studio publish.mjs",
  updated_at: new Date().toISOString(),
};
if (SUPABASE) {
  const res = await fetch(`${BASE}/rest/v1/${TABLE}?on_conflict=slug`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`${TABLE} row: ${res.status} ${await res.text()}`);
} else {
  writeFileSync(media(slug, "site", `v${version}`, "guide.json"), JSON.stringify(row, null, 2));
  writeFileSync(media(slug, "site", `v${version}`, "body.md"), body);
}
console.log(`${slug} v${version} published (${P.type}): ${refs.length} pictures and clips, ${Math.round(plan.seconds)} s of video`);
