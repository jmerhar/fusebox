import { describe, expect, it } from "vitest";
import { SITE_DETAIL } from "../testing";
import { labelIn, labelsByPanel, manyPanels, protectsText } from "./labels";
import { TWO_PANELS } from "./print/testing";

const byId = (id: number) => TWO_PANELS.devices.find((d) => d.id === id)!;
const [hall, shed] = TWO_PANELS.panels as [(typeof TWO_PANELS.panels)[0], (typeof TWO_PANELS.panels)[0]];

describe("protectsText", () => {
  it("lists an RCD's own panel's labels plainly and another panel's after its name", () => {
    // The Hall's RCD 1 protects 1 and Hob in the Hall, and 2 in the Shed.
    expect(protectsText(TWO_PANELS, byId(20))).toBe("1, Hob; Shed · 2");
    // The Shed's RCD 1, seen from the Shed, protects its own 1.
    expect(protectsText(TWO_PANELS, byId(50))).toBe("1");
  });

  it("never merges same-numbered labels of two panels into one range", () => {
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

describe("labelsByPanel and labelIn", () => {
  it("names every panel's labels where more than one panel has devices and no panel is home", () => {
    expect(manyPanels(TWO_PANELS)).toBe(true);
    expect(manyPanels(SITE_DETAIL)).toBe(false);
    expect(labelsByPanel(TWO_PANELS, [byId(21), byId(51)])).toBe("Hall · 1; Shed · 1");
    expect(labelsByPanel(SITE_DETAIL, [byId(21)])).toBe("1");
    expect(labelIn(TWO_PANELS, byId(50))).toBe("Shed · RCD 1");
    expect(labelIn(TWO_PANELS, byId(50), shed)).toBe("RCD 1");
    expect(labelIn(TWO_PANELS, byId(20), shed)).toBe("Hall · RCD 1");
    expect(labelIn(SITE_DETAIL, byId(20), hall)).toBe("RCD 1");
  });
});
