import { AbsoluteFill } from "remotion";
import { fontFamily, T } from "./theme";

export type LowerThirdProps = { title: string; text?: string };

export const LowerThird: React.FC<LowerThirdProps> = ({ title, text }) => (
  <AbsoluteFill style={{ fontFamily, justifyContent: "flex-end", alignItems: "flex-start", padding: "0 0 136px 112px" }}>
    <div style={{ background: T.text, opacity: 0.94, borderRadius: 10, padding: "18px 32px", maxWidth: 1500, lineHeight: 1.3 }}>
      <div style={{ color: "#ffffff", fontSize: 40, fontWeight: 600 }}>{title}</div>
      {text ? <div style={{ color: "#dbdbe0", fontSize: 28, fontWeight: 400 }}>{text}</div> : null}
    </div>
  </AbsoluteFill>
);
