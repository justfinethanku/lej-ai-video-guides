import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { fontFamily, T } from "./theme";

export type AskProps = { who: string; question: string; source?: string; answer: { head: string; text: string }[]; then?: string; cues?: number[]; frames?: number };

// Reveal the question first, then each answer and an optional follow-up.
export const Ask: React.FC<AskProps> = ({ who, question, answer, source, then, cues = [] }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const out = interpolate(frame, [durationInFrames - 10, durationInFrames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const show = (i: number) => spring({ frame: frame - (cues[i] ?? 10 + i * 40), fps, config: { damping: 200 }, durationInFrames: 16 });
  const up = (v: number) => ({ opacity: v, transform: `translateY(${interpolate(v, [0, 1], [18, 0])}px)` });
  return (
    <AbsoluteFill style={{ background: T.white, fontFamily, color: T.text, opacity: out }}>
      <div style={{ position: "absolute", left: 200, right: 200, top: 0, bottom: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 44 }}>
        <div style={{ alignSelf: "flex-end", maxWidth: 1180, background: T.green, color: T.white, borderRadius: "28px 28px 6px 28px", padding: "34px 44px", ...up(show(0)) }}>
          <div style={{ fontSize: 24, color: T.white, fontWeight: 600, marginBottom: 8 }}>{who}</div>
          <div style={{ fontSize: 44, lineHeight: "56px", fontWeight: 600, textWrap: "balance" }}>{question}</div>
        </div>
        <div style={{ alignSelf: "flex-start", width: 1280, background: T.white, border: `2px solid ${T.line}`, borderRadius: "28px 28px 28px 6px", padding: "38px 44px", ...up(show(1)) }}>
          <div style={{ fontSize: 24, color: T.muted, fontWeight: 600, marginBottom: 18 }}>{source ?? "Answer"}</div>
          {answer.map((a, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "330px 1fr", gap: 28, padding: "16px 0", borderTop: i ? `2px solid ${T.line}` : "none", fontSize: 34, lineHeight: "46px", ...up(show(i + 1)) }}>
              <div style={{ fontWeight: 700 }}>{a.head}</div><div>{a.text}</div>
            </div>
          ))}
        </div>
        {then && <div style={{ alignSelf: "flex-end", background: T.green, color: T.white, borderRadius: "28px 28px 6px 28px", padding: "28px 44px", fontSize: 44, lineHeight: "56px", fontWeight: 600, ...up(show(answer.length + 1)) }}>{then}</div>}
      </div>
    </AbsoluteFill>
  );
};
