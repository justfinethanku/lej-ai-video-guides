import { Composition } from "remotion";
import { Callout, type CalloutProps } from "./Callout";
import { Caption, type CaptionProps } from "./Caption";
import { Flow, type FlowProps } from "./Flow";
import { LowerThird, type LowerThirdProps } from "./LowerThird";
import { Ask, type AskProps } from "./Ask";
import { Steps, type StepsProps } from "./Steps";
import { Still, type StillProps } from "./Still";
import { TitleCard, type TitleCardProps } from "./TitleCard";
import { FPS, H, W } from "./theme";

type Timed = { frames?: number };
const len = ({ props }: { props: Timed }) => ({ durationInFrames: Math.max(1, Math.round(props.frames ?? 150)) });

export const Root: React.FC = () => (
  <>
    <Composition
      id="TitleCard"
      component={TitleCard as React.FC<TitleCardProps & Timed>}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={180}
      calculateMetadata={len}
      defaultProps={{ page: "Search", purpose: "Find anything in one place, in plain words.", chapters: ["How it works", "Search", "Read the results", "Act on it"], asOf: "As of Jan 1, 2027", frames: 180 }}
    />
    <Composition
      id="Callout"
      component={Callout as React.FC<CalloutProps & Timed>}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={120}
      calculateMetadata={len}
      defaultProps={{ box: { x: 600, y: 300, w: 700, h: 80 }, label: "The search box", side: "bottom", dim: true, frames: 120 }}
    />
    <Composition
      id="Flow"
      component={Flow as React.FC<FlowProps & Timed>}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={300}
      calculateMetadata={len}
      defaultProps={{ heading: "From a question to an answer", steps: [{ title: "Ask", text: "In plain words" }, { title: "Search", text: "Everything that could matter" }, { title: "Answer", text: "With sources" }], frames: 300 }}
    />
    <Composition
      id="Still"
      component={Still as React.FC<StillProps & Timed>}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={150}
      calculateMetadata={len}
      defaultProps={{ src: "logo.png", caption: "A still, framed", frames: 150 }}
    />
    <Composition
      id="Ask"
      component={Ask as React.FC<AskProps & Timed>}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={300}
      calculateMetadata={len}
      defaultProps={{ who: "You", question: "Where are open requests?", answer: [{ head: "Requests", text: "Choose Open." }], frames: 300 }}
    />
    <Composition
      id="Steps"
      component={Steps as React.FC<StepsProps & Timed>}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={300}
      calculateMetadata={len}
      defaultProps={{ head: "Find a request", rows: [[{ kind: "text", text: "Requests" }], [{ kind: "button", text: "Open" }]], frames: 300 }}
    />
    <Composition id="LowerThird" component={LowerThird as React.FC<LowerThirdProps>} width={W} height={H} fps={FPS} durationInFrames={1} defaultProps={{ title: "Send one", text: "Part 1 of 3" }} />
    <Composition id="Caption" component={Caption as React.FC<CaptionProps>} width={W} height={H} fps={FPS} durationInFrames={1} defaultProps={{ text: "One line of the narration." }} />
  </>
);
