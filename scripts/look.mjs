import { openSite, SITE } from "./browser.mjs";
const { browser, page } = await openSite();
try {
  for (const path of process.argv.slice(2)) {
    await page.goto(SITE + path, { waitUntil: "domcontentloaded" }).catch(() => {});
    await page.waitForTimeout(3500);
    const name = path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home";
    await page.screenshot({ path: `out/look/${name}.png`, scale: "css" });
    console.log(path, "->", page.url());
  }
} finally {
  await browser.close();
}
