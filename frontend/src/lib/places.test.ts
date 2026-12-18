import { describe, expect, it } from "vitest";
import type { SiteDocument } from "./api";
import { documentPlace, fieldPlace, prototypePlace } from "./places";

/** A made-up document with a panel of two rows and a named and an unnamed node. */
const DOCUMENT = {
  format: "fusebox-site",
  version: 1,
  site: { name: "Barn" },
  panels: [
    {
      name: "Hall",
      rows: [
        { devices: [{ name: "" }] },
        { devices: [{ name: "Kitchen" }, { name: "  " }] },
      ],
    },
  ],
  nodes: [{ name: "" }, { name: "Grid" }],
} as unknown as SiteDocument;

describe("places", () => {
  it("names a field of a request in words", () => {
    expect(fieldPlace(["label_height_mm"])).toBe("label height mm");
    expect(fieldPlace(["phase_names", 2])).toBe("phase names");
    expect(fieldPlace([])).toBe("");
  });

  it("names a place in an exported document by its panels, rows, devices and supply equipment", () => {
    expect(documentPlace(DOCUMENT, ["panels", 0, "rows", 1, "devices", 0, "supply"])).toBe("panel Hall, row 2, device 1 (Kitchen), supply");
    expect(documentPlace(DOCUMENT, ["panels", 0, "rows", 1, "devices", 1])).toBe("panel Hall, row 2, device 2");
    expect(documentPlace(DOCUMENT, ["panels", 0, "rows", 0, "modules"])).toBe("panel Hall, row 1, modules");
    expect(documentPlace(DOCUMENT, ["panels", 4, "name"])).toBe("panel 5, name");
    expect(documentPlace(DOCUMENT, ["nodes", 1, "key"])).toBe("supply equipment 2 (Grid), key");
    expect(documentPlace(DOCUMENT, ["nodes", 0])).toBe("supply equipment 1");
    expect(documentPlace(DOCUMENT, ["site", "phase_names", 1])).toBe("the site's settings, phase names");
    expect(documentPlace(DOCUMENT, ["panels"])).toBe("its panels");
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
