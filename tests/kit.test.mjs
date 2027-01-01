import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { concatFile, filmEach, stuckSlides } from "../scripts/filming.mjs";
import { frameInput } from "../scripts/pictures.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const example = JSON.parse(await readFile(join(ROOT, "guides.config.example.json"), "utf8"));

async function temp(t, prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function kit(t, config, { capture = 0, env = "" } = {}) {
  const dir = await temp(t, "guides-make-");
  await mkdir(join(dir, "scripts"));
  for (const file of ["make.mjs", "paths.mjs"]) await copyFile(join(ROOT, "scripts", file), join(dir, "scripts", file));
  const log = join(dir, "steps.log");
  const step = (name, code = 0) => writeFile(join(dir, "scripts", `${name}.mjs`), `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(log)}, "${name}\\n");
process.exit(${code});
`);
  await step("voice");
  await step("capture", capture);
  await step("graphics");
  await writeFile(join(dir, "scripts/ffmpeg_build.py"), `import os\nopen(${JSON.stringify(log)}, "a").write("edit " + os.environ.get("GUIDES_MEDIA", "-") + "\\n")\n`);
  await writeFile(join(dir, "guides.config.json"), JSON.stringify(config));
  if (env) await writeFile(join(dir, ".env"), env);
  const clean = { ...process.env };
  delete clean.GUIDES_MEDIA;
  const run = (...args) => spawnSync(process.execPath, [join(dir, "scripts/make.mjs"), ...args], { env: clean, encoding: "utf8", timeout: 30000 });
  const steps = async () => (await readFile(log, "utf8").catch(() => "")).split("\n").filter(Boolean);
  return { run, steps };
}

const own = { ...example, site: "https://app.example.com", serveDir: undefined };

test("a failed filming run is never replayed on a real app", async (t) => {
  for (const config of [own, { ...own, serveDir: "my-static-app" }]) {
    const k = await kit(t, config, { capture: 1 });
    assert.equal(k.run("requests").status, 1);
    assert.deepEqual(await k.steps(), ["voice", "capture"]);
  }
  const demo = await kit(t, example, { capture: 1 });
  assert.equal(demo.run("requests").status, 1);
  assert.deepEqual(await demo.steps(), ["voice", "capture", "capture"]);
});

test("first-video runs only against the bundled demo", async (t) => {
  const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.scripts["first-video"], "node scripts/make.mjs --demo");
  const real = await kit(t, own);
  const refused = real.run("--demo");
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /npm run make <page>/);
  assert.deepEqual(await real.steps(), []);
  const demo = await kit(t, example);
  assert.equal(demo.run("--demo").status, 0);
  assert.deepEqual(await demo.steps(), ["voice", "capture", "graphics", "edit -"]);
});

test("the edit step of make sees GUIDES_MEDIA from .env", async (t) => {
  const k = await kit(t, example, { env: 'GUIDES_MEDIA="/somewhere else"\n' });
  assert.equal(k.run("requests").status, 0);
  assert.equal((await k.steps()).at(-1), "edit /somewhere else");
});

test("the FFmpeg edit step alone sees it too", async (t) => {
  const dir = await temp(t, "guides-env-");
  await writeFile(join(dir, ".env"), "GUIDES_MEDIA='/from dotenv'\n");
  const code = "import sys, ffmpeg_build as f; print(f.media_root({'media': '/from config'}, sys.argv[1], {})); print(f.media_root({'media': '/from config'}, sys.argv[1], {'GUIDES_MEDIA': '/from shell'}))";
  const out = execFileSync("python3", ["-B", "-c", code, dir], { env: { ...process.env, PYTHONPATH: join(ROOT, "scripts") }, encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["/from dotenv", "/from shell"]);
});

test("a beat that misses its deadline stops the filming before another beat starts", async () => {
  const seen = [];
  const beats = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const ok = await filmEach(beats, {
    film: async (beat) => {
      seen.push(beat.id);
      if (beat.id === "a") throw new Error("missed selector");
      return new Promise(() => {});
    },
    failed: async (beat) => seen.push(`failed ${beat.id}`),
    close: async () => seen.push("closed"),
  }, 20);
  assert.equal(ok, false);
  assert.deepEqual(seen, ["a", "failed a", "b", "closed"]);
});

test("FFmpeg can read frames from a folder with an apostrophe in its name", async (t) => {
  const dir = join(await temp(t, "guides-list-"), "Sam's videos");
  await mkdir(dir);
  const frame = join(dir, "00000.jpg");
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=s=64x64", "-frames:v", "1", frame]);
  await writeFile(join(dir, "list.txt"), `${concatFile(frame)}\nduration 0.1000\n`);
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "list.txt"), "-f", "null", "-"]);
});

test("a scroll filmed at 60 pictures a second has no repeated frame at 30", async (t) => {
  const dir = await temp(t, "guides-scroll-");
  const pictures = 60;
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=60", "-frames:v", String(pictures), join(dir, "%05d.jpg")]);
  const list = Array.from({ length: pictures }, (_, i) => `${concatFile(join(dir, `${String(i + 1).padStart(5, "0")}.jpg`))}\nduration ${(1 / 60).toFixed(4)}\n`);
  await writeFile(join(dir, "list.txt"), list.join(""));
  const out = execFileSync("ffmpeg", ["-loglevel", "error", ...frameInput(join(dir, "list.txt")), "-vf", "fps=30", "-f", "framemd5", "-"], { encoding: "utf8" });
  const hashes = out.split("\n").filter((line) => line && !line.startsWith("#")).map((line) => line.split(",").at(-1).trim());
  assert.ok(hashes.length >= 30 && hashes.length <= 31, `${hashes.length} frames`);
  assert.equal(new Set(hashes).size, hashes.length);
});

test("a slide that stood still while it should move is named, and a smooth or unmoved one is not", () => {
  const every = (rate) => Array.from({ length: 100 }, (_, i) => 99 + i / rate);
  const slide = { from: 100, seconds: 0.8, moved: 900 };
  const found = (times, change) => stuckSlides(times, [{ ...slide, ...change }]).map(({ still }) => +still.toFixed(2));
  assert.deepEqual(found(every(60)), []);
  assert.deepEqual(found(every(30)), []);
  assert.deepEqual(found(every(10)), [0.1]);
  assert.deepEqual(found([]), [0.4]);
  assert.deepEqual(found(every(60).filter((t) => t < 100.3 || t > 100.5)), [0.23]);
  assert.deepEqual(found([], { moved: 0 }), []);
});

test("the comment ratchet still runs when called through a symlinked folder", async (t) => {
  const dir = await temp(t, "guides-link-");
  const real = join(dir, "real");
  await mkdir(join(real, "scripts"), { recursive: true });
  await copyFile(join(ROOT, "scripts/comment-ratchet.mjs"), join(real, "scripts/comment-ratchet.mjs"));
  await writeFile(join(real, ".comment-ratchet.json"), '{"files":{}}');
  await writeFile(join(real, "new.mjs"), "// a comment over budget\n");
  await symlink(real, join(dir, "link"), "junction");
  const r = spawnSync(process.execPath, [join(dir, "link/scripts/comment-ratchet.mjs")], { encoding: "utf8", timeout: 30000 });
  assert.equal(r.status, 1, r.stderr);
});

async function markdown(dir = ROOT) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory() && !["node_modules", ".git"].includes(entry.name)) found.push(...await markdown(path));
    else if (entry.name.endsWith(".md")) found.push(path);
  }
  return found;
}

test("documented commands pass their flags through npm and use npm", async () => {
  for (const file of await markdown()) {
    const text = await readFile(file, "utf8");
    assert.doesNotMatch(text, /pnpm test/, relative(ROOT, file));
    for (const [command, args] of text.matchAll(/npm run [\w:-]+([^`\n#]*)/g)) {
      const words = args.trim().split(/\s+/);
      const flag = words.findIndex((w) => w.startsWith("--") && w !== "--");
      assert.ok(flag < 0 || words.slice(0, flag).includes("--"), `${relative(ROOT, file)}: npm would swallow the flag in "${command.trim()}"`);
    }
  }
});

test("the stranger's path keeps running on main, and the example leaves the cookie host to the site", async () => {
  const workflow = await readFile(join(ROOT, ".github/workflows/stranger-install.yml"), "utf8");
  assert.match(workflow, /branches: \[main, lab\/stranger-install\]/);
  assert.equal(example.session.host, undefined);
});
