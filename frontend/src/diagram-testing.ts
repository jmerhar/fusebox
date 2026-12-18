/** A made-up site with supply links and the diagram the API lays out for it, for the diagram's tests. */

import type { Diagram, SiteDetail, SupplyNode } from "./lib/api";
import { SITE_DETAIL, device } from "./testing";

/** A node with its derived values; `fields` on top. */
const supplyNode = (fields: Partial<SupplyNode> & Pick<SupplyNode, "id" | "kind">): SupplyNode => ({
  site_id: 3,
  name: "",
  details: "",
  supply_device_id: null,
  supply_node_id: null,
  supply_phase_map: null,
  protecting_device_id: null,
  group: null,
  group_colour: null,
  backed_up: false,
  second_source: false,
  ...fields,
});

/**
 * Grid → backup unit (a battery beside it) → RCD 1 in the Hall, fed by cable with L1 and L3
 * crossed → two circuits hung under it, Kitchen printed L1 and so on L3; and a breaker and a
 * generator connected to nothing. The values derived for its devices, nodes and panels, and
 * `DIAGRAM`, are what the API answers for it: `fixtures/sample-site.json`, which
 * test_fixtures.py checks against the backend.
 */
export const DIAGRAM_SITE: SiteDetail = {
  ...SITE_DETAIL,
  // The Hall's warning names the battery, which this site numbers 32.
  panels: [{ ...SITE_DETAIL.panels[0]!, warning_sources: [32] }, SITE_DETAIL.panels[1]!],
  devices: [
    { ...SITE_DETAIL.devices[0]!, poles: 4, supply_node_id: 31, supply_phase_map: { L1: "L3", L2: "L2", L3: "L1" }, sensitivity_ma: 30, rcd_type: "A", backed_up: true, second_source: true, printed_phase: "3-phase" },
    { ...SITE_DETAIL.devices[1]!, phase: "L1", supply_device_id: 20, backed_up: true, second_source: true, printed_phase: "L1", site_phase: "L3" },
    { ...SITE_DETAIL.devices[2]!, span: 1, poles: 1, details: "", printed_phase: null, site_phase: null, supply_device_id: 20, backed_up: true, second_source: true },
    device({ id: 23, row_id: 11, position: 0, kind: "breaker", name: "Spare", number: "3", display_label: "3" }),
  ],
  nodes: [
    supplyNode({ id: 30, kind: "grid", name: "Grid", second_source: true }),
    supplyNode({ id: 31, kind: "backup_unit", name: "Backup box", supply_node_id: 30, second_source: true }),
    supplyNode({ id: 32, kind: "battery", supply_node_id: 31, backed_up: true, second_source: true }),
    supplyNode({ id: 33, kind: "generator" }),
  ],
};

/** The diagram the API lays out for `DIAGRAM_SITE`. */
export const DIAGRAM: Diagram = {
  width: 502,
  height: 696,
  boxes: [
    {
      ref: {
        type: "device",
        id: 20
      },
      rect: {
        x: 46,
        y: 352,
        width: 184,
        height: 72
      },
      placement: "tree"
    },
    {
      ref: {
        type: "device",
        id: 21
      },
      rect: {
        x: 62,
        y: 512,
        width: 184,
        height: 72
      },
      placement: "stack"
    },
    {
      ref: {
        type: "device",
        id: 22
      },
      rect: {
        x: 62,
        y: 592,
        width: 184,
        height: 72
      },
      placement: "stack"
    },
    {
      ref: {
        type: "node",
        id: 30
      },
      rect: {
        x: 46,
        y: 32,
        width: 184,
        height: 72
      },
      placement: "tree"
    },
    {
      ref: {
        type: "node",
        id: 31
      },
      rect: {
        x: 46,
        y: 192,
        width: 184,
        height: 72
      },
      placement: "tree"
    },
    {
      ref: {
        type: "node",
        id: 32
      },
      rect: {
        x: 286,
        y: 192,
        width: 184,
        height: 72
      },
      placement: "beside"
    }
  ],
  edges: [
    {
      parent: {
        type: "node",
        id: 31
      },
      child: {
        type: "device",
        id: 20
      },
      kind: "cable",
      points: [
        {
          x: 138,
          y: 264
        },
        {
          x: 138,
          y: 352
        }
      ],
      crossed: [
        {
          own: "L1",
          supply: "L3"
        },
        {
          own: "L3",
          supply: "L1"
        }
      ],
      label: {
        x: 102,
        y: 318,
        width: 30,
        height: 24
      }
    },
    {
      parent: {
        type: "device",
        id: 20
      },
      child: {
        type: "device",
        id: 21
      },
      kind: "wire",
      points: [
        {
          x: 138,
          y: 424
        },
        {
          x: 138,
          y: 468
        },
        {
          x: 50,
          y: 468
        },
        {
          x: 50,
          y: 548
        },
        {
          x: 62,
          y: 548
        }
      ],
      crossed: [],
      label: null
    },
    {
      parent: {
        type: "device",
        id: 20
      },
      child: {
        type: "device",
        id: 22
      },
      kind: "wire",
      points: [
        {
          x: 138,
          y: 424
        },
        {
          x: 138,
          y: 468
        },
        {
          x: 50,
          y: 468
        },
        {
          x: 50,
          y: 628
        },
        {
          x: 62,
          y: 628
        }
      ],
      crossed: [],
      label: null
    },
    {
      parent: {
        type: "node",
        id: 30
      },
      child: {
        type: "node",
        id: 31
      },
      kind: "cable",
      points: [
        {
          x: 138,
          y: 104
        },
        {
          x: 138,
          y: 192
        }
      ],
      crossed: [],
      label: null
    },
    {
      parent: {
        type: "node",
        id: 31
      },
      child: {
        type: "node",
        id: 32
      },
      kind: "source",
      points: [
        {
          x: 230,
          y: 228
        },
        {
          x: 286,
          y: 228
        }
      ],
      crossed: [],
      label: null
    }
  ],
  regions: [
    {
      backup_unit_id: 31,
      rect: {
        x: 38,
        y: 344,
        width: 216,
        height: 328
      }
    },
    {
      backup_unit_id: 31,
      rect: {
        x: 278,
        y: 184,
        width: 200,
        height: 88
      }
    }
  ],
  unconnected: [
    {
      type: "device",
      id: 23
    },
    {
      type: "node",
      id: 33
    }
  ],
  power_sources: true
};
