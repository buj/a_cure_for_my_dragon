// The new game window: the seed, whether the start is random, what each sage teaches and which treasures
// can be found; with the default setup, saving and loading, and the start button.
import React from "react";
import { DEFAULT_CONFIG, SageId, teachers, type GameConfig } from "../engine/model";
import { artifactRule, skillRule } from "./rules";
import { ALL_ARTIFACTS, ALL_SKILLS, downloadSetup, parseSetupFile, toggled, type GameSetup } from "./setupFile";
import { artifactStr, sageImage, skillIcon, skillStr } from "./text";

const sageName: Record<SageId, string> = {
  [SageId.WithChimney]: "Sage with the chimney",
  [SageId.SharpRoof]: "Sage with the sharp roof",
  [SageId.SmoothRoof]: "Sage with the smooth roof",
};

export default function NewGameDialog(props: {
  setup: GameSetup;
  onChange: (setup: GameSetup) => void;
  onStart: () => void;
  onClose: () => void;
}) {
  const { setup, onChange, onStart, onClose } = props;
  const { config } = setup;
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const setConfig = (config: GameConfig) => onChange({ ...setup, config });
  const loadFile = async (file: File) => {
    const loaded = parseSetupFile(await file.text());
    if ("error" in loaded) {
      setError(loaded.error);
      return;
    }
    setError(null);
    onChange(loaded.setup);
  };

  return (
    <div className="modalBack">
      <div className="modal" role="dialog" aria-modal="true" aria-label="New game" data-testid="newGame">
        <h3>New game</h3>
        <div>
          <label htmlFor="seedInput">seed </label>
          <input id="seedInput" value={setup.seed} onChange={(e) => onChange({ ...setup, seed: e.target.value })} />
        </div>
        <div>
          <input id="randomStart" type="checkbox" checked={setup.randomStart} onChange={(e) => onChange({ ...setup, randomStart: e.target.checked })} />
          <label htmlFor="randomStart">random start</label>
        </div>
        <table>
          <thead>
            <tr>
              <th scope="col">Skills</th>
              {Object.values(SageId).map((id) => (
                <th key={id} scope="col">
                  <img src={sageImage(id)} style={{ height: "2.2em" }} alt={sageName[id]} title={sageName[id]} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ALL_SKILLS.map((s) => (
              // A skill no sage teaches is not in the game.
              <tr key={s} className={teachers(config, s).length === 0 ? "absent" : undefined}>
                <th scope="row" data-tip={skillRule(config, s)}>
                  <img src={skillIcon(s)} style={{ height: "1.4em", verticalAlign: "middle", marginRight: "0.3em" }} alt="" />
                  {skillStr(s)}
                </th>
                {Object.values(SageId).map((id) => (
                  <td key={id}>
                    <label>
                      <input
                        type="checkbox"
                        aria-label={`${skillStr(s)}: ${sageName[id]}`}
                        checked={config.skills[id].includes(s)}
                        onChange={(e) => setConfig({ ...config, skills: { ...config.skills, [id]: toggled(ALL_SKILLS, config.skills[id], s, e.target.checked) } })}
                      />
                    </label>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div>
          <b>Treasures</b>
          {ALL_ARTIFACTS.map((a) => (
            <div key={a} data-tip={artifactRule[a]}>
              <input
                id={`treasure-${a}`}
                type="checkbox"
                checked={config.treasures.includes(a)}
                onChange={(e) => setConfig({ ...config, treasures: toggled(ALL_ARTIFACTS, config.treasures, a, e.target.checked) })}
              />
              <label htmlFor={`treasure-${a}`}>{artifactStr(a)}</label>
            </div>
          ))}
        </div>
        <div className="modalButtons">
          <button onClick={() => onChange({ ...setup, randomStart: false, config: DEFAULT_CONFIG })}>Default setup</button>
          <button onClick={() => downloadSetup(setup)}>💾 Save setup</button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            data-testid="setupFile"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void loadFile(file);
            }}
          />
          <button onClick={() => fileInput.current?.click()}>📂 Load setup…</button>
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={onStart}>
            Start game
          </button>
        </div>
        {error && <div className="loadNote">{error}</div>}
      </div>
    </div>
  );
}
