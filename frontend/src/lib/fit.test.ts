import { describe, expect, it } from "vitest";
import { MAX_STEPS, fit, fitLine } from "./fit";

/**
 * A `.fit` box whose content measures `content(size)` pixels high for the name's font size in
 * millimetres, in a box `room` pixels high; jsdom lays nothing out, so the sizes are faked.
 */
function box(room: number, content: (size: number) => number, { details = true, base = "5", min = "" } = {}): HTMLElement {
  const element = document.createElement("span");
  element.className = "fit";
  if (base) element.dataset.base = base;
  if (min) element.dataset.min = min;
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
    expect(fit(element)).toBe(true);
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
    expect(fit(element)).toBe(false);
    expect(size(element, ".nm")).toBeCloseTo(4 * 0.94 ** MAX_STEPS);
  });

  it("stops before its name goes below its least size, and says it does not fit", () => {
    const element = box(100, (mm) => mm * 50, { min: "3" });
    expect(fit(element)).toBe(false);
    const name = size(element, ".nm");
    expect(name).toBeGreaterThanOrEqual(3);
    expect(name * 0.94).toBeLessThan(3);
    // Room enough at its least size, it fits.
    expect(fit(box(100, (mm) => mm * 30, { min: "3" }))).toBe(true);
  });
});

/**
 * A `.fit-line` element `room` pixels wide whose text measures `content(size)` pixels wide for
 * its font size in millimetres, and always taller than it: its height plays no part.
 */
function line(room: number, content: (size: number) => number, { base = "2.3", min = "1.2" } = {}): HTMLElement {
  const element = document.createElement("div");
  element.className = "fit-line";
  element.textContent = "Hall · Row 1 · modules 1–4";
  if (base) element.dataset.base = base;
  if (min) element.dataset.min = min;
  Object.defineProperty(element, "clientWidth", { value: room });
  Object.defineProperty(element, "clientHeight", { value: 5 });
  Object.defineProperty(element, "scrollHeight", { value: 50 });
  Object.defineProperty(element, "scrollWidth", { get: () => content(parseFloat(element.style.fontSize)) });
  return element;
}

describe("fitLine", () => {
  it("shrinks a line by 6% a step until it is no wider than its room, whatever its height", () => {
    const element = line(100, (mm) => mm * 60);
    expect(fitLine(element)).toBe(true);
    const fitted = parseFloat(element.style.fontSize);
    expect(fitted * 60).toBeLessThanOrEqual(101);
    expect((fitted / 0.94) * 60).toBeGreaterThan(101);
    const roomy = line(100, (mm) => mm * 10);
    expect(fitLine(roomy)).toBe(true);
    expect(roomy.style.fontSize).toBe("2.3mm");
  });

  it("goes no smaller than its least size, and then says it does not fit", () => {
    const element = line(100, (mm) => mm * 200);
    expect(fitLine(element)).toBe(false);
    const fitted = parseFloat(element.style.fontSize);
    expect(fitted).toBeGreaterThanOrEqual(1.2);
    expect(fitted * 0.94).toBeLessThan(1.2);
  });

  it("starts from 4 mm without a base, and stops after its last step without a least size", () => {
    const element = line(1, () => 1000, { base: "", min: "" });
    expect(fitLine(element)).toBe(false);
    expect(parseFloat(element.style.fontSize)).toBeCloseTo(4 * 0.94 ** MAX_STEPS);
  });
});
