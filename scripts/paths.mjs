import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function isMain(moduleUrl) {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const file = fileURLToPath(moduleUrl);
  if (entry === file) return true;
  try {
    return realpathSync(entry) === realpathSync(file);
  } catch {
    return false;
  }
}

export const STUDIO = join(dirname(fileURLToPath(import.meta.url)), "..");
const configPath = join(STUDIO, "guides.config.json");
if (!existsSync(configPath)) throw new Error(`No ${configPath}. Copy guides.config.example.json to guides.config.json and fill it in.`);
export const CONFIG = JSON.parse(readFileSync(configPath, "utf8"));

const envPath = join(STUDIO, ".env");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const home = (p) => p.replace(/^~(?=\/)/, process.env.HOME);

export const DEMO = !!CONFIG.serveDir && resolve(join(STUDIO, CONFIG.serveDir)) === resolve(STUDIO, "demo-app");

export const CONTENT = join(STUDIO, "content");
export const MEDIA = home(process.env.GUIDES_MEDIA ?? CONFIG.media);

export const media = (...parts) => {
  const p = join(MEDIA, ...parts);
  mkdirSync(dirname(p), { recursive: true });
  return p;
};

export const script = (slug) => JSON.parse(readFileSync(join(CONTENT, `${slug}.json`), "utf8"));

export const FPS = 30;
