// One tooltip for the whole page: any element with a `data-tip` attribute gets it, on mouse hover or
// (on touch screens) on tap. Drawn with fixed positioning so that the scrolling side panels don't clip it.
import React from "react";

// How long the mouse has to rest on something before its tooltip shows, so that passing over things
// while playing doesn't pop tooltips up. Once one is showing, moving to the next shows it quicker.
const HOVER_DELAY_MS = 700;
const NEXT_DELAY_MS = 150;

type Tip = { text: string; rect: DOMRect };

export default function Tooltips() {
  const [tip, setTip] = React.useState<Tip | null>(null);
  const [box, setBox] = React.useState<{ left: number; top: number } | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const find = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null);
    const show = (el: HTMLElement) => setTip({ text: el.dataset.tip!, rect: el.getBoundingClientRect() });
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
      const el = find(e);
      // Taps on the board act on the game; only the panels get tap-tooltips.
      if (el && !el.closest("svg")) show(el);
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
    document.addEventListener("scroll", hide, true);
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("click", click);
      document.removeEventListener("scroll", hide, true);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  React.useLayoutEffect(() => {
    if (!tip || !ref.current) return setBox(null);
    const { width, height } = ref.current.getBoundingClientRect();
    const left = Math.max(4, Math.min(tip.rect.left, window.innerWidth - width - 4));
    const below = tip.rect.bottom + 6;
    const top = below + height > window.innerHeight ? Math.max(4, tip.rect.top - height - 6) : below;
    setBox({ left, top });
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={ref} className="tooltip" role="tooltip" style={{ left: box?.left ?? 0, top: box?.top ?? 0, visibility: box ? "visible" : "hidden" }}>
      {tip.text}
    </div>
  );
}
