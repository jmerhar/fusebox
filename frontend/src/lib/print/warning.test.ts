import { describe, expect, it } from "vitest";
import type { SiteDetail } from "../api";
import { cupboards } from "../labels";
import { node, WITH_SOURCES } from "./testing";
import { sourceNames, warningFor, warnings } from "./warning";

/** `WITH_SOURCES` with the Hall and the Shed in one "Meter cupboard". */
const TOGETHER: SiteDetail = {
  ...WITH_SOURCES,
  panels: WITH_SOURCES.panels.map((panel) => (panel.id === 5 ? panel : { ...panel, cupboard: "Meter cupboard" })),
  cupboards: [
    { name: "Meter cupboard", panel_ids: [1, 2], needs_warning: true, warning_sources: [32, 33, 34], backup_sourced: true },
    WITH_SOURCES.cupboards[2]!,
  ],
};

describe("sourceNames", () => {
  it("names each source by its name, else its kind, once, skipping ids the site lacks", () => {
    expect(sourceNames(WITH_SOURCES, [32, 33])).toBe("Home battery and inverter");
    const twins = { ...WITH_SOURCES, nodes: [...WITH_SOURCES.nodes, node(36, "battery", "Home battery")] };
    expect(sourceNames(twins, [32, 36, 99, 34])).toBe("Home battery and generator");
  });
});

describe("warnings", () => {
  it("warns on exactly the cupboards that need it, naming the sources behind each", () => {
    expect(warnings(WITH_SOURCES).map((w) => [w.cupboard.name, w.title])).toEqual([
      ["Hall", "Second power sources: Home battery and inverter"],
      ["Shed", "Second power source: generator"],
    ]);
  });

  it("gives a cupboard of several panels one warning, naming every source behind any of them", () => {
    expect(warnings(TOGETHER).map((w) => [w.cupboard.name, w.title, w.body])).toEqual([
      [
        "Meter cupboard",
        "Second power sources: Home battery, inverter and generator",
        "Switching off the grid supply does not make this cupboard dead: the backup unit keeps it live.",
      ],
    ]);
  });

  it("says a backup unit keeps a cupboard live when it is on a source's path upstream of one", () => {
    const [backed, plain] = warnings(WITH_SOURCES);
    expect(backed!.body).toBe("Switching off the grid supply does not make this panel dead: the backup unit keeps it live.");
    expect(plain!.body).toBe("This panel can be live from it with its supply switched off.");
    const [hall, shed] = cupboards(WITH_SOURCES);
    const [hallDetail, shedDetail] = WITH_SOURCES.cupboards;
    const unsourced = warningFor({ ...WITH_SOURCES, cupboards: [{ ...hallDetail!, backup_sourced: false }] }, hall!)!;
    expect(unsourced.body).toBe("This panel can be live from them with its supply switched off.");
    const two = warningFor({ ...WITH_SOURCES, cupboards: [{ ...shedDetail!, warning_sources: [33, 34] }] }, shed!)!;
    expect(two.body).toBe("This panel can be live from them with its supply switched off.");
    const named = warningFor({ ...TOGETHER, cupboards: [{ ...TOGETHER.cupboards[0]!, backup_sourced: false }] }, cupboards(TOGETHER)[0]!)!;
    expect(named.body).toBe("This cupboard can be live from them with its supply switched off.");
  });

  it("gives none for a cupboard that needs none, or that the API's answer does not list", () => {
    const [, , barn] = cupboards(WITH_SOURCES);
    expect(warningFor(WITH_SOURCES, barn!)).toBeUndefined();
    expect(warningFor({ ...WITH_SOURCES, cupboards: [] }, barn!)).toBeUndefined();
  });

  it("carries the owner's isolation instructions as written, and none when none are written", () => {
    expect(warnings(WITH_SOURCES)[0]!.instructions).toBe("Switch off the backup unit first.");
    expect(warnings({ ...WITH_SOURCES, isolation_instructions: "" })[0]!.instructions).toBe("");
  });
});
