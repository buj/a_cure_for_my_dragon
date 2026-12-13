// The game's log, and what it currently asks for (when it isn't a pick on the board).
import React from "react";
import type { LogRow } from "./logText";
import type { Ask } from "./prompts";
import { actionStr } from "./text";

export default function PromptPanel(props: {
  log: LogRow[];
  ask: Ask | null;
  ended: string | null;
  error: string | null;
  // Something to tell about (a replay that couldn't go through).
  note: string | null;
  // Replays the game from a row of the log (not offered while one is being replayed, or without a seed).
  onReplay: ((at: number) => void) | null;
}) {
  const { log, ask, ended, error, note, onReplay } = props;
  // Keeps the log scrolled to the bottom, within its own column (as the earlier version did): the
  // page itself never scrolls.
  const container = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (container.current) container.current.scrollTop = container.current.scrollHeight;
  }, [log, ask]);
  return (
    <div ref={container} style={{ width: "40%", height: "100%", overflowY: "auto" }}>
      <div className="history" data-testid="prompt-panel">
        {log.map((row, i) => (
          <div key={i} className="historyEntry logRow">
            {row.text}
            {onReplay && (
              <button className="replayFrom" title="Replay the game again from this point" onClick={() => onReplay(row.at)}>
                ⟲
              </button>
            )}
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
        {note && <div className="historyEntry">{note}</div>}
        {ended && <div className="historyEntry">The game is over.</div>}
        {error && <div className="errorPrompt">{error}</div>}
      </div>
    </div>
  );
}
