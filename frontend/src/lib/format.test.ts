import { describe, expect, it } from "vitest";
import { moment } from "./format";

describe("moment", () => {
  it("writes the day first and the time on a 24-hour clock", () => {
    // The hour and even the day depend on the machine's time zone, so only the shape is fixed.
    expect(moment("2026-10-18T12:05:00Z")).toMatch(/^\d{1,2} [A-Z][a-z]{2} 2026, \d{2}:\d{2}$/);
  });
});
