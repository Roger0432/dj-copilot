import { useRef, type ReactNode, type PointerEvent } from "react";
import { ListPlus, ListMinus } from "lucide-react";

// Only capture an intentional horizontal drag. Taps still reach row controls,
// and the browser owns vertical scrolling and pinch zoom.
export function Swipe({
  add,
  remove,
  children,
}: {
  add?: () => void;
  remove?: () => void;
  children: ReactNode;
}) {
  const start = useRef<{
    id: number;
    x: number;
    y: number;
    drag: boolean;
    dx: number;
  } | null>(null);
  const block = useRef(false);
  function reset(el: HTMLDivElement) {
    el.style.removeProperty("--drag");
    el.removeAttribute("data-direction");
    el.classList.remove("ready");
    start.current = null;
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const p = start.current;
    if (!p || p.id !== e.pointerId) return;
    const x = e.clientX - p.x,
      y = e.clientY - p.y;
    const el = e.currentTarget;
    if (!p.drag) {
      if (Math.max(Math.abs(x), Math.abs(y)) < 9) return;
      if (Math.abs(y) * 1.3 > Math.abs(x)) {
        start.current = null;
        return;
      }
      p.drag = true;
      block.current = true;
      el.setPointerCapture(p.id);
    }
    p.dx =
      x > 0 && add ? Math.min(x, 100) : x < 0 && remove ? Math.max(x, -100) : 0;
    el.dataset.direction = p.dx < 0 ? "remove" : "add";
    el.style.setProperty("--drag", p.dx + "px");
    el.classList.toggle("ready", Math.abs(p.dx) >= 64);
  }
  return (
    <div
      className="swipe"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        block.current = false;
        start.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          drag: false,
          dx: 0,
        };
      }}
      onPointerMove={move}
      onPointerUp={(e) => {
        const p = start.current;
        if (!p || p.id !== e.pointerId) return;
        reset(e.currentTarget);
        if (p.dx >= 64) add?.();
        else if (p.dx <= -64) remove?.();
      }}
      onPointerCancel={(e) => reset(e.currentTarget)}
      onClickCapture={(e) => {
        if (block.current && e.detail) {
          e.preventDefault();
          e.stopPropagation();
          block.current = false;
        }
      }}
    >
      <span aria-hidden="true" className="reveal">
        <ListPlus size={23} />
        <ListMinus size={23} />
      </span>
      <div className="slide-content">{children}</div>
    </div>
  );
}
