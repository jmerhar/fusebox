/** Moving around a scrolled view by dragging it, as with a map. */

import type { Action } from "svelte/action";

/**
 * Lets the pointer drag a scrollable element's content: pressing the main button and moving
 * scrolls it the other way, so the content follows the pointer. Scroll bars, the wheel and the
 * keyboard keep working as they do without it.
 */
export const pannable: Action<HTMLElement> = (element) => {
  let start: { x: number; y: number; left: number; top: number } | null = null;

  const grab = (event: PointerEvent) => {
    if (event.button !== 0) return;
    start = { x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop };
    element.classList.add("panning");
  };
  const move = (event: PointerEvent) => {
    if (!start) return;
    element.scrollLeft = start.left - (event.clientX - start.x);
    element.scrollTop = start.top - (event.clientY - start.y);
  };
  const release = () => {
    start = null;
    element.classList.remove("panning");
  };

  element.addEventListener("pointerdown", grab);
  addEventListener("pointermove", move);
  addEventListener("pointerup", release);
  addEventListener("pointercancel", release);
  return {
    destroy() {
      element.removeEventListener("pointerdown", grab);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", release);
      removeEventListener("pointercancel", release);
    },
  };
};
