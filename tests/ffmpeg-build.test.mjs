import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("the FFmpeg edit step cuts a real video and checks it", () => {
  const r = spawnSync("python3", [fileURLToPath(new URL("ffmpeg-build-fixture.py", import.meta.url))], { encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
});

test("a fresh machine gets the pinned package manager and no surprise build scripts", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const workspace = await readFile(new URL("../pnpm-workspace.yaml", import.meta.url), "utf8");
  const config = JSON.parse(await readFile(new URL("../guides.config.example.json", import.meta.url), "utf8"));
  assert.match(pkg.packageManager, /^pnpm@10\./);
  assert.equal(pkg.pnpm, undefined);
  assert.match(workspace, /onnxruntime-node: false/);
  assert.equal(config.voice.engine, "local");
  assert.equal(config.music, null);
  assert.equal(config.publish, undefined);
});

test("every Remotion package is locked to one version", async () => {
  const lock = await readFile(new URL("../pnpm-lock.yaml", import.meta.url), "utf8");
  const versions = new Set([...lock.matchAll(/^  '?(?:remotion|@remotion\/[a-z0-9-]+)@(\d+\.\d+\.\d+)/gm)].map((m) => m[1]));
  assert.deepEqual([...versions], ["4.0.551"]);
});
