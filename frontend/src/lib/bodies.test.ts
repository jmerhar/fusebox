import { describe, expect, it } from "vitest";
import { forKind, newDevice } from "./bodies";

describe("forKind", () => {
  const everything = newDevice({ row_id: 10, position: 0, kind: "rcd" });
  const filled = { ...everything, sensitivity_ma: 30, rcd_type: "A" as const, colour: "#123456", spd_type: "2" as const, spd_config: "3+1" as const, spd_signalling: true };

  it("keeps an RCD's fields on an RCD or RCBO, and drops a surge protector's", () => {
    for (const kind of ["rcd", "rcbo"] as const) {
      expect(forKind({ ...filled, kind })).toMatchObject({
        sensitivity_ma: 30, rcd_type: "A", colour: "#123456", spd_type: null, spd_config: null, spd_signalling: false,
      });
    }
  });

  it("keeps a surge protector's fields on one, and drops an RCD's", () => {
    expect(forKind({ ...filled, kind: "spd" })).toMatchObject({
      sensitivity_ma: null, rcd_type: null, colour: null, spd_type: "2", spd_config: "3+1", spd_signalling: true,
    });
  });

  it("drops both from any other kind, the group's colour included", () => {
    expect(forKind({ ...filled, kind: "breaker" })).toMatchObject({
      sensitivity_ma: null, rcd_type: null, colour: null, spd_type: null, spd_config: null, spd_signalling: false,
    });
  });
});
