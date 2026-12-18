/** Made-up sticker templates and a site with power sources, for the print view's tests. */

import { SITE_DETAIL } from "../../testing";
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
 * The sample site with sources: a named battery and an unnamed inverter into the backup unit
 * behind the Hall panel, and an unnamed generator behind the Shed, which no backup unit feeds.
 */
export const WITH_SOURCES: SiteDetail = {
  ...SITE_DETAIL,
  panels: [
    { ...hall, needs_warning: true, warning_sources: [32, 33], backed_up: true, backup_sourced: true },
    { ...shed, needs_warning: true, warning_sources: [34], backed_up: false, backup_sourced: false },
    { ...shed, id: 5, name: "Barn", needs_warning: false, warning_sources: [], backed_up: false, backup_sourced: false },
  ],
  nodes: [...SITE_DETAIL.nodes, node(32, "battery", "Home battery"), node(33, "inverter"), node(34, "generator")],
};
