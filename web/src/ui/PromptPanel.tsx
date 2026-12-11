// The game's log, and what it currently asks for (when it isn't a pick on the board).
import React from "react";
import type { Ask } from "./prompts";
import { actionStr } from "./text";

export default function PromptPanel(props: { log: string[]; ask: Ask | null; ended: string | null; error: string | null }) {
  const { log, ask, ended, error } = props;
  const bottom = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    // (Braces: newer browsers return a Promise from scrollIntoView, and an effect must not return one.)
    void bottom.current?.scrollIntoView({ block: "end" });
  }, [log, ask]);
  return (
    <div className="history" data-testid="prompt-panel">
      {log.map((line, i) => (
        <div key={i} className="historyEntry">
          {line}
        </div>
      ))}
      {ask && (
        <div className="historyEntry prompt">
          <div>❓ {ask.text}</div>
          {ask.kind === "buttons" &&
            ask.options.map((label, i) => (
              <button key={i} onClick={() => ask.answer(i)}>
                {label}
              </button>
            ))}
          {ask.kind === "action" &&
            ask.actions
              .filter((a) => a.kind !== "move")
              .map((a, i) => (
                <button key={i} onClick={() => ask.answer({ kind: "action", action: a })}>
                  {actionStr(a)}
                </button>
              ))}
          {ask.kind === "ending" && <button onClick={() => ask.answer("undo")}>Undo the last move</button>}
        </div>
      )}
      {ended && <div className="historyEntry">The game is over.</div>}
      {error && <div className="errorPrompt">{error}</div>}
      <div ref={bottom} />
    </div>
  );
}
