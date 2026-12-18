/**
 * Devices named by their labels across a site's panels. A label such as "1" or "RCD 2" is only
 * unique within its panel, so wherever labels from more than one panel are listed together, the
 * ones from another panel follow that panel's name: "1–3; Shed · 4".
 */

import type { Device, Panel, SiteDetail } from "./api";
import { ranges } from "./format";

/** The panel a device sits in. */
export const panelOf = (site: SiteDetail, device: Device): Panel | undefined =>
  site.panels.find((panel) => panel.rows.some((row) => row.id === device.row_id));

/** Whether more than one panel has devices in it, so a label alone may not say which device it means. */
export function manyPanels(site: SiteDetail): boolean {
  const used = new Set(site.devices.map((device) => device.row_id));
  return site.panels.filter((panel) => panel.rows.some((row) => used.has(row.id))).length > 1;
}

/**
 * Whether a label of a device in `panel` needs the panel's name: when it is not in `home`, the
 * panel the list is read from, and more than one panel has devices. A device listed from its own
 * panel's point of view (an RCD's circuits) needs no check of the others: one in another panel
 * means two panels have devices.
 */
const needsPanel = (site: SiteDetail, panel: Panel | undefined, home?: Panel): boolean =>
  panel !== undefined && panel !== home && (home !== undefined || manyPanels(site));

/**
 * Devices' labels as a short list (`ranges`), panel by panel in the order the devices come;
 * the labels of a panel other than `home` follow its name where more than one panel has
 * devices: "1–5; Garage · 1–4".
 */
export function labelsByPanel(site: SiteDetail, devices: Device[], home?: Panel): string {
  const groups = new Map<Panel | undefined, string[]>();
  for (const device of devices) {
    const panel = panelOf(site, device);
    groups.set(panel, [...(groups.get(panel) ?? []), device.display_label]);
  }
  return [...groups]
    .map(([panel, labels]) => (needsPanel(site, panel, home) ? `${panel!.name} · ${ranges(labels)}` : ranges(labels)))
    .join("; ");
}

/** A device's label, after its panel's name where more than one panel has devices, unless it is in `home`. */
export function labelIn(site: SiteDetail, device: Device, home?: Panel): string {
  const panel = panelOf(site, device);
  return needsPanel(site, panel, home) ? `${panel!.name} · ${device.display_label}` : device.display_label;
}

/**
 * What an RCD or RCBO protects, as its label, the inspector and the door map list it: panel by
 * panel in the order the API lists them, those in another panel than its own after that panel's
 * name ("1–3; Shed · 4"); devices without a label are left out. Empty when it protects nothing.
 */
export function protectsText(site: SiteDetail, device: Device): string {
  const devices = new Map(site.devices.map((each) => [each.id, each]));
  const listed = device.protects.flatMap((id) => devices.get(id) ?? []).filter((each) => each.display_label);
  return labelsByPanel(site, listed, panelOf(site, device));
}
