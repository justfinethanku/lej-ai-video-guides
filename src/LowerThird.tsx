import { AbsoluteFill } from "remotion";
import { FRAME, fontFamily, T } from "./theme";

export type LowerThirdProps = { title: string; text?: string };

export const LowerThird: React.FC<LowerThirdProps> = ({ title, text }) => FRAME ? (
  <AbsoluteFill style={{ fontFamily, justifyContent: "flex-start", alignItems: "flex-start", paddingLeft: FRAME.x, paddingTop: 0 }}>
    <div style={{ height: FRAME.y, display: "flex", alignItems: "center", gap: 18, whiteSpace: "nowrap" }}>
      <div style={{ width: 6, height: 30, borderRadius: 3, background: T.green }} />
      <div style={{ color: T.text, fontSize: 30, fontWeight: 600 }}>{title}</div>
      {text ? <div style={{ color: T.muted, fontSize: 24 }}>{text}</div> : null}
    </div>
  </AbsoluteFill>
) : (
  <AbsoluteFill style={{ fontFamily, justifyContent: "flex-end", alignItems: "flex-start", padding: "0 0 136px 112px" }}>
    <div style={{ background: T.text, opacity: 0.94, borderRadius: 10, padding: "18px 32px", maxWidth: 1500, lineHeight: 1.3 }}>
      <div style={{ color: "#ffffff", fontSize: 40, fontWeight: 600 }}>{title}</div>
      {text ? <div style={{ color: "#dbdbe0", fontSize: 28, fontWeight: 400 }}>{text}</div> : null}
    </div>
  </AbsoluteFill>
);
