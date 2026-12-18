import { afterEach, describe, expect, it, vi } from "vitest";
import { LINK_LIFETIME_MS, saveFile } from "./download";

describe("saveFile", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("clicks a link to the text under the name, and lets the link go afterwards", async () => {
    vi.useFakeTimers();
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => (blobs.push(blob), "blob:saved"));
    URL.revokeObjectURL = vi.fn();
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });

    saveFile("cabin.fusebox.json", '{"a": 1}');

    expect(clicked.map((link) => [link.href, link.download])).toEqual([["blob:saved", "cabin.fusebox.json"]]);
    expect(blobs[0]!.type).toBe("application/json");
    expect(await blobs[0]!.text()).toBe('{"a": 1}');
    vi.advanceTimersByTime(LINK_LIFETIME_MS - 1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:saved");
  });
});
