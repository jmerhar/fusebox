/**
 * Text fitted to a label, as the printed labels fit theirs, by shrinking its font 6% a step
 * until nothing overflows.
 *
 * A `.fit` box starts its name at the size in its `data-base` (millimetres), with the details at
 * 68% of it, and shrinks both until they fit the box. It gives up after 45 steps (about a
 * sixteenth of the starting size), or before its name would go below a `data-min`, and then
 * overflows instead.
 *
 * A `.fit-line` element is one line of text (a caption, a label's band or foot) that shrinks
 * the same way to its width alone, from its `data-base` and never below its `data-min`: a line
 * box is as tall as the line it sits on whatever its text's size, so its height says nothing.
 *
 * Both answer whether the text fits, so a page can list what it could not fit legibly.
 */

/** Steps of shrinking before a box is left as it is. */
export const MAX_STEPS = 45;
/** The step each shrink takes. */
const STEP = 0.94;

/** A size from a `data-` attribute in millimetres, or `fallback` when it has none. */
const millimetres = (value: string | undefined, fallback: number) => Number(value) || fallback;

/** Fit a `.fit` box's name (`.nm`) and details (`.dt`) to it; whether they fit. */
export function fit(box: HTMLElement): boolean {
  const base = millimetres(box.dataset.base, 4);
  const least = millimetres(box.dataset.min, 0);
  const name = box.querySelector<HTMLElement>(".nm");
  const details = box.querySelector<HTMLElement>(".dt");
  const size = (scale: number) => {
    if (name) name.style.fontSize = `${base * scale}mm`;
    if (details) details.style.fontSize = `${base * scale * 0.68}mm`;
  };
  let scale = 1;
  size(scale);
  for (let step = 0; step < MAX_STEPS && overflows(box) && base * scale * STEP >= least; step++) {
    scale *= STEP;
    size(scale);
  }
  return !overflows(box);
}

/** Fit a `.fit-line` element's text to its width; whether it fits. */
export function fitLine(line: HTMLElement): boolean {
  const base = millimetres(line.dataset.base, 4);
  const least = millimetres(line.dataset.min, 0);
  let size = base;
  line.style.fontSize = `${size}mm`;
  for (let step = 0; step < MAX_STEPS && wide(line) && size * STEP >= least; step++) {
    size *= STEP;
    line.style.fontSize = `${size}mm`;
  }
  return !wide(line);
}

/** Whether an element's content is wider than the element, by more than a pixel's rounding. */
const wide = (element: HTMLElement): boolean => element.scrollWidth > element.clientWidth + 1;

/** Whether a box's content is taller or wider than the box, by more than a pixel's rounding. */
const overflows = (box: HTMLElement): boolean => box.scrollHeight > box.clientHeight + 1 || wide(box);
