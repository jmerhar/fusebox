import { describe as group, expect, it } from "vitest";
import { change } from "../testing";
import type { Change } from "./api";
import { batches, describe } from "./changes";

group("describe", () => {
  it("says what was added, removed or changed, naming the fields changed once each", () => {
    const kitchen = { name: "Kitchen", label: null, kind: "breaker", rating: "B16", supply_device_id: 20, supply_node_id: null };
    expect(describe(change({ action: "create", after: kitchen }))).toBe("Added Kitchen");
    expect(describe(change({ action: "delete", before: kitchen }))).toBe("Removed Kitchen");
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
      [{ entity: "row", action: "delete", before: { modules: 12 } }, "Removed a row of 12 modules"],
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

group("batches", () => {
  it("groups consecutive changes of the same batch, keeping their order", () => {
    const list = [change({ id: 3, batch: "b2" }), change({ id: 2, batch: "b2" }), change({ id: 1, batch: "b1" })];
    expect(batches(list).map((batch) => batch.map((each) => each.id))).toEqual([[3, 2], [1]]);
    expect(batches([])).toEqual([]);
  });
});
