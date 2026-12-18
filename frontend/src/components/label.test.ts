import { render } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import type { LabelFace } from "../lib/drawing";
import Label from "./Label.svelte";

const FACE: LabelFace = {
  band: "1", colour: "#e8a33d", tag: "", name: "Kitchen", details: "Hob and oven", foot: "B16 · L1",
  width: 17.5, bandHeight: 6.5, footHeight: 4.4, base: 5, vertical: false, ink: "#111111",
};

/**
 * Fake the layout jsdom does not do: a `.fit` box 100 pixels high whose content measures
 * `perMm` pixels for each millimetre of its name's font size and each character of its name.
 */
function measure(perMm: number): void {
  const fake = (name: string, get: (box: HTMLElement) => number) =>
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("fit") ? get(this) : 0;
      },
    });
  fake("clientHeight", () => 100);
  fake("clientWidth", () => 100);
  fake("scrollWidth", () => 100);
  fake("scrollHeight", (box) => {
    const name = box.querySelector<HTMLElement>(".nm")!;
    return parseFloat(name.style.fontSize || "0") * perMm * name.textContent!.length;
  });
}

afterEach(() => {
  for (const name of ["clientHeight", "clientWidth", "scrollWidth", "scrollHeight"]) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
});

const nameSize = (container: HTMLElement) => parseFloat(container.querySelector<HTMLElement>(".nm")!.style.fontSize);

describe("Label", () => {
  it("fits its text to the room it has, and again when the text changes", async () => {
    measure(4);
    const { container, rerender } = render(Label, { face: FACE, left: 0, title: "1 Kitchen", selected: false, onselect: () => {} });
    // 5 mm × 4 × 7 characters is 140 pixels: shrunk until it is no more than 101.
    const fitted = nameSize(container);
    expect(fitted).toBeLessThan(5);
    expect(fitted * 4 * 7).toBeLessThanOrEqual(101);

    await rerender({ face: { ...FACE, name: "Kitchen and utility" } });
    expect(nameSize(container)).toBeLessThan(fitted);
    expect(nameSize(container) * 4 * 19).toBeLessThanOrEqual(101);
  });
});
