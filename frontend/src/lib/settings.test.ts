import { describe, expect, it } from "vitest";
import { SITE } from "../testing";
import { settings, settingsIn } from "./settings";

describe("settings", () => {
  it("carries every setting the API takes back, from the revision read, and nothing else", () => {
    expect(settings({ ...SITE, updated_at: "2026-12-01T00:00:00Z" })).toEqual({
      name: "Farmhouse",
      phase_names: ["L1", "L2", "L3"],
      show_details: true,
      show_phase: true,
      show_rating: true,
      default_template_id: 1,
      isolation_instructions: "Switch off the backup unit first.",
      nudge_x_mm: 1.5,
      nudge_y_mm: -0.5,
      revision: 4,
    });
  });

  it("puts the changes on top", () => {
    expect(settings(SITE, { nudge_y_mm: 3, name: "Barn" })).toMatchObject({ name: "Barn", nudge_x_mm: 1.5, nudge_y_mm: 3 });
  });

  it("leaves the revision out of the settings a site is made or changed with, and copies the phases", () => {
    const held = settingsIn(SITE);
    expect(held).not.toHaveProperty("revision");
    expect(held).toMatchObject({ isolation_instructions: "Switch off the backup unit first.", nudge_y_mm: -0.5 });
    expect(held.phase_names).toEqual(SITE.phase_names);
    expect(held.phase_names).not.toBe(SITE.phase_names);
  });
});
