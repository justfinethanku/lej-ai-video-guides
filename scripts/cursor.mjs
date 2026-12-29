import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkPng } from "./pictures.mjs";

export const arrow = "M4 2 L4 19 L8.5 14.8 L11.6 21.6 L14.4 20.4 L11.3 13.7 L17.6 13.4 Z";
export const ease = t => t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;

// Draw the same pointer as the in-page cursor, in a clean, blank browser
// context. Only the kit supplies pixels for these extra FFmpeg inputs.
async function pictures(browser, dir, accent, scale) {
  const page = await browser.newPage();
  try {
    const images = await page.evaluate(({ arrow, accent, scale }) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 2 * Math.ceil(32 * scale);
      const ctx = canvas.getContext("2d");
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.scale(scale, scale);
      ctx.save();
      ctx.translate(-4, -2);
      ctx.lineWidth = 1.4;
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#fff";
      ctx.fillStyle = "#111";
      const path = new Path2D(arrow);
      ctx.fill(path);
      ctx.stroke(path);
      ctx.restore();
      const png = () => canvas.toDataURL().split(",")[1];
      const result = [png()];
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      for (let i = 0; i < 14; i++) {
        ctx.clearRect(-32, -32, 64, 64);
        ctx.globalAlpha = 1 - i / 14;
        ctx.beginPath();
        ctx.arc(0, 0, 7 + 18 * i / 14, 0, 2 * Math.PI);
        ctx.stroke();
        result.push(png());
      }
      return result;
    }, { arrow, accent, scale });
    images.forEach((data, i) => {
      const bytes = Buffer.from(data, "base64");
      checkPng(bytes, "Cursor");
      writeFileSync(join(dir, i ? `ring-${i}.png` : "cursor.png"), bytes);
    });
  } finally {
    await page.close();
  }
}

// Evaluate on the overlay's own output clock. Sending commands upstream
// of buffered filters can move the cursor several frames too early.
export function pointerOverlay({ from, moves }, scale) {
  function axis(key, target) {
    const terms = [String(from[key] * scale - Math.ceil(32 * scale))];
    for (const move of moves) {
      const delta = (move[target] - move[key]) * scale;
      if (!delta) continue;
      const t = `clip((t-${move.a})/${Math.max(0.001, move.b - move.a)},0,1)`;
      terms.push(`(${delta})*if(lt(${t},0.5),4*${t}^3,1-4*(1-${t})^3)`);
    }
    return terms.join("+");
  }
  return `overlay=x='${axis("x", "toX")}':y='${axis("y", "toY")}':shortest=1`;
}

export async function cursorFilters(browser, dir, track, scale, accent) {
  await pictures(browser, dir, accent, scale);
  const png = ["-protocol_whitelist", "file", "-f", "image2", "-c:v", "png", "-framerate", "30"];
  const inputs = [...png, "-loop", "1", "-i", "cursor.png"];
  const graph = ["[0:v]fps=30,scale=2880:1620:flags=lanczos[base0]"];
  track.clicks.forEach(({ x, y, t }, i) => {
    inputs.push(...png, "-start_number", "1", "-i", "ring-%d.png");
    graph.push(`[${i + 2}:v]setpts=PTS-STARTPTS+${Math.round(t * 30)}[ring${i}]`,
      `[base${i}][ring${i}]overlay=x=${Math.round(x * scale)}-w/2:y=${Math.round(y * scale)}-h/2:eof_action=pass[base${i + 1}]`);
  });
  graph.push(`[base${track.clicks.length}][1:v]${pointerOverlay(track, scale)},format=yuv420p[v]`);
  return [...inputs, "-filter_complex", graph.join(";"), "-map", "[v]", "-frames:v", String(Math.ceil(track.seconds * 30))];
}
