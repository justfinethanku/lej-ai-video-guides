import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { fontFamily, T } from "./theme";

type Part = { kind: "text" | "button" | "address"; text: string };
export type StepsProps = { head: string; rows: Part[][]; cues?: number[]; frames?: number };

// The buttons to press in another app, in order. Drawn as a card so it is not mistaken for that app's own window.
export const Steps: React.FC<StepsProps> = ({ head, rows, cues = [] }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const out = interpolate(frame, [durationInFrames - 10, durationInFrames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  let n = 0;
  const show = () => {
    const cue = cues[n] ?? 10 + n * 30;
    n++;
    const v = spring({ frame: frame - cue, fps, config: { damping: 200 }, durationInFrames: 16 });
    return { opacity: v, transform: `translateY(${interpolate(v, [0, 1], [18, 0])}px)` };
  };
  const look = { text: { fontWeight: 700 }, button: { background: T.green, color: T.white, borderRadius: 14, padding: "16px 30px", fontWeight: 600 }, address: { background: T.text, color: T.white, borderRadius: 14, padding: "18px 30px", fontFamily: "monospace", fontSize: 38 } } as const;
  return (
    <AbsoluteFill style={{ background: T.white, fontFamily, color: T.text, opacity: out }}>
      <div style={{ position: "absolute", left: 200, right: 200, top: 0, bottom: 0, display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <div style={{ fontSize: 64, fontWeight: 700, letterSpacing: -1, marginBottom: 36, ...show() }}>{head}</div>
        {rows.map((parts, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 28, minHeight: 148, borderTop: `2px solid ${T.line}`, fontSize: 42 }}>
            {parts.map((p, j) => (
              <div key={j} style={{ display: "flex", alignItems: "center", gap: 28, ...show() }}>
                {j > 0 && <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>}
                <div style={look[p.kind]}>{p.text}</div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};
