import { describe, expect, it } from "vitest";
import { device, SITE_DETAIL } from "../../testing";
import type { Device } from "../api";
import { INK, NO_GROUP_COLOUR } from "../drawing";
import { equipment, legend, mapRows, table, tips } from "./doormap";
import { TWO_PANELS, WITH_SOURCES } from "./testing";

const hall = SITE_DETAIL.panels[0]!;
/** The sample site with one device changed or added. */
const withDevice = (changed: Device) => ({
  ...SITE_DETAIL,
  devices: [...SITE_DETAIL.devices.filter((d) => d.id !== changed.id), changed],
});

describe("mapRows", () => {
  it("draws each row's devices in their colours and hatches every free module", () => {
    const [top, bottom] = mapRows(SITE_DETAIL, hall);
    expect(top!.number).toBe(1);
    expect(top!.cells.slice(0, 4)).toEqual([
      { position: 0, span: 2, band: "RCD 1", colour: "#e8a33d", ink: INK.dark, name: "", free: false },
      { position: 2, span: 1, band: "1", colour: "#e8a33d", ink: INK.dark, name: "", free: false },
      { position: 3, span: 2, band: "Hob", colour: "#e8a33d", ink: INK.dark, name: "", free: false },
      { position: 5, span: 1, band: "", colour: "", ink: "", name: "", free: true },
    ]);
    expect(top!.cells).toHaveLength(3 + 7);
    expect(bottom!.cells.map((cell) => [cell.position, cell.band || null])).toEqual([
      [0, "3"],
      [1, null],
      [2, "Main switch"],
      [4, null],
      [5, null],
      [6, null],
      [7, null],
    ]);
    expect(bottom!.cells[2]!).toMatchObject({ colour: NO_GROUP_COLOUR, ink: INK.light });
  });

  it("draws each row as long as its modules beside the panel's widest row", () => {
    const [top, bottom] = mapRows(SITE_DETAIL, hall);
    expect([top!.row.modules, bottom!.row.modules]).toEqual([12, 8]);
    expect([top!.share, bottom!.share]).toEqual([1, 8 / 12]);
  });

  it("names a device wider than a module when its name is not already its label", () => {
    const named = withDevice({ ...SITE_DETAIL.devices[2]!, display_label: "2" });
    expect(mapRows(named, hall)[0]!.cells[2]).toMatchObject({ band: "2", name: "Hob" });
  });
});

describe("legend", () => {
  it("lists what each RCD protects, the RCBOs by colour, and what no RCD protects", () => {
    const second = device({ id: 25, row_id: 11, position: 4, kind: "rcbo", display_label: "4", group: 25, group_colour: "#5b6770" });
    const lonely = device({ id: 26, row_id: 11, position: 5, kind: "rcd", display_label: "RCD 2", group: 26, group_colour: "#5b8fd1" });
    expect(legend({ ...SITE_DETAIL, devices: [...SITE_DETAIL.devices, second, lonely] })).toEqual([
      { colour: "#e8a33d", text: "RCD 1: protects 1, Hob" },
      { colour: "#5b8fd1", text: "RCD 2: protects nothing yet" },
      { colour: "#5b6770", text: "RCBO, its own RCD built in: 3, 4" },
      { colour: NO_GROUP_COLOUR, text: "Not behind an RCD" },
    ]);
  });

  it("leaves out what no RCD protects when everything is behind one", () => {
    const protectedOnly = { ...SITE_DETAIL, devices: SITE_DETAIL.devices.filter((d) => d.group !== null) };
    expect(legend(protectedOnly).map((entry) => entry.text)).not.toContain("Not behind an RCD");
  });
});

describe("door map on a site of more than one panel", () => {
  it("names the panel in the legend wherever a label could mean either", () => {
    expect(legend(TWO_PANELS).map((entry) => entry.text)).toEqual([
      "Hall · RCD 1: protects 1, Hob; Shed · 2",
      "Shed · RCD 1: protects 1",
      "RCBO, its own RCD built in: Hall · 3; Shed · 3",
      "Not behind an RCD",
    ]);
  });

  it("puts the table's lines under their panel and names the panel of an RCD in another one", () => {
    const groups = table(TWO_PANELS);
    expect(groups.map((group) => group.heading)).toEqual(["Hall", "Shed"]);
    expect(groups[1]!.lines.map((line) => [line.label, line.rcd])).toEqual([
      ["RCD 1", "–"],
      ["1", "RCD 1"],
      ["2", "Hall · RCD 1"],
      ["3", "own"],
    ]);
    expect(groups[0]!.lines.find((line) => line.label === "1")!.rcd).toBe("RCD 1");
  });
});

describe("table", () => {
  it("lists every device in rail order with its details, equipment, protecting RCD and phase", () => {
    const groups = table(SITE_DETAIL);
    // One panel has devices, so the table has no headings and the empty Shed none at all.
    expect(groups.map((group) => [group.panel.name, group.heading])).toEqual([["Hall", ""]]);
    expect(groups[0]!.lines.map(({ device: _, ...line }) => line)).toEqual([
      {
        colour: "#e8a33d",
        label: "RCD 1",
        name: "RCD",
        details: "Protects 1, Hob",
        equipment: "RCD 4P 40 A 30 mA type A",
        rcd: "–",
        phase: "3-phase",
      },
      // Its sticker prints L1, which a crossed feed brings from the grid's L3.
      { colour: "#e8a33d", label: "1", name: "Kitchen", details: "", equipment: "Breaker B16", rcd: "RCD 1", phase: "L1 (site L3)" },
      { colour: "#e8a33d", label: "Hob", name: "Hob", details: "Induction", equipment: "Breaker 3P", rcd: "RCD 1", phase: "3-phase" },
      { colour: "#5b6770", label: "3", name: "Garden", details: "", equipment: "RCBO C10 30 mA", rcd: "own", phase: "L2" },
      {
        colour: NO_GROUP_COLOUR,
        label: "Main switch",
        name: "Main switch",
        details: "",
        equipment: "Isolator 4P",
        rcd: "–",
        phase: "",
      },
    ]);
  });

  it("shows details whatever the stickers' setting, but not when they only repeat the name", () => {
    const hidden = { ...SITE_DETAIL, show_details: false };
    expect(table(hidden)[0]!.lines.find((line) => line.label === "Hob")!.details).toBe("Induction");
    const echo = withDevice({ ...SITE_DETAIL.devices[1]!, details: "Kitchen" });
    expect(table(echo)[0]!.lines.find((line) => line.label === "1")!.details).toBe("");
  });

  it("adds the make and model after what a device is", () => {
    expect(equipment({ ...SITE_DETAIL.devices[1]!, make_model: "Hager MCN116" })).toBe("Breaker B16, Hager MCN116");
    expect(equipment({ ...SITE_DETAIL.devices[1]!, rating: "", make_model: "Hager MCN116" })).toBe("Breaker, Hager MCN116");
  });
});

describe("tips", () => {
  it("explains RCDs, warns of each panel's second sources and prints the owner's isolation instructions", () => {
    expect(tips(WITH_SOURCES).map((tip) => tip.title)).toEqual([
      "An RCD tripped?",
      "Test the RCDs",
      "Hall: Second power sources: Home battery and inverter",
      "Shed: Second power source: generator",
      "Isolation",
    ]);
    expect(tips(WITH_SOURCES).at(-1)!.text).toBe("Switch off the backup unit first.");
  });

  it("says how to read a surge protector, and skips what the site has none of", () => {
    const spd = device({ id: 40, row_id: 10, position: 6, kind: "spd", name: "Surge" });
    const site = {
      ...SITE_DETAIL,
      isolation_instructions: "",
      panels: SITE_DETAIL.panels.map((panel) => ({ ...panel, needs_warning: false })),
      devices: [SITE_DETAIL.devices[4]!, spd],
    };
    expect(tips(site)).toEqual([
      { title: "Surge protector", text: "Its status window shows green while it protects. A red window means a cartridge to replace." },
    ]);
  });
});
