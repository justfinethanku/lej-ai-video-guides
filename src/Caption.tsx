import { AbsoluteFill } from "remotion";
import { fontFamily } from "./theme";

export type CaptionProps = { text: string; top?: boolean };

export const Caption: React.FC<CaptionProps> = ({ text, top }) => (
  <AbsoluteFill style={{ fontFamily, justifyContent: top ? "flex-start" : "flex-end", alignItems: "center", padding: "20px 0 36px" }}>
    {text ? <div style={{ background: "rgba(12, 12, 14, 0.82)", color: "#ffffff", borderRadius: 8, padding: "8px 22px", fontSize: 38, fontWeight: 500, maxWidth: 1600, textAlign: "center" }}>{text}</div> : null}
  </AbsoluteFill>
);
