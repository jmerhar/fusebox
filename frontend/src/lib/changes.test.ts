import { describe as group, expect, it } from "vitest";
import { SITE_DETAIL, change } from "../testing";
import { TWO_PANELS } from "./print/testing";
import type { Change } from "./api";
import { batches, batchText, describe, said } from "./changes";

group("describe", () => {
  it("says what was added, removed or changed, naming the fields changed once each", () => {
    const kitchen = { name: "Kitchen", label: null, kind: "breaker", rating: "B16", supply_device_id: 20, supply_node_id: null };
    expect(describe(change({ action: "create", after: kitchen }))).toBe("Added Kitchen");
    expect(describe(change({ action: "delete", before: kitchen }))).toBe("Deleted Kitchen");
    const moved = { ...kitchen, rating: "B20", supply_device_id: null, supply_node_id: 31, odd_thing: 1 };
    expect(describe(change({ before: kitchen, after: moved }))).toBe("Changed Kitchen (rating, supply, odd thing)");
  });

  it("names each kind of record", () => {
    const cases: [Partial<Change>, string][] = [
      [{ entity: "site", action: "update", before: { name: "A" }, after: { name: "B" } }, "Changed the site's settings (name)"],
      [
        {
          entity: "site",
          action: "update",
          before: { nudge_x_mm: 0, nudge_y_mm: 0, isolation_instructions: "" },
          after: { nudge_x_mm: 1, nudge_y_mm: -1, isolation_instructions: "Main switch off." },
        },
        "Changed the site's settings (printer nudge, isolation instructions)",
      ],
      [{ entity: "panel", action: "create", after: { name: "Hall" } }, "Added the panel Hall"],
      [{ entity: "row", action: "delete", before: { modules: 12 } }, "Deleted a row of 12 modules"],
      [{ entity: "device", action: "create", after: { name: "", label: "K1", kind: "breaker" } }, "Added K1"],
      [{ entity: "device", action: "create", after: { name: "", label: null, kind: "rcd" } }, "Added RCD"],
      [{ entity: "device", action: "create", after: {} }, "Added a device"],
      [{ entity: "node", action: "create", after: { name: "Box", kind: "backup_unit" } }, "Added Box"],
      [{ entity: "node", action: "create", after: { name: "", kind: "grid" } }, "Added Grid connection"],
      [{ entity: "node", action: "create", after: {} }, "Added supply equipment"],
    ];
    expect(cases.map(([fields]) => describe(change(fields)))).toEqual(cases.map(([, words]) => words));
  });
});

group("naming by the site as it is", () => {
  it("names a row by its place and a device by the label it shows, where the record does not", () => {
    expect(describe(change({ entity: "row", action: "update", before: { panel_id: 1, position: 1, modules: 8 }, after: { panel_id: 1, position: 1, modules: 9 } }), SITE_DETAIL)).toBe(
      "Changed row 2 of Hall (modules)",
    );
    expect(describe(change({ entity: "row", action: "delete", before: { panel_id: 9, position: 0, modules: 8 } }), SITE_DETAIL)).toBe("Deleted a row of 8 modules");
    expect(describe(change({ entity: "device", entity_id: 20, action: "update", before: { name: "", label: null, kind: "rcd", rating: "" }, after: { name: "", label: null, kind: "rcd", rating: "40 A" } }), SITE_DETAIL)).toBe(
      "Changed RCD 1 (rating)",
    );
  });

  it("leaves out the moves that only make room for, or close the gap after, a panel or row", () => {
    const shift = change({ id: 2, entity: "row", before: { position: 2 }, after: { position: 1 } });
    const removal = change({ id: 3, entity: "row", action: "delete", before: { position: 1 } });
    expect(said([removal, shift])).toEqual([removal]);
    // An order changed on its own is said whole.
    expect(said([shift, { ...shift, id: 4 }])).toHaveLength(2);
    const device = change({ id: 5 });
    expect(said([device, shift])).toHaveLength(2);
  });
});

group("batches", () => {
  it("groups consecutive changes of the same batch, keeping their order", () => {
    const list = [change({ id: 3, batch: "b2" }), change({ id: 2, batch: "b2" }), change({ id: 1, batch: "b1" })];
    expect(batches(list).map((batch) => batch.map((each) => each.id))).toEqual([[3, 2], [1]]);
    expect(batches([])).toEqual([]);
  });
});

group("batchText", () => {
  it("sums an import up in one line, however many records it made", () => {
    const made = (summary: Change["summary"]) => [
      change({ id: 3, batch: "i", entity: "device", action: "create", after: { name: "Lamp" }, summary }),
      change({ id: 2, batch: "i", entity: "panel", action: "create", after: { name: "Hall" }, summary }),
    ];
    expect(batchText(made({ source: "document", panels: 2, devices: 48, nodes: 7 }))).toBe(
      "Imported 2 panels, 48 devices and 7 pieces of supply equipment",
    );
    expect(batchText(made({ source: "prototype", panels: 1, devices: 1, nodes: 1 }))).toBe(
      "Imported from the earlier label maker: 1 panel, 1 device and 1 piece of supply equipment",
    );
    expect(batchText(made({ source: "document", panels: 0, devices: 0, nodes: 0 }))).toBe("Imported an empty site");
    expect(batchText(made(null))).toBe("Added Lamp; Added the panel Hall");
  });
});

group("describe, naming a device by the site's label", () => {
  it("names a label's cupboard where more than one cupboard has devices", () => {
    const bench = { name: "", label: null, kind: "breaker" };
    // The Shed's 1 (the Bench), a 1 the Hall has too.
    expect(describe(change({ entity_id: 51, action: "update", before: bench, after: { ...bench, rating: "B10" } }), TWO_PANELS)).toBe(
      "Changed Shed · 1 (rating)",
    );
    // The Shed's 2, the site's only 2.
    expect(describe(change({ entity_id: 52, action: "update", before: bench, after: { ...bench, rating: "B10" } }), TWO_PANELS)).toBe(
      "Changed Shed · 2 (rating)",
    );
    // A label the record had that the device no longer shows is said as it was.
    expect(describe(change({ entity_id: 51, action: "delete", before: { ...bench, label: "X1" } }), TWO_PANELS)).toBe("Deleted X1");
  });
});
