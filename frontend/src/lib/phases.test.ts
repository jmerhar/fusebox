import { describe, expect, it } from "vitest";
import { assign, supplied } from "./phases";

const NAMES = ["L1", "L2", "L3"];

describe("phase maps", () => {
  it("reads each phase as itself without a map", () => {
    expect(NAMES.map((name) => supplied(null, name))).toEqual(NAMES);
    expect(supplied({ L1: "L2", L2: "L3", L3: "L1" }, "L1")).toBe("L2");
  });

  it("swaps two phases to keep a permutation", () => {
    expect(assign(null, NAMES, "L1", "L2")).toEqual({ L1: "L2", L2: "L1", L3: "L3" });
  });

  it("builds a rotation, which is not its own inverse, a swap at a time", () => {
    const swapped = assign(null, NAMES, "L1", "L2");
    // L2 takes L3; L3, which had it, takes what L2 had (L1).
    expect(assign(swapped, NAMES, "L2", "L3")).toEqual({ L1: "L2", L2: "L3", L3: "L1" });
  });

  it("is no map once every phase is itself again, or when nothing changes", () => {
    expect(assign({ L1: "L2", L2: "L1", L3: "L3" }, NAMES, "L1", "L1")).toBeNull();
    expect(assign(null, NAMES, "L3", "L3")).toBeNull();
  });

  it("works with the site's own phase names", () => {
    expect(assign(null, ["R", "S", "T"], "T", "R")).toEqual({ R: "T", S: "S", T: "R" });
  });
});
