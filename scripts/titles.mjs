import { bundle } from "@remotion/bundler";
import { openBrowser, renderStill, selectComposition } from "@remotion/renderer";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { captionCues, webVtt } from "./captions.mjs";
import { isMain, STUDIO } from "./paths.mjs";

const WAIT = 180000;
const browserExecutable = process.env.PATCHREEL_RENDER_BROWSER || undefined;

export const atTop = (cue, spans = []) => spans.some(([from, to]) => (cue.start + cue.end) / 2 >= from && (cue.start + cue.end) / 2 < to);

export async function renderTitles({ titles, plan, burn, top }, dir) {
  const cues = captionCues(plan);
  writeFileSync(join(dir, "captions.vtt"), webVtt(plan));
  const serveUrl = await bundle({ entryPoint: join(STUDIO, "src/index.ts") });
  const browser = await openBrowser("chrome", { browserExecutable });
  const still = async (id, inputProps, name) => {
    const composition = await selectComposition({ serveUrl, id, inputProps, puppeteerInstance: browser, timeoutInMilliseconds: WAIT });
    const output = join(dir, name);
    await renderStill({ serveUrl, composition, inputProps, output, imageFormat: "png", puppeteerInstance: browser, timeoutInMilliseconds: WAIT, logLevel: "error" });
    return output;
  };
  try {
    const out = { titles: [], captions: [], blank: await still("Caption", { text: "" }, "blank.png") };
    for (const [i, t] of titles.entries()) out.titles.push({ file: await still("LowerThird", { title: t.title, text: t.text }, `title-${i}.png`), start: t.start, length: t.length });
    if (burn) for (const [i, c] of cues.entries()) out.captions.push({ file: await still("Caption", { text: c.text, top: atTop(c, top) }, `caption-${i}.png`), start: c.start, end: c.end });
    return out;
  } finally {
    await browser.close({ silent: true });
  }
}

if (isMain(import.meta.url)) {
  const [input, dir] = process.argv.slice(2);
  writeFileSync(join(dir, "titles.json"), JSON.stringify(await renderTitles(JSON.parse(readFileSync(input, "utf8")), dir)));
}
