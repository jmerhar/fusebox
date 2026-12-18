/**
 * Devices named by their labels across a site's cupboards. Panels with the same cupboard name are
 * one cupboard, numbered as one, so a label such as "1" or "RCD 2" is unique within its cupboard
 * (unless typed twice by hand, which `clashes` finds) but not across the site. Wherever labels of
 * more than one cupboard are listed together, the ones from another cupboard follow its name:
 * "1–3; Shed · 4". A panel whose cupboard name is empty is a cupboard of its own, called by the
 * panel's name.
 */

import type { Device, Panel, SiteDetail } from "./api";
import { ranges } from "./format";
import { sentenceList } from "./print/warning";
import { DEVICE_KINDS } from "./words";

/** One cupboard: its panels in the site's order, and what it is called. */
export interface Cupboard {
  /** What tells it apart from the site's other cupboards: its name, or its only panel's id. */
  key: string;
  /** Its name, or its only panel's name for a cupboard of its own. */
  name: string;
  panels: Panel[];
}

/** What a panel's cupboard is known by: its name, or the panel's id for a cupboard of its own. */
export const cupboardKey = (panel: Panel): string => (panel.cupboard ? `cupboard:${panel.cupboard}` : `panel:${panel.id}`);

/** What a site's derived lookups are worked out from once, and kept while the site object is the same. */
interface Lookups {
  cupboards: Cupboard[];
  byPanel: Map<number, Cupboard>;
  panelOfRow: Map<number, Panel>;
  /** The cupboards each shown label is in, by the label. */
  labelCupboards: Map<string, Set<string>>;
}

const cache = new WeakMap<SiteDetail, Lookups>();

/** The site's lookups, worked out once for each site object the API answers with. */
function lookups(site: SiteDetail): Lookups {
  let found = cache.get(site);
  if (found) return found;
  const cupboards: Cupboard[] = [];
  const byKey = new Map<string, Cupboard>();
  const byPanel = new Map<number, Cupboard>();
  const panelOfRow = new Map<number, Panel>();
  for (const panel of site.panels) {
    const key = cupboardKey(panel);
    let cupboard = byKey.get(key);
    if (!cupboard) {
      cupboard = { key, name: panel.cupboard || panel.name, panels: [] };
      byKey.set(key, cupboard);
      cupboards.push(cupboard);
    }
    cupboard.panels.push(panel);
    byPanel.set(panel.id, cupboard);
    for (const row of panel.rows) panelOfRow.set(row.id, panel);
  }
  const labelCupboards = new Map<string, Set<string>>();
  for (const device of site.devices) {
    const panel = panelOfRow.get(device.row_id);
    if (!panel || !device.display_label) continue;
    const keys = labelCupboards.get(device.display_label) ?? new Set<string>();
    keys.add(byPanel.get(panel.id)!.key);
    labelCupboards.set(device.display_label, keys);
  }
  found = { cupboards, byPanel, panelOfRow, labelCupboards };
  cache.set(site, found);
  return found;
}

/** The site's cupboards, in the order of their first panels. */
export const cupboards = (site: SiteDetail): Cupboard[] => lookups(site).cupboards;

/** The cupboard a panel is in. */
export const cupboardOf = (site: SiteDetail, panel: Panel): Cupboard => lookups(site).byPanel.get(panel.id)!;

/** The panel a device sits in. */
export const panelOf = (site: SiteDetail, device: Device): Panel | undefined => lookups(site).panelOfRow.get(device.row_id);

/** The cupboard a device sits in. */
export function deviceCupboard(site: SiteDetail, device: Device): Cupboard | undefined {
  const panel = panelOf(site, device);
  return panel && cupboardOf(site, panel);
}

/** The cupboard called `name` (a panel's name, for a cupboard of its own); the first when none is. */
export function cupboardNamed(site: SiteDetail, name: string | null): Cupboard | undefined {
  const all = cupboards(site);
  return all.find((cupboard) => cupboard.name === name) ?? all[0];
}

/** Whether more than one cupboard has devices in it, so a label alone may not say which device it means. */
export function manyCupboards(site: SiteDetail): boolean {
  return new Set(site.devices.flatMap((device) => deviceCupboard(site, device)?.key ?? [])).size > 1;
}

/**
 * Whether a label of a device in `cupboard` needs the cupboard's name: when it is not `home`, the
 * cupboard the list is read from, and more than one cupboard has devices. A device listed from its
 * own cupboard's point of view needs no check of the others: one in another cupboard means two
 * cupboards have devices.
 */
const needsName = (site: SiteDetail, cupboard: Cupboard | undefined, home?: Cupboard): boolean =>
  cupboard !== undefined && cupboard.key !== home?.key && (home !== undefined || manyCupboards(site));

/**
 * Devices' labels as a short list (`ranges`), cupboard by cupboard in the order the devices come;
 * the labels of a cupboard other than `home` follow its name where more than one cupboard has
 * devices: "1–5; Garage · 1–4".
 */
export function labelsByCupboard(site: SiteDetail, devices: Device[], home?: Cupboard): string {
  const groups = new Map<string | undefined, { cupboard: Cupboard | undefined; labels: string[] }>();
  for (const device of devices) {
    const cupboard = deviceCupboard(site, device);
    const group = groups.get(cupboard?.key) ?? { cupboard, labels: [] };
    group.labels.push(device.display_label);
    groups.set(cupboard?.key, group);
  }
  return [...groups.values()]
    .map(({ cupboard, labels }) => (needsName(site, cupboard, home) ? `${cupboard!.name} · ${ranges(labels)}` : ranges(labels)))
    .join("; ");
}

/** A device's label, after its cupboard's name where more than one cupboard has devices, unless it is in `home`. */
export function labelIn(site: SiteDetail, device: Device, home?: Cupboard): string {
  const cupboard = deviceCupboard(site, device);
  return needsName(site, cupboard, home) ? `${cupboard!.name} · ${device.display_label}` : device.display_label;
}

/**
 * What an RCD or RCBO protects, as its label, the inspector and the door map list it: cupboard
 * by cupboard in the order the API lists them, those in another cupboard than its own after that
 * cupboard's name ("1–3; Shed · 4"); devices without a label are left out. Empty when it protects
 * nothing.
 */
export function protectsText(site: SiteDetail, device: Device): string {
  const devices = new Map(site.devices.map((each) => [each.id, each]));
  const listed = device.protects.flatMap((id) => devices.get(id) ?? []).filter((each) => each.display_label);
  return labelsByCupboard(site, listed, deviceCupboard(site, device));
}

/**
 * A device's label as a list of the whole site names it (the circuit table, the supply selects,
 * the history): after its cupboard's name when a device in another cupboard shows the same label,
 * "Studio · RCD 1", and alone otherwise.
 */
export function siteLabel(site: SiteDetail, device: Device): string {
  const label = device.display_label;
  if (!label || (lookups(site).labelCupboards.get(label)?.size ?? 0) < 2) return label;
  const cupboard = deviceCupboard(site, device);
  return cupboard ? `${cupboard.name} · ${label}` : label;
}

/** How a device is named across the site: `siteLabel`, then its name when that differs, else what kind it is. */
export function siteTitle(site: SiteDetail, device: Device): string {
  const name = device.name !== device.display_label ? device.name : "";
  return [siteLabel(site, device), name].filter(Boolean).join(" ") || DEVICE_KINDS[device.kind];
}

/** A label two or more devices of one cupboard show, which its door map cannot tell apart. */
export interface Clash {
  cupboard: Cupboard;
  label: string;
  devices: Device[];
}

/**
 * The labels shown by more than one device of the same cupboard, in the order of the cupboards
 * and of the devices' first places: only a label typed by hand can clash, since the cupboard's
 * numbering gives each number once. Devices that go by their name, with neither a number nor a
 * label of their own, show no label and are left out.
 */
export function clashes(site: SiteDetail): Clash[] {
  const found = new Map<string, Clash>();
  for (const device of site.devices) {
    if (device.label === null && device.number === null) continue;
    const cupboard = deviceCupboard(site, device);
    if (!cupboard || !device.display_label) continue;
    const key = `${cupboard.key}\n${device.display_label}`;
    const clash = found.get(key) ?? { cupboard, label: device.display_label, devices: [] };
    clash.devices.push(device);
    found.set(key, clash);
  }
  const order = new Map(cupboards(site).map((cupboard, index) => [cupboard.key, index]));
  return [...found.values()]
    .filter((clash) => clash.devices.length > 1)
    .sort((a, b) => order.get(a.cupboard.key)! - order.get(b.cupboard.key)!);
}

/** A clash in words, with the panels its devices are in: "Meter cupboard: 2 devices show the label “3” (in Hall and Shed)". */
export function clashText(site: SiteDetail, clash: Clash): string {
  const panels = [...new Set(clash.devices.flatMap((device) => panelOf(site, device)?.name ?? []))];
  return `${clash.cupboard.name}: ${clash.devices.length} devices show the label “${clash.label}” (in ${sentenceList(panels)})`;
}
