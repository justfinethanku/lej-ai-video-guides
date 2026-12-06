import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { fontFamily, T } from "./theme";

export type StillProps = {
  src: string;
  caption?: string;
  zoom?: number;
  position?: string;
};

export const Still: React.FC<StillProps> = ({ src, caption, zoom = 1.06, position = "top center" }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const inn = spring({ frame, fps, config: { damping: 200 }, durationInFrames: 16 });
  const out = interpolate(frame, [durationInFrames - 10, durationInFrames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const scale = interpolate(frame, [0, durationInFrames], [1, zoom]);
  return (
    <AbsoluteFill style={{ background: T.white, fontFamily, color: T.text, opacity: out }}>
      <div style={{ position: "absolute", left: 120, right: 120, top: caption ? 80 : 110, bottom: caption ? 190 : 110, overflow: "hidden", borderRadius: 16, border: `1px solid ${T.line}`, opacity: inn }}>
        <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: position, transform: `scale(${scale})`, transformOrigin: "50% 30%" }} />
      </div>
      {caption ? (
        <div style={{ position: "absolute", left: 120, right: 120, bottom: 90, fontSize: 38, lineHeight: "50px", fontWeight: 600, opacity: inn, transform: `translateY(${interpolate(inn, [0, 1], [12, 0])}px)` }}>{caption}</div>
      ) : null}
    </AbsoluteFill>
  );
};
