/**
 * Text fitted to a label, as the printed labels fit theirs: a `.fit` box starts its name at
 * the size in its `data-base` (millimetres), with the details at 68% of it, and shrinks both by
 * 6% a step until nothing overflows the box, giving up after 45 steps (about a sixteenth of the
 * starting size) so a label with too much text stays legible and overflows instead.
 */

/** Steps of shrinking before a box is left as it is. */
export const MAX_STEPS = 45;

/** Fit a `.fit` box's name (`.nm`) and details (`.dt`) to it. */
export function fit(box: HTMLElement): void {
  const base = Number(box.dataset.base) || 4;
  const name = box.querySelector<HTMLElement>(".nm");
  const details = box.querySelector<HTMLElement>(".dt");
  const size = (scale: number) => {
    if (name) name.style.fontSize = `${base * scale}mm`;
    if (details) details.style.fontSize = `${base * scale * 0.68}mm`;
  };
  let scale = 1;
  size(scale);
  for (let step = 0; step < MAX_STEPS && overflows(box); step++) {
    scale *= 0.94;
    size(scale);
  }
}

/** Whether a box's content is taller or wider than the box, by more than a pixel's rounding. */
const overflows = (box: HTMLElement): boolean =>
  box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1;
