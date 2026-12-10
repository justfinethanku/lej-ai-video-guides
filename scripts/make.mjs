import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const studio = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const demoOnly = args[0] === "--demo";
const [slug, ...rest] = demoOnly ? ["requests", ...args.slice(1)] : args;
if (!slug) {
  console.error("Which page? npm run make -- <page> (the demo: npm run first-video)");
  process.exit(2);
}
const config = join(studio, "guides.config.json");
if (!existsSync(config)) {
  copyFileSync(join(studio, "guides.config.example.json"), config);
  console.log("Created guides.config.json from the example (the bundled demo app).");
}
const { CONFIG, DEMO } = await import("./paths.mjs");
if (demoOnly && !DEMO) {
  console.error("first-video only films the bundled demo app, and guides.config.json points somewhere else: the demo script would press its buttons on your app.\nFor your app: npm run make <page>. For the demo again: move guides.config.json aside.");
  process.exit(2);
}
const run = (cmd, args, name, tries = 1) => {
  console.log(`\n== ${name}`);
  const started = Date.now();
  let r = spawnSync(cmd, args, { cwd: studio, stdio: "inherit" });
  for (let n = 1; n < tries && (r.error || r.status !== 0); n++) {
    console.warn(`${name} failed; trying once more.`);
    r = spawnSync(cmd, args, { cwd: studio, stdio: "inherit" });
  }
  if (r.error || r.status !== 0) {
    console.error(`\n${name} failed${r.error ? `: ${r.error.message}` : ""}.`);
    process.exit(r.status || 1);
  }
  console.log(`${name}: ${Math.round((Date.now() - started) / 1000)} s`);
};
const node = (script, args, tries) => run(process.execPath, [join("scripts", script), ...args], script.replace(".mjs", ""), tries);

node("voice.mjs", [slug]);
node("capture.mjs", [slug], DEMO ? 2 : 1);
node("graphics.mjs", [slug]);
run("python3", [join("scripts", "ffmpeg_build.py"), slug, ...rest], "edit");

if (CONFIG.publish?.type === "supabase") console.log("\nNot uploaded. To publish: npm run publish -- <page> <version>");
