import { AbsoluteFill } from "remotion";
import { FRAME, H, fontFamily } from "./theme";

export type CaptionProps = { text: string; top?: boolean };

export const Caption: React.FC<CaptionProps> = ({ text, top }) => FRAME ? (
  <AbsoluteFill style={{ fontFamily, justifyContent: "flex-end", alignItems: "center" }}>
    <div style={{ height: H - FRAME.y - FRAME.h, display: "flex", alignItems: "center" }}>
      {text ? <div style={{ background: "rgba(12, 12, 14, 0.86)", color: "#ffffff", borderRadius: 8, padding: "6px 22px", fontSize: 36, fontWeight: 500, textAlign: "center", whiteSpace: "pre" }}>{text}</div> : null}
    </div>
  </AbsoluteFill>
) : (
  <AbsoluteFill style={{ fontFamily, justifyContent: top ? "flex-start" : "flex-end", alignItems: "center", padding: "20px 0 36px" }}>
    {text ? <div style={{ background: "rgba(12, 12, 14, 0.82)", color: "#ffffff", borderRadius: 8, padding: "8px 22px", fontSize: 38, fontWeight: 500, maxWidth: 1600, whiteSpace: "pre-line", textAlign: "center" }}>{text}</div> : null}
  </AbsoluteFill>
);
