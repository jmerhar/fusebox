/** Moving around a scrolled view by dragging it with the mouse, as with a map, or with the arrow
 * keys. */

import type { Action } from "svelte/action";

/** How far one press of an arrow key moves the view, in CSS pixels. */
export const PAN_STEP = 40;

/** Each arrow key's step across and down. */
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * Lets the mouse drag a scrollable element's content: pressing the main button inside it (not
 * on a scroll bar) and moving scrolls it the other way, so the content follows the pointer, until
 * the button is let go. Touch keeps the browser's own scrolling and zooming, and scroll bars and
 * the wheel work as they do without it. With the element focused, an arrow key without a
 * modifier moves it a step.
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

  const key = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (!arrow || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    element.scrollLeft += arrow[0] * PAN_STEP;
    element.scrollTop += arrow[1] * PAN_STEP;
  };

  element.addEventListener("pointerdown", grab);
  element.addEventListener("keydown", key);
  addEventListener("pointermove", move);
  addEventListener("pointerup", release);
  addEventListener("pointercancel", release);
  return {
    destroy() {
      element.removeEventListener("pointerdown", grab);
      element.removeEventListener("keydown", key);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", release);
      removeEventListener("pointercancel", release);
    },
  };
};
