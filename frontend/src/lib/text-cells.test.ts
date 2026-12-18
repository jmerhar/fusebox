import { describe, expect, it } from "vitest";
import counts from "../fixtures/text-cells.json";
import { CHAR_WIDTH, textWidth } from "./diagram";

describe("textWidth", () => {
  it("counts the cells of each text in the shared list as the backend does", () => {
    expect(counts.length).toBeGreaterThan(50);
    for (const [text, cells] of counts as [string, number][]) {
      expect(textWidth(text, 1) / CHAR_WIDTH, JSON.stringify(text)).toBeCloseTo(cells, 9);
    }
  });
});
