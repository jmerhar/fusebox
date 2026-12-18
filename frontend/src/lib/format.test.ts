import { describe, expect, it } from "vitest";
import { moment } from "./format";

describe("moment", () => {
  it("writes the day first and the time on a 24-hour clock", () => {
    expect(moment("2026-10-18T12:05:00Z")).toMatch(/^18 Oct 2026, \d{2}:05$/);
  });
});
