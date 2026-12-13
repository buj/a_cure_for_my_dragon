// One tooltip for the whole page: any element with a `data-tip` attribute gets it, on mouse hover or
// (on touch screens) on tap. Drawn with fixed positioning so that the scrolling side panels don't clip it.
import React from "react";

type Tip = { text: string; rect: DOMRect };

export default function Tooltips() {
  const [tip, setTip] = React.useState<Tip | null>(null);
  const [box, setBox] = React.useState<{ left: number; top: number } | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const find = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null);
    const show = (el: HTMLElement) => setTip({ text: el.dataset.tip!, rect: el.getBoundingClientRect() });
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const el = find(e);
      if (el) show(el);
      else setTip(null);
    };
    const click = (e: MouseEvent) => {
      if ((e as PointerEvent).pointerType === "mouse") return;
      const el = find(e);
      // Taps on the board act on the game; only the panels get tap-tooltips.
      if (el && !el.closest("svg")) show(el);
      else setTip(null);
    };
    const hide = () => setTip(null);
    document.addEventListener("pointerover", over);
    document.addEventListener("click", click);
    document.addEventListener("scroll", hide, true);
    return () => {
      document.removeEventListener("pointerover", over);
      document.removeEventListener("click", click);
      document.removeEventListener("scroll", hide, true);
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
