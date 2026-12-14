import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "Fleet2 Drive1 #100% café-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp(new URL("../scripts", import.meta.url), join(dir, "scripts"), { recursive: true });
  await writeFile(join(dir, "guides.config.json"), JSON.stringify({ media: dir, voice: {} }));
  for (const [name, exports] of [
    ["playwright-core", "export const chromium = {};"],
    ["@remotion/bundler", "export const bundle = null;"],
    ["@remotion/renderer", "export const renderMedia = null, renderStill = null, selectComposition = null;"],
  ]) {
    const pkg = join(dir, "node_modules", name);
    await mkdir(pkg, { recursive: true });
    await writeFile(join(pkg, "package.json"), '{"exports":"./index.mjs"}');
    await writeFile(join(pkg, "index.mjs"), exports);
  }
  const run = (...args) => spawnSync(process.execPath, args, { cwd: dir, env: {}, encoding: "utf8", timeout: 10000 });
  return { dir, run };
}

for (const name of ["voice", "graphics", "capture"]) {
  test(`${name} runs from a path with spaces and URL escapes, including through a symlink`, async (t) => {
    const { dir, run } = await fixture(t);
    const script = `scripts/${name}.mjs`;
    await symlink(script, join(dir, "link.mjs"));
    for (const entry of [script, "link.mjs"]) {
      const result = run(entry, "missing-guide");
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /ENOENT.*content\/missing-guide\.json/);
    }
  });

  test(`${name} stays idle on import with a missing or unrelated entry path`, async (t) => {
    const { run } = await fixture(t);
    for (const args of [[], ["scripts/paths.mjs"], ["absent.mjs"]]) {
      const result = run("--input-type=module", "-e", `import "./scripts/${name}.mjs"`, ...args);
      assert.equal(result.status, 0, result.stderr);
    }
  });
}
