import { describe, expect, it } from "vitest";
import type { SiteDocument } from "./api";
import { documentPlace, fieldPlace, prototypePlace } from "./places";

/** A made-up document with a cupboard of a panel of two rows, an unnamed cupboard, and a named and an unnamed node. */
const DOCUMENT = {
  format: "fusebox-site",
  version: 2,
  site: { name: "Barn" },
  cupboards: [
    {
      name: "Meter cupboard",
      panels: [
        {
          name: "Hall",
          rows: [
            { devices: [{ name: "" }] },
            { devices: [{ name: "Kitchen" }, { name: "  " }] },
          ],
        },
      ],
    },
    { name: "" },
  ],
  nodes: [{ name: "" }, { name: "Grid" }],
} as unknown as SiteDocument;

describe("places", () => {
  it("names a field of a request in words", () => {
    expect(fieldPlace(["label_height_mm"])).toBe("label height mm");
    expect(fieldPlace(["phase_names", 2])).toBe("phase names");
    expect(fieldPlace([])).toBe("");
  });

  it("names a place in an exported document by its cupboards, panels, rows, devices and supply equipment", () => {
    const hall = ["cupboards", 0, "panels", 0] as const;
    expect(documentPlace(DOCUMENT, [...hall, "rows", 1, "devices", 0, "supply"])).toBe("panel Hall, row 2, device 1 (Kitchen), supply");
    expect(documentPlace(DOCUMENT, [...hall, "rows", 1, "devices", 1])).toBe("panel Hall, row 2, device 2");
    expect(documentPlace(DOCUMENT, [...hall, "rows", 0, "modules"])).toBe("panel Hall, row 1, modules");
    expect(documentPlace(DOCUMENT, ["cupboards", 0, "panels", 4, "name"])).toBe("panel 5 of Meter cupboard, name");
    expect(documentPlace(DOCUMENT, ["cupboards", 1, "panels", 0])).toBe("panel 1 of cupboard 2");
    expect(documentPlace(DOCUMENT, ["cupboards", 0, "stickers", 0, "text"])).toBe("cupboard Meter cupboard, warning sticker 1, text");
    expect(documentPlace(DOCUMENT, ["cupboards", 1, "name"])).toBe("cupboard 2, name");
    expect(documentPlace(DOCUMENT, ["nodes", 1, "key"])).toBe("supply equipment 2 (Grid), key");
    expect(documentPlace(DOCUMENT, ["nodes", 0])).toBe("supply equipment 1");
    expect(documentPlace(DOCUMENT, ["site", "phase_names", 1])).toBe("the site's settings, phase names");
    expect(documentPlace(DOCUMENT, ["cupboards"])).toBe("its cupboards");
    expect(documentPlace(DOCUMENT, ["nodes"])).toBe("its supply equipment");
    expect(documentPlace(DOCUMENT, ["version"])).toBe("version");
    expect(documentPlace(DOCUMENT, [])).toBe("the file as a whole");
  });

  it("names a place in the prototype's data file in its own terms", () => {
    expect(prototypePlace(["line", 12])).toBe("line 12");
    expect(prototypePlace(["panel", "B"])).toBe("panel B");
    expect(prototypePlace(["row", 3, "circuit", "k7"])).toBe("row 3, circuit k7");
    expect(prototypePlace(["row", 3])).toBe("row 3");
    expect(prototypePlace(["circuits", 3, "name"])).toBe("circuits, item 4, name");
    expect(prototypePlace([])).toBe("the file as a whole");
  });
});
