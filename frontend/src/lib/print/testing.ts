/** Made-up sticker templates and a site with power sources, for the print view's tests. */

import { cupboard, device, SITE_DETAIL } from "../../testing";
import type { Panel, SiteDetail, SupplyNode, Template } from "../api";

/** Avery L7168, as the initial migration seeds it: two labels on A4. */
export const L7168: Template = {
  id: 1,
  name: "Avery L7168",
  page_width_mm: 210,
  page_height_mm: 297,
  label_width_mm: 199.6,
  label_height_mm: 143.5,
  columns: 1,
  rows: 2,
  margin_left_mm: 5.2,
  margin_top_mm: 5,
  gap_x_mm: 0,
  gap_y_mm: 0,
};

/** A made-up sheet of a different shape: three columns of four on US Letter, with gaps. */
export const LETTER: Template = {
  id: 2,
  name: "Letter 3 × 4",
  page_width_mm: 215.9,
  page_height_mm: 279.4,
  label_width_mm: 66,
  label_height_mm: 66,
  columns: 3,
  rows: 4,
  margin_left_mm: 5,
  margin_top_mm: 4,
  gap_x_mm: 3,
  gap_y_mm: 2.5,
};

/** A supply node of the sample site. */
export const node = (id: number, kind: SupplyNode["kind"], name = ""): SupplyNode => ({
  ...SITE_DETAIL.nodes[0]!,
  id,
  kind,
  name,
});

const [hall, shed] = SITE_DETAIL.panels as [Panel, Panel];

/**
 * The sample site with sources, standing for a named battery and an unnamed inverter connected
 * into a backup unit that the Hall's main switch feeds, and an unnamed generator connected into
 * the Shed; the Barn has none. The sources' links are left out and the warnings given as the API
 * would derive them. Each panel is a cupboard of its own; the Hall and the Shed carry a warning
 * sticker each.
 */
export const WITH_SOURCES: SiteDetail = {
  ...SITE_DETAIL,
  panels: [
    { ...hall, needs_warning: true, warning_sources: [32, 33], backed_up: true, backup_sourced: true },
    { ...shed, needs_warning: true, warning_sources: [34], backed_up: false, backup_sourced: false },
    { ...shed, id: 5, cupboard_id: 5, name: "Barn", needs_warning: false, warning_sources: [], backed_up: false, backup_sourced: false },
  ],
  cupboards: [
    cupboard({
      id: 1,
      name: "Hall",
      panel_ids: [1],
      needs_warning: true,
      warning_sources: [32, 33],
      backup_sourced: true,
      stickers: [{ id: 61, cupboard_id: 1, position: 0, title: "Second power sources: Home battery and inverter", text: "Switch off the backup unit first.", print: true }],
    }),
    cupboard({
      id: 2,
      name: "Shed",
      panel_ids: [2],
      needs_warning: true,
      warning_sources: [34],
      stickers: [{ id: 62, cupboard_id: 2, position: 0, title: "Second power source: generator", text: "Stop the generator first.", print: true }],
    }),
    cupboard({ id: 5, name: "Barn", panel_ids: [5] }),
  ],
  nodes: [...SITE_DETAIL.nodes, node(32, "battery", "Home battery"), node(33, "inverter"), node(34, "generator")],
};

/**
 * The sample site with devices in the Shed too: its own RCD 1 protecting its circuit 1, a
 * circuit 2 behind the Hall's RCD 1, and an RCBO 3 banded like the Hall's.
 */
export const TWO_PANELS: SiteDetail = {
  ...SITE_DETAIL,
  panels: [SITE_DETAIL.panels[0]!, { ...SITE_DETAIL.panels[1]!, rows: [{ id: 20, panel_id: 2, position: 0, modules: 8, label_height_mm: 57, print: true }] }],
  devices: [
    ...SITE_DETAIL.devices.map((d) => (d.id === 20 ? { ...d, protects: [21, 22, 52] } : d)),
    device({ id: 50, row_id: 20, position: 0, kind: "rcd", span: 2, display_label: "RCD 1", group: 50, group_colour: "#5b8fd1", protects: [51] }),
    device({ id: 51, row_id: 20, position: 2, kind: "breaker", name: "Bench", display_label: "1", group: 50, group_colour: "#5b8fd1", protecting_device_id: 50 }),
    device({ id: 52, row_id: 20, position: 3, kind: "breaker", name: "Lights", display_label: "2", group: 20, group_colour: "#e8a33d", protecting_device_id: 20 }),
    device({ id: 53, row_id: 20, position: 4, kind: "rcbo", name: "Heater", display_label: "3", group: 53, group_colour: "#5b6770", protecting_device_id: 53 }),
  ],
};
