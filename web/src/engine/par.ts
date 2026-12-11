// Loading the compiled Par game into the wasm host.
import init, { initSync, ParProgram } from "./host/dragon_host.js";
export type { ParHandle, ParProgram } from "./host/dragon_host.js";

// The definition that starts a new game: `NewGame : [String] Setup` in par/src/dragon/Game.par.
export const NEW_GAME = "dragon/Game.NewGame";

// A game already set up, with every skill and artifact: for tests and trying out the UI.
export const SANDBOX = "dragon/Game.Sandbox";

// In the browser: fetches the wasm host and the compiled game.
export async function loadProgram(pvmUrl: string): Promise<ParProgram> {
  await init();
  const pvm = new Uint8Array(await (await fetch(pvmUrl)).arrayBuffer());
  return new ParProgram(pvm);
}

// In Node (tests): from bytes already read.
export function loadProgramSync(wasm: Uint8Array, pvm: Uint8Array): ParProgram {
  initSync({ module: wasm });
  return new ParProgram(pvm);
}
