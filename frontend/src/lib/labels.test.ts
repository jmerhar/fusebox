import { describe, expect, it } from "vitest";
import { device, SITE_DETAIL } from "../testing";
import type { Device, SiteDetail } from "./api";
import {
  clashes,
  clashText,
  cupboardNamed,
  cupboardOf,
  cupboards,
  labelIn,
  labelsByCupboard,
  manyCupboards,
  protectsText,
  siteLabel,
  siteTitle,
} from "./labels";
import { TWO_PANELS } from "./print/testing";

const byId = (id: number, site: SiteDetail = TWO_PANELS) => site.devices.find((d) => d.id === id)!;
const [hall, shed] = TWO_PANELS.panels as [(typeof TWO_PANELS.panels)[0], (typeof TWO_PANELS.panels)[0]];
/** The two panels in one cupboard. */
const TOGETHER: SiteDetail = { ...TWO_PANELS, panels: TWO_PANELS.panels.map((panel) => ({ ...panel, cupboard: "Meter cupboard" })) };

describe("cupboards", () => {
  it("makes one cupboard of the panels sharing a name, and one of each panel without", () => {
    const site: SiteDetail = {
      ...TWO_PANELS,
      panels: [
        { ...hall, cupboard: "Meter cupboard" },
        { ...shed, cupboard: "" },
        { ...shed, id: 7, name: "Annex", position: 2, cupboard: "Meter cupboard", rows: [] },
      ],
    };
    expect(cupboards(site).map((each) => [each.name, each.panels.map((panel) => panel.name)])).toEqual([
      ["Meter cupboard", ["Hall", "Annex"]],
      ["Shed", ["Shed"]],
    ]);
    expect(cupboardOf(site, site.panels[2]!).name).toBe("Meter cupboard");
    expect(cupboardNamed(site, "Shed")!.name).toBe("Shed");
    expect(cupboardNamed(site, "Nowhere")!.name).toBe("Meter cupboard");
    expect(cupboardNamed(site, null)!.name).toBe("Meter cupboard");
    expect(cupboardNamed({ ...site, panels: [] }, null)).toBeUndefined();
  });
});

describe("protectsText", () => {
  it("lists an RCD's own cupboard's labels plainly and another cupboard's after its name", () => {
    // The Hall's RCD 1 protects 1 and Hob in the Hall, and 2 in the Shed.
    expect(protectsText(TWO_PANELS, byId(20))).toBe("1, Hob; Shed · 2");
    // The Shed's RCD 1, seen from the Shed, protects its own 1.
    expect(protectsText(TWO_PANELS, byId(50))).toBe("1");
    // In one cupboard, the labels are all its own.
    expect(protectsText(TOGETHER, byId(20, TOGETHER))).toBe("1, Hob, 2");
  });

  it("never merges same-numbered labels of two cupboards into one range", () => {
    const numbered = {
      ...TWO_PANELS,
      devices: TWO_PANELS.devices.map((d) => (d.id === 22 ? { ...d, display_label: "2" } : d.id === 52 ? { ...d, display_label: "3" } : d)),
    };
    expect(protectsText(numbered, byId(20))).toBe("1, 2; Shed · 3");
  });

  it("leaves out devices without a label, and is empty when it protects nothing", () => {
    const unlabelled = { ...TWO_PANELS, devices: TWO_PANELS.devices.map((d) => (d.id === 52 ? { ...d, display_label: "" } : d)) };
    expect(protectsText(unlabelled, byId(20))).toBe("1, Hob");
    expect(protectsText(SITE_DETAIL, { ...byId(20), protects: [] })).toBe("");
  });
});

describe("labelsByCupboard and labelIn", () => {
  it("names every cupboard's labels where more than one cupboard has devices and none is home", () => {
    expect(manyCupboards(TWO_PANELS)).toBe(true);
    expect(manyCupboards(TOGETHER)).toBe(false);
    expect(manyCupboards(SITE_DETAIL)).toBe(false);
    expect(labelsByCupboard(TWO_PANELS, [byId(21), byId(51)])).toBe("Hall · 1; Shed · 1");
    expect(labelsByCupboard(SITE_DETAIL, [byId(21)])).toBe("1");
    expect(labelIn(TWO_PANELS, byId(50))).toBe("Shed · RCD 1");
    expect(labelIn(TWO_PANELS, byId(50), cupboardOf(TWO_PANELS, shed))).toBe("RCD 1");
    expect(labelIn(TWO_PANELS, byId(20), cupboardOf(TWO_PANELS, shed))).toBe("Hall · RCD 1");
    expect(labelIn(SITE_DETAIL, byId(20), cupboardOf(SITE_DETAIL, hall))).toBe("RCD 1");
    expect(labelIn(TOGETHER, byId(20, TOGETHER))).toBe("RCD 1");
  });
});

describe("siteLabel and siteTitle", () => {
  it("names the cupboard only of a label another cupboard's device shows too", () => {
    // Both cupboards have an RCD 1 and a 1; only the Hall has a Hob, and only the Shed a 2.
    expect(siteLabel(TWO_PANELS, byId(20))).toBe("Hall · RCD 1");
    expect(siteLabel(TWO_PANELS, byId(50))).toBe("Shed · RCD 1");
    expect(siteTitle(TWO_PANELS, byId(51))).toBe("Shed · 1 Bench");
    expect(siteLabel(TWO_PANELS, byId(52))).toBe("2");
    expect(siteTitle(TWO_PANELS, byId(22))).toBe("Hob");
    expect(siteLabel(SITE_DETAIL, byId(20, SITE_DETAIL))).toBe("RCD 1");
    expect(siteTitle(TWO_PANELS, device({ id: 98, row_id: 20, position: 7, kind: "meter", display_label: "" }))).toBe("Meter");
  });
});

describe("clashes", () => {
  /** The two panels in one cupboard, numbered as the API numbers them, the Shed's lights typed "RCD 1" by hand. */
  const numbered = (changes: Partial<Device>): SiteDetail => ({
    ...TOGETHER,
    devices: TOGETHER.devices.map((d) => {
      if (d.id === 50) return { ...d, number: "RCD 2", display_label: "RCD 2" };
      if (d.id === 51) return { ...d, number: "4", display_label: "4" };
      if (d.id === 52) return { ...d, number: "5", display_label: "5", ...changes };
      return d;
    }),
  });

  it("finds a label shown by two devices of one cupboard", () => {
    expect(clashes(numbered({}))).toEqual([]);
    const found = clashes(numbered({ label: "RCD 1", display_label: "RCD 1" }));
    expect(found.map((clash) => [clash.cupboard.name, clash.label, clash.devices.map((d) => d.id)])).toEqual([["Meter cupboard", "RCD 1", [20, 52]]]);
    expect(clashText(TOGETHER, found[0]!)).toBe("Meter cupboard: 2 devices show the label “RCD 1” (in Hall and Shed)");
  });

  it("lists clashes cupboard by cupboard, in the order of their first panels", () => {
    // The Shed's panel comes first in the site, though the devices list the House's first.
    const site: SiteDetail = {
      ...TWO_PANELS,
      panels: [
        { ...TWO_PANELS.panels[1]!, position: 0, cupboard: "Shed cupboard" },
        { ...TWO_PANELS.panels[0]!, position: 1, cupboard: "House" },
      ],
      devices: TWO_PANELS.devices.map((d) => {
        if (d.id === 21 || d.id === 23) return { ...d, label: "K", display_label: "K" };
        if (d.id === 51 || d.id === 52) return { ...d, label: "S", display_label: "S" };
        return d;
      }),
    };
    expect(clashes(site).map((clash) => [clash.cupboard.name, clash.label])).toEqual([
      ["Shed cupboard", "S"],
      ["House", "K"],
    ]);
  });

  it("lets two cupboards show the same label", () => {
    const apart = { ...numbered({ label: "RCD 1", display_label: "RCD 1" }), panels: TWO_PANELS.panels };
    expect(clashes(apart)).toEqual([]);
  });

  it("leaves out devices that go by their name", () => {
    const named = (id: number) => device({ id, row_id: 20, position: id - 90, kind: "isolator", name: "Main switch", display_label: "Main switch" });
    expect(clashes({ ...numbered({}), devices: [...numbered({}).devices, named(96), named(97)] })).toEqual([]);
  });
});
