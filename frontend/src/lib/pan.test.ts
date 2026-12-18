import { fireEvent } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PAN_STEP, pannable } from "./pan";

/** A scrolled view 300 × 200 pixels inside its scroll bars, at the page's top-left corner. */
let view: HTMLDivElement;
let action: { destroy?: () => void };

beforeEach(() => {
  view = document.createElement("div");
  Object.defineProperties(view, { clientWidth: { value: 300 }, clientHeight: { value: 200 } });
  document.body.append(view);
  action = pannable(view) ?? {};
  view.scrollLeft = 100;
  view.scrollTop = 50;
});

afterEach(() => {
  action.destroy?.();
  view.remove();
});

const mouse = { pointerType: "mouse", button: 0, buttons: 1 };
const scrolled = () => [view.scrollLeft, view.scrollTop];

describe("pannable", () => {
  it("scrolls the content along with a mouse drag, and stops when the button is let go", async () => {
    await fireEvent.pointerDown(view, { ...mouse, clientX: 200, clientY: 150 });
    expect(view.classList.contains("panning")).toBe(true);
    await fireEvent.pointerMove(window, { ...mouse, clientX: 170, clientY: 130 });
    expect(scrolled()).toEqual([130, 70]);
    await fireEvent.pointerUp(window);
    expect(view.classList.contains("panning")).toBe(false);
    await fireEvent.pointerMove(window, { ...mouse, clientX: 0, clientY: 0 });
    expect(scrolled()).toEqual([130, 70]);
  });

  it("stops when the button turns out to be up, as after a release outside the window", async () => {
    await fireEvent.pointerDown(view, { ...mouse, clientX: 200, clientY: 150 });
    await fireEvent.pointerMove(window, { ...mouse, buttons: 0, clientX: 100, clientY: 100 });
    expect(scrolled()).toEqual([100, 50]);
    expect(view.classList.contains("panning")).toBe(false);
    await fireEvent.pointerMove(window, { ...mouse, clientX: 50, clientY: 50 });
    expect(scrolled()).toEqual([100, 50]);
  });

  it("leaves other buttons, touch, the scroll bars and a cancelled drag alone", async () => {
    for (const press of [
      { ...mouse, button: 2, clientX: 200, clientY: 150 },
      { ...mouse, pointerType: "touch", clientX: 200, clientY: 150 },
      { ...mouse, clientX: 305, clientY: 150 },
      { ...mouse, clientX: 200, clientY: 205 },
    ]) {
      await fireEvent.pointerDown(view, press);
      await fireEvent.pointerMove(window, { ...mouse, clientX: 0, clientY: 0 });
      expect(scrolled()).toEqual([100, 50]);
    }
    await fireEvent.pointerDown(view, { ...mouse, clientX: 200, clientY: 150 });
    await fireEvent.pointerCancel(window);
    await fireEvent.pointerMove(window, { ...mouse, clientX: 0, clientY: 0 });
    expect(scrolled()).toEqual([100, 50]);
  });

  it("moves the view with the arrow keys, a step at a time, and leaves other keys alone", async () => {
    expect(await fireEvent.keyDown(view, { key: "ArrowRight" })).toBe(false);
    expect(scrolled()).toEqual([100 + PAN_STEP, 50]);
    await fireEvent.keyDown(view, { key: "ArrowDown" });
    expect(scrolled()).toEqual([100 + PAN_STEP, 50 + PAN_STEP]);
    await fireEvent.keyDown(view, { key: "ArrowLeft" });
    await fireEvent.keyDown(view, { key: "ArrowUp" });
    expect(scrolled()).toEqual([100, 50]);
    // Keys with a modifier keep the browser's meaning, and others pass through untouched.
    expect(await fireEvent.keyDown(view, { key: "ArrowRight", altKey: true })).toBe(true);
    expect(await fireEvent.keyDown(view, { key: "ArrowRight", ctrlKey: true })).toBe(true);
    expect(await fireEvent.keyDown(view, { key: "ArrowRight", metaKey: true })).toBe(true);
    expect(await fireEvent.keyDown(view, { key: "a" })).toBe(true);
    expect(scrolled()).toEqual([100, 50]);
  });

  it("stops listening when the element goes", async () => {
    action.destroy?.();
    await fireEvent.pointerDown(view, { ...mouse, clientX: 200, clientY: 150 });
    expect(view.classList.contains("panning")).toBe(false);
    await fireEvent.keyDown(view, { key: "ArrowRight" });
    expect(scrolled()).toEqual([100, 50]);
  });
});
