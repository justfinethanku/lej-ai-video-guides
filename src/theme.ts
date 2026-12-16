import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { continueRender, delayRender, staticFile } from "remotion";
import config from "../guides.config.json";

const b = (config as { brand?: Record<string, string | number | null> }).brand ?? {};
const family = String(b.font ?? "Inter");
if (b.fontFile && typeof document !== "undefined") {
  const waiting = delayRender("customer font");
  new FontFace(family, `url(${staticFile(String(b.fontFile))})`, { weight: "100 900" })
    .load()
    .then((face) => document.fonts.add(face))
    .catch(() => undefined)
    .finally(() => continueRender(waiting));
}
export const fontFamily = family === "Inter" ? loadInter("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin"] }).fontFamily : family;

export const T = {
  green: String(b.accent ?? "#14a155"),
  text: String(b.text ?? "#333333"),
  muted: String(b.muted ?? "#71717a"),
  line: String(b.line ?? "#dfdfdf"),
  white: String(b.background ?? "#ffffff"),
  dim: "rgba(17, 17, 17, 0.55)",
};

export const BRAND = {
  product: String((config as { product?: string }).product ?? ""),
  kicker: (config as { kicker?: string }).kicker,
  logo: b.logo ? String(b.logo) : null,
  logoHeight: Number(b.logoHeight ?? 56),
  wordmark: b.wordmark ? String(b.wordmark) : null,
  wordmarkHeight: Number(b.wordmarkHeight ?? 28),
};

export const FRAME = (config as { edit?: { frame?: { x: number; y: number; w: number; h: number } } }).edit?.frame;

export const W = 1920;
export const H = 1080;
export const FPS = 30;
