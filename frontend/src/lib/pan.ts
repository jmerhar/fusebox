/** Moving around a scrolled view by dragging it with the mouse, as with a map. */

import type { Action } from "svelte/action";

/**
 * Lets the mouse drag a scrollable element's content: pressing the main button inside it (not
 * on a scroll bar) and moving scrolls it the other way, so the content follows the pointer, until
 * the button is let go. Touch keeps the browser's own scrolling and zooming, and scroll bars, the
 * wheel and the keyboard work as they do without it.
 */
export const pannable: Action<HTMLElement> = (element) => {
  let start: { x: number; y: number; left: number; top: number } | null = null;

  const grab = (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType !== "mouse") return;
    const box = element.getBoundingClientRect();
    if (event.clientX - box.left >= element.clientWidth || event.clientY - box.top >= element.clientHeight) return;
    start = { x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop };
    element.classList.add("panning");
  };
  const release = () => {
    start = null;
    element.classList.remove("panning");
  };
  const move = (event: PointerEvent) => {
    if (!start) return;
    if ((event.buttons & 1) === 0) {
      release();
      return;
    }
    element.scrollLeft = start.left - (event.clientX - start.x);
    element.scrollTop = start.top - (event.clientY - start.y);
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
