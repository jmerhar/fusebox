/** What a device or node can be fed from, as the supply selects offer it. */

import type { Device, Panel, SiteDetail } from "./api";
import { siteTitle } from "./labels";

/** One panel's devices that can be a supply, each with what a select calls it. */
export interface PanelChoices {
  panel: Panel;
  devices: { device: Device; name: string }[];
}

/**
 * The devices of `site` that can feed `self`, by panel in the site's order, leaving out panels
 * with none: every device but `self` itself and surge protectors, which take no part in the
 * supply, unless one is `current`, the supply already set. Each is called as the site names it
 * (`siteTitle`, with its cupboard where another cupboard shows the same label), and one still
 * named like one in another panel by its panel's name too, so a closed select tells them apart.
 */
export function supplyChoices(site: SiteDetail, self: { kind: "device" | "node"; id: number }, current: number | null): PanelChoices[] {
  const panelOf = new Map<number, Panel>();
  for (const panel of site.panels) for (const row of panel.rows) panelOf.set(row.id, panel);
  const offered = site.devices.filter(
    (device) => !(self.kind === "device" && self.id === device.id) && (device.kind !== "spd" || device.id === current),
  );
  const panelsByTitle = new Map<string, Set<number>>();
  for (const device of offered) {
    const title = siteTitle(site, device);
    const panels = panelsByTitle.get(title) ?? new Set<number>();
    panels.add(panelOf.get(device.row_id)?.id ?? 0);
    panelsByTitle.set(title, panels);
  }
  const byPanel = new Map<number, PanelChoices>(site.panels.map((panel) => [panel.id, { panel, devices: [] }]));
  for (const device of offered) {
    const panel = panelOf.get(device.row_id);
    if (!panel) continue;
    const title = siteTitle(site, device);
    const name = panelsByTitle.get(title)!.size > 1 ? `${title} (${panel.name})` : title;
    byPanel.get(panel.id)!.devices.push({ device, name });
  }
  return [...byPanel.values()].filter((choices) => choices.devices.length > 0);
}
