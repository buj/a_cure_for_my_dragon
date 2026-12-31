// The hex board, carried over from the old UI (src/ui/Board.tsx): the same geometry and drawing,
// now answering the game's current prompt.
import React from "react";
import type { Action } from "../engine/data";
import { Artifact, DEFAULT_CONFIG, Position, WorldObjectType, WorldTerrainType, type Cell, type GameConfig, type World } from "../engine/model";
import type { Ask } from "./prompts";
import { alchemyStr, dialectStr } from "./text";
import { mapRules, sageMapRule } from "./rules";

class Vector2d {
  public constructor(public x: number, public y: number) {}
  public add = (o: Vector2d) => new Vector2d(this.x + o.x, this.y + o.y);
  public sub = (o: Vector2d) => new Vector2d(this.x - o.x, this.y - o.y);
  public mul = (k: number) => new Vector2d(this.x * k, this.y * k);
}

const origin = new Vector2d(645, 77);
const dy = new Vector2d(-21.375, 37.3125);
const dx = new Vector2d(42.9375, 0);
const hexRadius = 21.5;
const maxZoom = 4;

const artifactsPx: Record<Artifact, Vector2d> = {
  [Artifact.GoldenDie]: new Vector2d(975, 686),
  [Artifact.LeatherBackpack]: new Vector2d(856, 686),
  [Artifact.PortalStone]: new Vector2d(915, 686),
};

function centerOf(pos: Position): Vector2d {
  return origin.add(dx.mul(pos.x).add(dy.mul(pos.y)));
}

function posAt(pixel: Vector2d): Position {
  const rel = pixel.sub(origin);
  const y = rel.y / dy.y;
  const x = rel.sub(dy.mul(y)).x / dx.x;
  return { x: Math.round(x), y: Math.round(y) };
}

function svgCoords(svg: SVGSVGElement, event: React.PointerEvent): Vector2d {
  const p = svg.createSVGPoint();
  p.x = event.clientX;
  p.y = event.clientY;
  const t = p.matrixTransform(svg.getScreenCTM()!.inverse());
  return new Vector2d(t.x, t.y);
}

function Mark(props: { at: Vector2d; size?: number; opacity?: number; tip?: string; children: React.ReactNode }) {
  return (
    <text
      data-tip={props.tip}
      x={props.at.x}
      y={props.at.y}
      opacity={props.opacity}
      fontSize={props.size ?? hexRadius}
      textAnchor="middle"
      dominantBaseline="middle"
    >
      {props.children}
    </text>
  );
}

// What hovering a hex says (short, as the map is what's being looked at), if there's anything to say.
function hexTip(cell: Cell, config: GameConfig): string | undefined {
  const o = cell.object;
  const tips = mapRules(config);
  if (o !== undefined) {
    switch (o.type) {
      case WorldObjectType.Sage:
        return sageMapRule(config, o.data.id);
      case WorldObjectType.Village:
        return tips.village;
      case WorldObjectType.Market:
        return tips.market;
      case WorldObjectType.Merchant:
        return tips.merchant;
      case WorldObjectType.Portal:
        return tips.portal;
      case WorldObjectType.Cave:
        return tips.cave;
      case WorldObjectType.Marlon:
        return tips.marlon;
      case WorldObjectType.ProductionBuilding:
        return tips.production;
      case WorldObjectType.PreviouslyVisited:
        return tips.visited(o.data.turnNumber);
    }
  }
  switch (cell.terrain) {
    case WorldTerrainType.Forest:
      return tips.forest;
    case WorldTerrainType.Mountain:
      return tips.mountain;
    case WorldTerrainType.Lake:
      return tips.lake;
    default:
      return undefined;
  }
}

// Invisible shapes over the hexes that have something to say: the board is one picture, so the tooltips
// hang on these. They sit under the marks and don't change how presses are read (that goes by position).
function hexTips(world: World, config: GameConfig) {
  return world.listHexes().flatMap(({ pos, value: cell }) => {
    const tip = hexTip(cell, config);
    if (tip === undefined) return [];
    const c = centerOf(pos);
    return [<circle key={`tip${pos.x},${pos.y}`} cx={c.x} cy={c.y} r={hexRadius * 0.9} fill="transparent" data-tip={tip} />];
  });
}

function worldElements(world: World, turn: number, wizard: Position | null, config: GameConfig) {
  const tips = mapRules(config);
  return world.listHexes().flatMap(({ pos, value: cell }) => {
    const c = centerOf(pos);
    const key = `${pos.x},${pos.y}`;
    // The dragon has the hint about the starting point (not the hex, or the post on it).
    if (cell.isStartingPosition && cell.object === undefined) {
      return [
        <Mark key={key} at={c} tip={tips.start}>
          🐉
        </Mark>,
      ];
    }
    if (cell.object === undefined) return [];
    switch (cell.object.type) {
      case WorldObjectType.PreviouslyVisited: {
        // The wizard's own hex shows the wizard, not the turn number he's standing on.
        if (wizard && Position.equal(wizard, pos)) return [];
        const n = cell.object.data.turnNumber;
        return [
          <Mark key={key} at={c} opacity={n === turn ? 1 : 0.5}>
            {n}
          </Mark>,
        ];
      }
      case WorldObjectType.ProductionBuilding:
        return [
          <Mark key={key} at={c}>
            {alchemyStr(cell.object.data.produces)}
          </Mark>,
        ];
      case WorldObjectType.Village:
        return cell.object.data.pages.map((page, i) => {
          const x = c.x + (i === 0 ? -hexRadius * 0.5 : hexRadius * 0.65);
          return (
            <text
              key={`${key}/${i}`}
              data-tip={tips.villagePage}
              x={x}
              y={c.y - hexRadius / 3}
              fontSize={hexRadius * 0.55}
              className={["villagePage"].concat(page.purchased ? ["purchased"] : []).join(" ")}
              textAnchor="middle"
              dominantBaseline="middle"
            >
              <tspan x={x}>{alchemyStr(page.page.cost)}</tspan>
              <tspan x={x} dy={hexRadius * 0.666}>
                {dialectStr(page.page.dialect)}
              </tspan>
            </text>
          );
        });
      default:
        return [];
    }
  });
}

// The positions a prompt is about, and what a press there answers.
function targets(ask: Ask | null): Position[] {
  if (ask === null) return [];
  if (ask.kind === "positions") return ask.positions;
  if (ask.kind === "action") {
    const out: Position[] = [];
    for (const a of ask.actions) if (!out.some((p) => Position.equal(p, a.pos))) out.push(a.pos);
    return out;
  }
  return [];
}

// A click means "move there", a long press (or middle click) "interact with it". If a hex offers only
// one of the two, either kind of press does it.
function actionAt(actions: Action[], pos: Position, interact: boolean): Action | undefined {
  const here = actions.filter((a) => Position.equal(a.pos, pos));
  const moves = here.filter((a) => a.kind === "move");
  const others = here.filter((a) => a.kind !== "move");
  return interact ? others[0] ?? moves[0] : moves[0] ?? others[0];
}

export default function Board(props: {
  world: World | null;
  turn: number;
  pos: Position | null;
  artifacts: Artifact[];
  // What the sages teach and what can be found, in the game on the board.
  config?: GameConfig;
  lastVisitedCave?: Position;
  ask: Ask | null;
  // The bot's advice: the hex of the action it would take, and where it's heading.
  hint?: { action: Position; target: Position } | null;
}) {
  const { world, turn, pos, artifacts, lastVisitedCave, ask, hint, config = DEFAULT_CONFIG } = props;
  const svgRef = React.useRef<SVGSVGElement>(null);
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const pressStart = React.useRef(0);
  const [hover, setHover] = React.useState<Position | null>(null);
  const choices = targets(ask);

  // The board zooms on its own: the page itself doesn't zoom (see the viewport meta in index.html), so
  // the toolbar and the side panels stay in place, and the board scrolls inside its own frame.
  const [zoom, setZoom] = React.useState(1);
  const zoomRef = React.useRef(1);
  zoomRef.current = zoom;
  // Where to keep still when the zoom changes: a point of the board (as fractions of its size) and
  // where on the screen it has to stay.
  const anchor = React.useRef<{ fx: number; fy: number; sx: number; sy: number } | null>(null);
  const zoomTo = (next: number, clientX?: number, clientY?: number) => {
    const v = viewportRef.current;
    const svg = svgRef.current;
    next = Math.min(maxZoom, Math.max(1, next));
    if (v === null || svg === null || next === zoomRef.current) return;
    const vr = v.getBoundingClientRect();
    const sr = svg.getBoundingClientRect();
    const sx = (clientX ?? vr.left + vr.width / 2) - vr.left;
    const sy = (clientY ?? vr.top + vr.height / 2) - vr.top;
    anchor.current = { fx: (vr.left + sx - sr.left) / sr.width, fy: (vr.top + sy - sr.top) / sr.height, sx, sy };
    zoomRef.current = next;
    setZoom(next);
  };
  React.useLayoutEffect(() => {
    const v = viewportRef.current;
    const svg = svgRef.current;
    const a = anchor.current;
    anchor.current = null;
    if (v === null || svg === null || a === null) return;
    v.scrollLeft = a.fx * svg.clientWidth - a.sx;
    v.scrollTop = a.fy * svg.clientHeight - a.sy;
  }, [zoom]);
  // Ctrl + wheel (and a trackpad pinch) zooms the board. Not a React handler: those can't be told to
  // keep the browser from zooming the page.
  React.useEffect(() => {
    const v = viewportRef.current;
    if (v === null) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomTo(zoomRef.current * Math.exp(-e.deltaY / 100), e.clientX, e.clientY);
    };
    v.addEventListener("wheel", onWheel, { passive: false });
    return () => v.removeEventListener("wheel", onWheel);
  }, []);

  // Fingers on the board: one finger that moves pans it, two zoom it, and one that stays is a press.
  const touches = React.useRef(new Map<number, { x: number; y: number }>());
  const gesture = React.useRef({ moved: false, pinchDist: 0, startX: 0, startY: 0 });
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pressStart.current = Date.now();
    if (e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (touches.current.size === 1) {
      g.moved = false;
      g.startX = e.clientX;
      g.startY = e.clientY;
    } else {
      g.moved = true;
      g.pinchDist = 0;
    }
  };
  const pointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasTouch = touches.current.delete(e.pointerId);
    if (wasTouch && gesture.current.moved) return;
    if (ask === null || svgRef.current === null) return;
    const at = posAt(svgCoords(svgRef.current, e));
    if (ask.kind === "positions") {
      const p = ask.positions.find((q) => Position.equal(q, at));
      if (p !== undefined) ask.answer(p);
    } else if (ask.kind === "action") {
      const interact = e.button === 1 || Date.now() - pressStart.current >= 200;
      const a = actionAt(ask.actions, at, interact);
      if (a !== undefined) ask.answer({ kind: "action", action: a });
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const v = viewportRef.current;
    const t = touches.current.get(e.pointerId);
    if (t !== undefined && v !== null) {
      const g = gesture.current;
      if (touches.current.size >= 2) {
        const other = [...touches.current.entries()].find(([id]) => id !== e.pointerId)![1];
        const dist = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        if (g.pinchDist > 0 && dist > 0) zoomTo(zoomRef.current * (dist / g.pinchDist), (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
        g.pinchDist = dist;
        t.x = e.clientX;
        t.y = e.clientY;
      } else {
        if (!g.moved && Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 8) g.moved = true;
        if (g.moved) {
          v.scrollLeft -= e.clientX - t.x;
          v.scrollTop -= e.clientY - t.y;
        }
        t.x = e.clientX;
        t.y = e.clientY;
      }
      return;
    }
    if (svgRef.current === null) return;
    const at = posAt(svgCoords(svgRef.current, e));
    setHover(choices.some((p) => Position.equal(p, at)) ? at : null);
  };

  return (
    <div className="boardFrame">
    <div
      ref={viewportRef}
      className="boardViewport"
      onPointerDown={onPointerDown}
      onPointerUp={pointerUp}
      // As in the earlier version: on touch screens a long press can end as a cancel.
      onPointerCancel={pointerUp}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setHover(null)}
      // A long press on the board is not a context menu.
      onContextMenu={(e) => e.preventDefault()}
    >
    <svg
      ref={svgRef}
      className="board"
      width={`${zoom * 100}%`}
      viewBox="0 0 1052 744"
      // At the top of its column (not centred in it), right below the control panel.
      preserveAspectRatio="xMidYMin meet"
      data-testid="board"
    >
      <image href="board.svg" width="100%" height="100%" />
      {world && hexTips(world, config)}
      {world && worldElements(world, turn, pos, config)}
      {pos && <Mark at={centerOf(pos)} size={hexRadius * 0.9} tip={mapRules(config).wizard}>🧙</Mark>}
      {lastVisitedCave && <Mark at={centerOf(lastVisitedCave)}>❌</Mark>}
      {artifacts.map((a) => (
        <Mark key={a} at={artifactsPx[a]} tip={mapRules(config).artifact[a]}>
          ☑
        </Mark>
      ))}
      {/* A treasure that isn't in this game is crossed out. */}
      {world &&
        Object.values(Artifact)
          .filter((a) => !config.treasures.includes(a))
          .map((a) => (
            <Mark key={a} at={artifactsPx[a]} tip={`${mapRules(config).artifact[a]} It is not in this game.`}>
              ☒
            </Mark>
          ))}
      {choices.map((p) => {
        const c = centerOf(p);
        return <circle key={`${p.x},${p.y}`} r={hexRadius * 0.666} fill="#008800" opacity="0.3333" cx={c.x} cy={c.y} />;
      })}
      {hint && (
        <g data-testid="hint">
          <circle r={hexRadius * 0.8} fill="#ffaa00" opacity="0.5" cx={centerOf(hint.action).x} cy={centerOf(hint.action).y} />
          <circle r={hexRadius} fill="none" strokeWidth="4" strokeDasharray="6 4" stroke="#ff8800" cx={centerOf(hint.target).x} cy={centerOf(hint.target).y} />
        </g>
      )}
      {hover && (
        <circle r={hexRadius} fill="none" strokeWidth="3" stroke="#008800" cx={centerOf(hover).x} cy={centerOf(hover).y} />
      )}
    </svg>
    </div>
    </div>
  );
}
