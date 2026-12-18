import { describe, expect, it } from "vitest";
import { MAX_STEPS, fit } from "./fit";

/**
 * A `.fit` box whose content measures `content(size)` pixels high for the name's font size in
 * millimetres, in a box `room` pixels high; jsdom lays nothing out, so the sizes are faked.
 */
function box(room: number, content: (size: number) => number, { details = true, base = "5" } = {}): HTMLElement {
  const element = document.createElement("span");
  element.className = "fit";
  if (base) element.dataset.base = base;
  element.innerHTML = `<span class="nm">Kitchen</span>${details ? '<span class="dt">Hob and oven</span>' : ""}`;
  const name = element.querySelector<HTMLElement>(".nm")!;
  Object.defineProperty(element, "clientHeight", { value: room });
  Object.defineProperty(element, "clientWidth", { value: 100 });
  Object.defineProperty(element, "scrollWidth", { value: 100 });
  Object.defineProperty(element, "scrollHeight", { get: () => content(parseFloat(name.style.fontSize)) });
  return element;
}

const size = (element: HTMLElement, part: string) => parseFloat(element.querySelector<HTMLElement>(part)!.style.fontSize);

describe("fit", () => {
  it("starts at the base size and leaves text that fits there", () => {
    const element = box(100, () => 50);
    fit(element);
    expect(size(element, ".nm")).toBe(5);
    expect(size(element, ".dt")).toBeCloseTo(3.4);
  });

  it("shrinks name and details by 6% a step until they fit", () => {
    const element = box(100, (mm) => mm * 25);
    fit(element);
    const name = size(element, ".nm");
    expect(name * 25).toBeLessThanOrEqual(101);
    expect((name / 0.94) * 25).toBeGreaterThan(101);
    expect(size(element, ".dt") / name).toBeCloseTo(0.68);
  });

  it("gives up after its last step, and starts from 4 mm without a base", () => {
    const element = box(10, () => 1000, { details: false, base: "" });
    fit(element);
    expect(size(element, ".nm")).toBeCloseTo(4 * 0.94 ** MAX_STEPS);
  });
});
