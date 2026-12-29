import { chromium } from "playwright-core";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { CONFIG, STUDIO } from "./paths.mjs";
import { staticFile } from "./static-files.mjs";

export const SITE = process.env.GUIDES_SITE ?? CONFIG.site;
export const VIEW = { width: CONFIG.viewport?.width ?? 1440, height: CONFIG.viewport?.height ?? 810 };
export const SCALE = CONFIG.viewport?.scale ?? 2;

export function chromePath() {
  // Behind the runner's wall the browser starts as another user, through a program that sets that up, so a page that
  // breaks out of it still cannot read this process's keys (ops/runner-wall/browser-user.sh in patchreel-site).
  const path = process.env.PATCHREEL_BROWSER ?? chromium.executablePath();
  if (!existsSync(path)) throw new Error(`Chromium executable missing: ${path}. Run: npx playwright-core install chromium`);
  return path;
}

export function activePortFile(env = process.env, platform = process.platform, home = homedir()) {
  if (env.CHROME_DEVTOOLS_ACTIVE_PORT_FILE) return env.CHROME_DEVTOOLS_ACTIVE_PORT_FILE;
  const profile = platform === "darwin" ? "Library/Application Support/Google/Chrome" : ".config/google-chrome";
  return join(home, profile, "DevToolsActivePort");
}

export function activePortEndpoint(file) {
  const [port, path] = readFileSync(file, "utf8").trim().split(/\r?\n/);
  if (!port || !path) throw new Error(`${file} does not name a debugging port`);
  return `ws://127.0.0.1:${port}${path}`;
}

async function sessionCookies(host) {
  const port = CONFIG.session?.cdpPort ?? 9222;
  let chrome;
  try {
    const byFile = () => chromium.connectOverCDP(activePortEndpoint(activePortFile()));
    chrome = process.env.CHROME_DEVTOOLS_ACTIVE_PORT_FILE
      ? await byFile()
      : await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(byFile);
  } catch {
    throw new Error(`No Chrome on port ${port} or in ${activePortFile()}. Run: npm run chrome (or turn on chrome://inspect/#remote-debugging), then sign in to ${host}.`);
  }
  const cookies = (await chrome.contexts()[0].cookies()).filter((c) => c.domain.replace(/^\./, "") === host);
  await chrome.close(); // disconnects only; your Chrome keeps running
  if (!cookies.length) throw new Error(`That Chrome profile has no ${host} session. Sign in to the app there first.`);
  return cookies;
}

// Runs in the page. A cookie question covers part of every shot and is not part of any guide: it is hidden,
// never answered, so nothing is agreed to on anyone's behalf.
export function hideConsent() {
  const hide = () => {
    for (const button of document.querySelectorAll("button, [role=button]")) {
      if (!/accept|reject|agree|allow|got it/i.test(button.textContent)) continue;
      let box = null;
      for (let node = button.parentElement; node && node !== document.body && node.textContent.length < 700; node = node.parentElement) {
        const floats = ["fixed", "sticky"].includes(getComputedStyle(node).position) || /dialog/.test(node.getAttribute("role") ?? "");
        if (floats && /\bcookies?\b/i.test(node.textContent)) box = node;
      }
      box?.style.setProperty("display", "none", "important");
    }
  };
  new MutationObserver(hide).observe(document, { subtree: true, childList: true });
  document.addEventListener("DOMContentLoaded", hide);
}

export function blockedSites(hosts = []) {
  if (!Array.isArray(hosts)) throw new Error("stayOff must be a list of hostnames");
  const names = hosts.map(host => {
    if (typeof host !== "string" || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.?$/i.test(host)) {
      throw new Error("stayOff entries must be hostnames without a protocol, port or path");
    }
    return new URL(`https://${host}`).hostname.replace(/\.$/, "");
  });
  const matches = url => {
    const name = url.hostname.replace(/\.$/, "");
    return names.some(host => name === host || name.endsWith(`.${host}`));
  };
  // Playwright routes cover the first URL of a redirect chain. Also stop
  // Chromium resolving the excluded hosts on subsequent hops.
  const rules = names.flatMap(host => [`MAP ${host} ~NOTFOUND`, `MAP *.${host} ~NOTFOUND`]);
  return { matches, args: rules.length ? [`--host-resolver-rules=${rules.join(",")}`] : [] };
}

export async function openSite() {
  const blocked = blockedSites(CONFIG.stayOff);
  const from = CONFIG.session?.from ?? "none";
  let cookies = [];
  if (from === "chrome") {
    const local = new URL(SITE).hostname === "localhost";
    const host = CONFIG.session.host ?? new URL(CONFIG.site).hostname;
    cookies = (await sessionCookies(host)).map((c) => (local ? { name: c.name, value: c.value, domain: "localhost", path: "/", httpOnly: c.httpOnly, secure: false, sameSite: "Lax" } : c));
  }
  // Without the forced scale the screencast sends frames at the CSS size, and the film is an enlargement of them.
  const browser = await chromium.launch({ executablePath: chromePath(), headless: true, args: [...blocked.args, "--hide-scrollbars", "--force-color-profile=srgb", "--font-render-hinting=none", `--force-device-scale-factor=${SCALE}`] });
  // `session.from: "storage"` signs in from a saved Playwright storage state (a demo user's cookies and local storage).
  const storageState = from === "storage" ? CONFIG.session.file : undefined;
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: SCALE, colorScheme: CONFIG.colorScheme ?? "light", timezoneId: CONFIG.timezone ?? "America/New_York", locale: "en-US", storageState, ...(blocked.args.length && { serviceWorkers: "block" }) });
  if (cookies.length) await context.addCookies(cookies);
  // A local copy of a customer's app is filmed with no way out, so nothing on it can reach a third party.
  if (CONFIG.localOnly) await context.route((url) => !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && url.protocol.startsWith("http"), (route) => route.abort());
  // A page with `scroll-behavior: smooth` is still moving when an element's box is read, so clicks miss and `top` does not scroll.
  await context.addInitScript(() => {
    // Through a stylesheet object, not the page's elements: an edit to <html> before the app's own script runs looks
    // to the app like a fault of its own.
    const sheet = new CSSStyleSheet();
    // The second rule keeps a development server's own badge out of the picture.
    sheet.replaceSync("*{scroll-behavior:auto!important} nextjs-portal{display:none!important}");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
  if (CONFIG.serveDir) {
    const root = join(STUDIO, CONFIG.serveDir);
    await context.route(`${new URL(SITE).origin}/**`, async (route) => {
      return route.fulfill(await staticFile(root, route.request().url()));
    });
  }
  if (blocked.args.length) {
    await context.route(blocked.matches, route => route.abort("aborted"));
    await context.routeWebSocket(blocked.matches, socket => socket.close());
  }
  await context.addInitScript(hideConsent);
  const page = await context.newPage();
  return { browser, context, page };
}
