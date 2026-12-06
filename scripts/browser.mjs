import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CONFIG, STUDIO } from "./paths.mjs";
import { staticFile } from "./static-files.mjs";

export const SITE = process.env.GUIDES_SITE ?? CONFIG.site;
export const VIEW = { width: CONFIG.viewport?.width ?? 1440, height: CONFIG.viewport?.height ?? 810 };
export const SCALE = CONFIG.viewport?.scale ?? 2;

export function chromePath() {
  const path = chromium.executablePath();
  if (!existsSync(path)) throw new Error(`Chromium executable missing: ${path}. Run: pnpm exec playwright-core install chromium`);
  return path;
}

async function sessionCookies(host) {
  const port = CONFIG.session?.cdpPort ?? 9222;
  let chrome;
  try {
    chrome = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  } catch {
    throw new Error(`No Chrome with a debugging port on ${port}. Run: pnpm chrome, then sign in to ${host} in that window.`);
  }
  const cookies = (await chrome.contexts()[0].cookies()).filter((c) => c.domain.replace(/^\./, "") === host);
  await chrome.close(); // disconnects only; your Chrome keeps running
  if (!cookies.length) throw new Error(`That Chrome profile has no ${host} session. Sign in to the app there first.`);
  return cookies;
}

export async function openSite() {
  const from = CONFIG.session?.from ?? "none";
  let cookies = [];
  if (from === "chrome") {
    const local = new URL(SITE).hostname === "localhost";
    const host = CONFIG.session.host ?? new URL(CONFIG.site).hostname;
    cookies = (await sessionCookies(host)).map((c) => (local ? { name: c.name, value: c.value, domain: "localhost", path: "/", httpOnly: c.httpOnly, secure: false, sameSite: "Lax" } : c));
  }
  const browser = await chromium.launch({ executablePath: chromePath(), headless: true, args: ["--hide-scrollbars", "--force-color-profile=srgb"] });
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: SCALE, colorScheme: "light", timezoneId: CONFIG.timezone ?? "America/New_York", locale: "en-US" });
  if (cookies.length) await context.addCookies(cookies);
  if (CONFIG.serveDir) {
    const root = join(STUDIO, CONFIG.serveDir);
    await context.route(`${new URL(SITE).origin}/**`, async (route) => {
      return route.fulfill(await staticFile(root, route.request().url()));
    });
  }
  const page = await context.newPage();
  return { browser, context, page };
}
