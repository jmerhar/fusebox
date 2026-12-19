/**
 * A site's history in words: each recorded change as "Added …", "Changed … (name, rating)" or
 * "Deleted …", from the record as stored before and after it, and the changes grouped into
 * the batches undo reverts together.
 */

import type { Change, SiteDetail } from "./api";
import { siteLabel } from "./labels";
import { DEVICE_KINDS, NODE_KINDS } from "./words";

/** What each stored field is called in a change's description. */
const FIELDS: Record<string, string> = {
  name: "name",
  position: "place",
  span: "width",
  row_id: "row",
  kind: "kind",
  poles: "poles",
  rating: "rating",
  sensitivity_ma: "sensitivity",
  rcd_type: "RCD type",
  make_model: "make and model",
  label: "label",
  details: "details",
  phase: "phase",
  colour: "colour",
  spd_type: "surge protector type",
  spd_config: "configuration",
  spd_signalling: "signalling contact",
  supply_device_id: "supply",
  supply_node_id: "supply",
  supply_phase_map: "phase map",
  modules: "modules",
  label_height_mm: "label height",
  print: "printing",
  module_width_mm: "module width",
  numbering: "numbering",
  phase_names: "phase names",
  show_details: "details on labels",
  show_phase: "phase on labels",
  show_rating: "rating on labels",
  default_template_id: "sticker template",
  nudge_x_mm: "printer nudge",
  nudge_y_mm: "printer nudge",
  isolation_instructions: "isolation instructions",
};

type Stored = { [key: string]: unknown };

/**
 * What a change was made to, by its record as stored before the change (after, for an addition),
 * and by what `site` holds now where the record alone does not name it: a row by its place in
 * its panel, a device without a name or label by the label it shows. A label the device still
 * shows is named as the site names it, after its cupboard's name where more than one cupboard
 * has devices.
 */
function subject(change: Change, site?: SiteDetail): string {
  const record = (change.before ?? change.after) as Stored;
  const text = (key: string) => (typeof record[key] === "string" ? (record[key] as string) : "");
  switch (change.entity) {
    case "site":
      return "the site's settings";
    case "cupboard":
      return `the cupboard ${text("name")}`;
    case "sticker":
      return `the warning sticker ${text("title")}`.trimEnd();
    case "panel":
      return `the panel ${text("name")}`;
    case "row": {
      const panel = site?.panels.find((each) => each.id === record.panel_id);
      return panel && typeof record.position === "number"
        ? `row ${record.position + 1} of ${panel.name}`
        : `a row of ${String(record.modules)} modules`;
    }
    case "device": {
      const current = site?.devices.find((each) => each.id === change.entity_id);
      const label = text("label") || current?.display_label || "";
      const named = current && label === current.display_label ? siteLabel(site!, current) : label;
      return text("name") || named || DEVICE_KINDS[text("kind") as keyof typeof DEVICE_KINDS] || "a device";
    }
    case "node":
      return text("name") || NODE_KINDS[text("kind") as keyof typeof NODE_KINDS] || "supply equipment";
  }
}

/** The names of the fields a change changed, each once, in the record's order. */
function changedFields(change: Change): string[] {
  const before = (change.before ?? {}) as Stored;
  const after = (change.after ?? {}) as Stored;
  const keys = Object.keys(after).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  return [...new Set(keys.map((key) => FIELDS[key] ?? key.replaceAll("_", " ")))];
}

/** One change in words, naming its record by what `site` holds now where the record does not. */
export function describe(change: Change, site?: SiteDetail): string {
  if (change.action === "create") return `Added ${subject(change, site)}`;
  if (change.action === "delete") return `Deleted ${subject(change, site)}`;
  return `Changed ${subject(change, site)} (${changedFields(change).join(", ")})`;
}

/**
 * A batch's changes worth saying: without the moves of other panels or rows that only make room
 * for, or close the gap after, a panel or row added, moved or deleted in the same batch, which
 * follow from it.
 */
export function said(batch: Change[]): Change[] {
  const shifted = (change: Change) =>
    (change.entity === "panel" || change.entity === "row") && change.action === "update" && changedFields(change).join() === "place";
  const cause = batch.some((change) => !shifted(change) && (change.entity === "panel" || change.entity === "row"));
  return cause ? batch.filter((change) => !shifted(change)) : batch;
}

/** How many of something, in words: "1 panel", "48 devices". */
const count = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`;

/** What an import made, in a sentence's list: "2 panels, 48 devices and 7 pieces of supply equipment". */
function made(summary: NonNullable<Change["summary"]>): string {
  const parts = [
    summary.panels ? count(summary.panels, "panel", "panels") : "",
    summary.devices ? count(summary.devices, "device", "devices") : "",
    summary.nodes ? count(summary.nodes, "piece of supply equipment", "pieces of supply equipment") : "",
  ].filter(Boolean);
  if (parts.length === 0) return "an empty site";
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/**
 * A batch in words: an import summed up in one line, which every change of its batch carries
 * ("Imported 48 devices and 7 pieces of supply equipment"); any other batch as its changes worth
 * saying, each named by what `site` holds now where its record does not.
 */
export function batchText(batch: Change[], site?: SiteDetail): string {
  const summary = batch[0]?.summary;
  if (summary) return summary.source === "prototype" ? `Imported from the earlier label maker: ${made(summary)}` : `Imported ${made(summary)}`;
  return said(batch)
    .map((change) => describe(change, site))
    .join("; ");
}

/** Changes, newest first, grouped by the batch each belongs to, in the same order. */
export function batches(changes: Change[]): Change[][] {
  const groups: Change[][] = [];
  for (const change of changes) {
    const last = groups.at(-1);
    if (last && last[0]!.batch === change.batch) last.push(change);
    else groups.push([change]);
  }
  return groups;
}
