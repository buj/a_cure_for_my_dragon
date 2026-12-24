// The setup of a new game, as the new game window holds it, and as a JSON file for keeping and sharing.
import { DEFAULT_CONFIG, SageId, type Artifact, type GameConfig, type Skill } from "../engine/model";

export type GameSetup = {
  seed: string;
  // Whether the start and the three buildings are drawn from the seed instead of being picked.
  randomStart: boolean;
  // What the sages teach and what can be found.
  config: GameConfig;
};

const FORMAT = "a-cure-for-my-dragon/setup";

// Every skill and artifact, in the printed game's order (which a list here keeps).
export const ALL_SKILLS: Skill[] = Object.values(SageId).flatMap((id) => DEFAULT_CONFIG.skills[id]);
export const ALL_ARTIFACTS: Artifact[] = DEFAULT_CONFIG.treasures;

// `list` with `item` in or out of it, in the order of `all`.
export function toggled<T>(all: T[], list: T[], item: T, on: boolean): T[] {
  return all.filter((x) => (x === item ? on : list.includes(x)));
}

export function serializeSetup({ seed, randomStart, config }: GameSetup): string {
  return `${JSON.stringify({ format: FORMAT, version: 1, seed, randomStart, sages: config.skills, treasures: config.treasures }, null, 2)}\n`;
}

export function parseSetupFile(text: string): { setup: GameSetup } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "That isn't a setup file (it isn't JSON)." };
  }
  if (typeof data !== "object" || data === null || (data as Record<string, unknown>).format !== FORMAT) {
    return { error: "That isn't a setup file." };
  }
  const { version, seed, randomStart, sages, treasures } = data as Record<string, unknown>;
  if (version !== 1) return { error: "This setup was saved by another version of the game." };
  // A list of names out of `all`, without repeats; null if it is anything else.
  const names = <T extends string>(all: T[], value: unknown): T[] | null =>
    Array.isArray(value) && value.every((x) => all.includes(x as T)) ? all.filter((x) => value.includes(x)) : null;
  const bySage = typeof sages === "object" && sages !== null ? (sages as Record<string, unknown>) : {};
  const chimney = names(ALL_SKILLS, bySage[SageId.WithChimney]);
  const sharp = names(ALL_SKILLS, bySage[SageId.SharpRoof]);
  const smooth = names(ALL_SKILLS, bySage[SageId.SmoothRoof]);
  const found = names(ALL_ARTIFACTS, treasures);
  if (typeof seed !== "string" || typeof randomStart !== "boolean" || !chimney || !sharp || !smooth || !found) {
    return { error: "This setup file has something missing, or a skill or treasure the game doesn't know." };
  }
  const skills = { [SageId.WithChimney]: chimney, [SageId.SharpRoof]: sharp, [SageId.SmoothRoof]: smooth };
  return { setup: { seed, randomStart, config: { skills, treasures: found } } };
}

// Hands the file to the browser as a download.
export function downloadSetup(setup: GameSetup): void {
  const url = URL.createObjectURL(new Blob([serializeSetup(setup)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `dragon-setup-${setup.seed.replace(/[^\w.-]+/g, "_").slice(0, 40)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
