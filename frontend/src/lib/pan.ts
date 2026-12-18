/** Moving around a scrolled view by dragging it with the mouse, as with a map, or with the arrow
 * keys. */

import type { Action } from "svelte/action";

/** How far one press of an arrow key moves the view, in CSS pixels. */
export const PAN_STEP = 40;

/** How far the mouse moves, in CSS pixels either way, before a press is a drag and not a click. */
export const DRAG_SLOP = 4;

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
 * modifier moves it a step. A drag is not a click: the click that ends one does not reach a
 * link under the pointer, and the browser never drags a link out of the view instead.
 */
export const pannable: Action<HTMLElement> = (element) => {
  let start: { x: number; y: number; left: number; top: number } | null = null;
  /** Whether the press so far has moved past `DRAG_SLOP`. */
  let dragged = false;

  const grab = (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType !== "mouse") return;
    const box = element.getBoundingClientRect();
    if (event.clientX - box.left >= element.clientWidth || event.clientY - box.top >= element.clientHeight) return;
    start = { x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop };
    dragged = false;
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
    const [across, down] = [event.clientX - start.x, event.clientY - start.y];
    if (Math.abs(across) > DRAG_SLOP || Math.abs(down) > DRAG_SLOP) dragged = true;
    element.scrollLeft = start.left - across;
    element.scrollTop = start.top - down;
  };
  // A click from the keyboard (detail 0) is never the end of a drag.
  const swallow = (event: MouseEvent) => {
    if (!dragged || event.detail === 0) return;
    dragged = false;
    event.preventDefault();
    event.stopPropagation();
  };
  const noDrag = (event: DragEvent) => event.preventDefault();

  const key = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (!arrow || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    element.scrollLeft += arrow[0] * PAN_STEP;
    element.scrollTop += arrow[1] * PAN_STEP;
  };

  element.addEventListener("pointerdown", grab);
  element.addEventListener("keydown", key);
  element.addEventListener("click", swallow, true);
  element.addEventListener("dragstart", noDrag);
  addEventListener("pointermove", move);
  addEventListener("pointerup", release);
  addEventListener("pointercancel", release);
  return {
    destroy() {
      element.removeEventListener("pointerdown", grab);
      element.removeEventListener("keydown", key);
      element.removeEventListener("click", swallow, true);
      element.removeEventListener("dragstart", noDrag);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", release);
      removeEventListener("pointercancel", release);
    },
  };
};
