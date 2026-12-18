import { MarqueeText } from "./MarqueeText";

interface AgentLineProps {
  message: string;
}

export function AgentLine({ message }: AgentLineProps) {
  return (
    <div className="hl-agent-line" role="status" aria-live="polite">
      <span className="hl-agent-label">
        <span className="hl-agent-dot" aria-hidden="true" />
        <span>Current Hook</span>
      </span>
      <p className="hl-agent-message">
        <MarqueeText text={message || "Cueing deck..."} />
      </p>
    </div>
  );
}
