import { fireEvent } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { pannable } from "./pan";

describe("pannable", () => {
  it("scrolls the content along with a drag, and stops when the button is let go", async () => {
    const view = document.createElement("div");
    document.body.append(view);
    const action = pannable(view)!;
    view.scrollLeft = 100;
    view.scrollTop = 50;

    await fireEvent.pointerDown(view, { button: 0, clientX: 200, clientY: 200 });
    expect(view.classList.contains("panning")).toBe(true);
    await fireEvent.pointerMove(window, { clientX: 170, clientY: 180 });
    expect([view.scrollLeft, view.scrollTop]).toEqual([130, 70]);
    await fireEvent.pointerUp(window);
    expect(view.classList.contains("panning")).toBe(false);
    await fireEvent.pointerMove(window, { clientX: 0, clientY: 0 });
    expect([view.scrollLeft, view.scrollTop]).toEqual([130, 70]);

    await fireEvent.pointerDown(view, { button: 2, clientX: 200, clientY: 200 });
    await fireEvent.pointerMove(window, { clientX: 100, clientY: 100 });
    expect([view.scrollLeft, view.scrollTop]).toEqual([130, 70]);

    await fireEvent.pointerDown(view, { button: 0, clientX: 200, clientY: 200 });
    await fireEvent.pointerCancel(window);
    await fireEvent.pointerMove(window, { clientX: 100, clientY: 100 });
    expect([view.scrollLeft, view.scrollTop]).toEqual([130, 70]);

    action.destroy!();
    await fireEvent.pointerDown(view, { button: 0, clientX: 200, clientY: 200 });
    expect(view.classList.contains("panning")).toBe(false);
    view.remove();
  });
});
