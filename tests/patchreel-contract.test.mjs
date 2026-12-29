import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkJpeg, checkPng, frameInput, NotAPicture } from "../scripts/pictures.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("Patchreel's runner can name the filming browser", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "guides-patchreel-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "scripts"));
  for (const file of ["browser.mjs", "paths.mjs", "static-files.mjs"]) {
    await copyFile(new URL(`../scripts/${file}`, import.meta.url), join(dir, "scripts", file));
  }
  await symlink(fileURLToPath(new URL("../node_modules", import.meta.url)), join(dir, "node_modules"), "junction");
  await writeFile(join(dir, "guides.config.json"), JSON.stringify({ media: dir }));
  const launcher = join(dir, "launcher");
  await writeFile(launcher, "");
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", 'import { chromePath } from "./scripts/browser.mjs"; console.log(chromePath())'], { cwd: dir, env: { ...process.env, PATCHREEL_BROWSER: launcher }, encoding: "utf8", timeout: 20000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), launcher);
});

test("Patchreel's runner can name the drawing browser at every place one starts", async () => {
  const graphics = await read("scripts/graphics.mjs");
  const titles = await read("scripts/titles.mjs");
  for (const source of [graphics, titles]) assert.match(source, /const browserExecutable = process\.env\.PATCHREEL_RENDER_BROWSER \|\| undefined;/);
  const calls = graphics.split("\n").filter((line) => line.includes("timeoutInMilliseconds: WAIT"));
  assert.ok(calls.length >= 4);
  for (const call of calls) assert.match(call, /browserExecutable/);
  assert.match(titles, /openBrowser\("chrome", \{ browserExecutable \}\)/);
});

test("only a JPEG passes as a frame and only a PNG as a still", () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x20, 0x01, 0x01, 0x11, 0x00, 0xff, 0xda, 0x00, 0x02]), Buffer.alloc(120), Buffer.from([0xff, 0xd9])]);
  const png = Buffer.alloc(57);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  png.writeUInt32BE(13, 8);
  png.write("IHDR", 12, "latin1");
  png.writeUInt32BE(32, 16);
  png.writeUInt32BE(16, 20);
  Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]).copy(png, 45);
  assert.deepEqual(checkJpeg(jpeg), { width: 32, height: 16 });
  assert.deepEqual(checkPng(png), { width: 32, height: 16 });
  assert.throws(() => checkJpeg(png), NotAPicture);
  assert.throws(() => checkPng(jpeg), NotAPicture);
  assert.throws(() => checkJpeg(Buffer.from("ffconcat version 1.0\nfile 'x'\n".padEnd(200))), NotAPicture);
});

test("filming checks each picture before it is written and tells ffmpeg what to read", async () => {
  assert.deepEqual(frameInput("list.txt"), ["-xerror", "-protocol_whitelist", "file", "-format_whitelist", "concat,image2,jpeg_pipe", "-codec_whitelist", "mjpeg", "-f", "concat", "-safe", "0", "-c:v", "mjpeg", "-i", "list.txt"]);
  const capture = await read("scripts/capture.mjs");
  assert.match(capture, /checkJpeg\(picture, [^\n]*\n\s+writeFileSync\(file, picture\);/);
  assert.match(capture, /checkPng\(picture, [^\n]*\n\s+writeFileSync\(path, picture\);/);
  assert.match(capture, /execFileSync\("ffmpeg", \["-loglevel", "error", "-y", \.\.\.frameInput\(listFile\), "-vf"/);
  assert.match(capture, /\.\.\.frameInput\(listFile\), \.\.\.filters/);
  assert.match(capture, /if \(e instanceof NotAPicture\) \{[\s\S]*?process\.exit\(1\);/);
});
