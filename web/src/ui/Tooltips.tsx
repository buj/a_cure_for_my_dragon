// One tooltip for the whole page: any element with a `data-tip` attribute gets it, on mouse hover or
// (on touch screens) on tap. Drawn with fixed positioning so that the scrolling side panels don't clip it.
import React from "react";
import { AlchemicalResource, Dialect } from "../engine/model";
import { alchemyStr, dialectStr } from "./text";

// How long the mouse has to rest on something before its tooltip shows, so that passing over things
// while playing doesn't pop tooltips up. Once one is showing, moving to the next shows it quicker.
const HOVER_DELAY_MS = 700;
const NEXT_DELAY_MS = 150;

// The tooltip stays at least this far (px) from every edge of the screen, and is never bigger than that
// leaves room for; a text still too long for it scrolls inside it (on touch screens).
const MARGIN = 10;
const GAP = 6;

// The icons a tooltip text can name as {name} or {name:kind}: the sages' own pictures, and the emoji
// the rest of the UI uses for goods, rubies and dialects.
const sageImage: Record<string, string> = {
  chimney: "sageWithChimney.svg",
  smooth: "sageSmooth.svg",
  sharp: "sageSharp.svg",
};
const emoji: Record<string, string> = {
  ruby: "💎",
  honey: alchemyStr(AlchemicalResource.Honey),
  waterlily: alchemyStr(AlchemicalResource.Waterlily),
  mushroom: alchemyStr(AlchemicalResource.Mushroom),
  dragonfly: dialectStr(Dialect.Dragonfly),
  mouse: dialectStr(Dialect.Mouse),
  fish: dialectStr(Dialect.Fish),
  bird: dialectStr(Dialect.Bird),
};

function richText(text: string): React.ReactNode[] {
  return text.split(/(\{\w+(?::[\w-]+)?\})/).map((part, i) => {
    const m = /^\{(\w+)(?::([\w-]+))?\}$/.exec(part);
    if (!m) return part;
    const name = m[1]!;
    const kind = m[2];
    if (name === "icon" && kind) return <img key={i} className="tooltipSage" src={`icons/${kind}.png`} alt="" />;
    if (name === "sage" && kind && sageImage[kind]) {
      return <img key={i} className="tooltipSage" src={sageImage[kind]} alt="sage" />;
    }
    return emoji[name] ?? part;
  });
}

type Tip = { text: string; rect: DOMRect; touch: boolean };

export default function Tooltips(props: { enabled: boolean }) {
  const { enabled } = props;
  const [tip, setTip] = React.useState<Tip | null>(null);
  const [box, setBox] = React.useState<{ left: number; top: number } | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    // Switched off (in the game menu): nothing listens, and one that's showing goes away.
    if (!enabled) {
      setTip(null);
      return;
    }
    const find = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null);
    const show = (el: HTMLElement, touch = false) =>
      setTip({ text: el.dataset.tip!, rect: el.getBoundingClientRect(), touch });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: HTMLElement | null = null;
    let showing = false;
    const hide = () => {
      clearTimeout(timer);
      current = null;
      showing = false;
      setTip(null);
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const el = find(e);
      if (el === current) return;
      clearTimeout(timer);
      current = el;
      setTip(null);
      if (!el) return;
      const wasShowing = showing;
      showing = false;
      timer = setTimeout(() => {
        showing = true;
        show(el);
      }, wasShowing ? NEXT_DELAY_MS : HOVER_DELAY_MS);
    };
    const click = (e: MouseEvent) => {
      if ((e as PointerEvent).pointerType === "mouse") return;
      // Taps inside the tooltip (to scroll a long one) leave it be.
      if (e.target instanceof Element && e.target.closest(".tooltip")) return;
      const el = find(e);
      // Taps on the board act on the game; only the panels get tap-tooltips.
      if (el && !el.closest("svg")) show(el, true);
      else setTip(null);
    };
    // Pressing (to play) or scrolling gets the tooltip out of the way; a mouse resting on the same
    // element afterwards doesn't bring it back until it leaves and returns.
    const press = (e: PointerEvent) => {
      if (e.pointerType === "mouse") hide();
    };
    const leave = () => hide();
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerdown", press);
    document.addEventListener("click", click);
    // Scrolling the page hides the tooltip; scrolling a long tooltip itself doesn't.
    const scroll = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest(".tooltip"))) hide();
    };
    document.addEventListener("scroll", scroll, true);
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("click", click);
      document.removeEventListener("scroll", scroll, true);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, [enabled]);

  React.useLayoutEffect(() => {
    if (!tip || !ref.current) return setBox(null);
    const { width, height } = ref.current.getBoundingClientRect();
    const maxLeft = window.innerWidth - width - MARGIN;
    const left = Math.max(MARGIN, Math.min(tip.rect.left, maxLeft));
    const below = tip.rect.bottom + GAP;
    const above = tip.rect.top - height - GAP;
    // Under the element if it fits there, else over it, else as high as the screen allows.
    let top: number;
    if (below + height + MARGIN <= window.innerHeight) top = below;
    else if (above >= MARGIN) top = above;
    else top = Math.max(MARGIN, window.innerHeight - height - MARGIN);
    setBox({ left, top });
  }, [tip]);

  if (!enabled || !tip) return null;
  return (
    <div
      ref={ref}
      className={tip.touch ? "tooltip touch" : "tooltip"}
      role="tooltip"
      style={{ left: box?.left ?? 0, top: box?.top ?? 0, visibility: box ? "visible" : "hidden" }}
    >
      {richText(tip.text)}
    </div>
  );
}
