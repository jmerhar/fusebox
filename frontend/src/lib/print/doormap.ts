/**
 * The door map's content: each panel's rows drawn small, a legend of the colour groups, the
 * table of every device, and the tips. Every derived value it shows (labels, colours, what an
 * RCD protects, the protecting device, the site phase, the warnings) comes from the API.
 */

import type { Device, Panel, Row, SiteDetail } from "../api";
import { cells, labelFace, NO_GROUP_COLOUR } from "../drawing";
import { ranges } from "../format";
import { DEVICE_KINDS } from "../words";
import { warnings } from "./warning";

/** The margin kept clear on every side of each printed page of the door map. */
export const MAP_MARGIN_MM = 10;

/** One module or device of a row as the door map draws it. */
export interface MapCell {
  position: number;
  span: number;
  /** The number or code in the coloured band; "" for a free module. */
  band: string;
  colour: string;
  /** The name, shown only where the cell is wider than one module. */
  name: string;
  free: boolean;
}

/** A row of a panel, numbered from 1, with its cells. */
export interface MapRow {
  row: Row;
  number: number;
  cells: MapCell[];
}

/** One entry of the legend. */
export interface LegendEntry {
  colour: string;
  text: string;
}

/** One line of the circuit table. */
export interface TableLine {
  device: Device;
  colour: string;
  label: string;
  name: string;
  details: string;
  /** What it is: kind, poles, rating, sensitivity, RCD type, make and model. */
  equipment: string;
  /** The RCD or RCBO protecting it: its label, "own" for an RCBO, "–" for none. */
  rcd: string;
  phase: string;
}

/** A panel's lines of the circuit table, under its name when more than one panel has devices. */
export interface TableGroup {
  panel: Panel;
  /** The panel's name as a heading, or "" on a site of one panel. */
  heading: string;
  lines: TableLine[];
}

/** A tip at the foot of the map. */
export interface Tip {
  title: string;
  text: string;
}

/** The device with this id. */
const deviceOf = (site: SiteDetail, id: number) => site.devices.find((device) => device.id === id);

/** The panel a device sits in. */
const panelOf = (site: SiteDetail, device: Device) => site.panels.find((panel) => panel.rows.some((row) => row.id === device.row_id));

/**
 * Whether labels need their panel's name to say which device they mean: whether more than one
 * panel has devices in it.
 */
const manyPanels = (site: SiteDetail) =>
  site.panels.filter((panel) => site.devices.some((device) => panel.rows.some((row) => row.id === device.row_id))).length > 1;

/**
 * Devices' labels as a short list (`ranges`), panel by panel in the order given; where more
 * than one panel has devices, each panel's labels follow its name, except those in `home`:
 * "1–5; Garage · 1–4".
 */
function labelsByPanel(site: SiteDetail, devices: Device[], home?: Panel): string {
  const groups = new Map<Panel | undefined, string[]>();
  for (const device of devices) {
    const panel = panelOf(site, device);
    groups.set(panel, [...(groups.get(panel) ?? []), device.display_label]);
  }
  return [...groups]
    .map(([panel, labels]) => (manyPanels(site) && panel && panel !== home ? `${panel.name} · ${ranges(labels)}` : ranges(labels)))
    .join("; ");
}

/** A device's label, after its panel's name where more than one panel has devices, unless it is in `home`. */
function labelIn(site: SiteDetail, device: Device, home?: Panel): string {
  const panel = panelOf(site, device);
  return manyPanels(site) && panel && panel !== home ? `${panel.name} · ${device.display_label}` : device.display_label;
}

/** A panel's rows as the door map draws them: every device, and every free module hatched. */
export function mapRows(site: SiteDetail, panel: Panel): MapRow[] {
  return panel.rows.map((row, index) => ({
    row,
    number: index + 1,
    cells: cells(
      row,
      site.devices.filter((device) => device.row_id === row.id),
    ).map(({ position, device }) =>
      device
        ? {
            position,
            span: device.span,
            band: device.display_label,
            colour: device.group_colour ?? NO_GROUP_COLOUR,
            name: device.span > 1 && device.name !== device.display_label ? device.name : "",
            free: false,
          }
        : { position, span: 1, band: "", colour: "", name: "", free: true },
    ),
  }));
}

/**
 * The legend: each RCD's group, as "RCD 2: protects 1–4", in rail order; one entry for each
 * colour RCBOs are banded in, listing them; and what no RCD protects, when anything is. Where
 * more than one panel has devices, every label names its panel ("Hall · RCD 2: protects 1–4;
 * Garage · 1–3"), apart from an RCD's circuits in its own panel.
 */
export function legend(site: SiteDetail): LegendEntry[] {
  const entries: LegendEntry[] = [];
  const rcbos = new Map<string, Device[]>();
  for (const device of site.devices) {
    if (device.group !== device.id) continue;
    const colour = device.group_colour ?? NO_GROUP_COLOUR;
    if (device.kind === "rcbo") {
      rcbos.set(colour, [...(rcbos.get(colour) ?? []), device]);
      continue;
    }
    const protectedDevices = device.protects.flatMap((id) => deviceOf(site, id) ?? []).filter((each) => each.display_label);
    const protects = labelsByPanel(site, protectedDevices, panelOf(site, device));
    entries.push({ colour, text: `${labelIn(site, device)}: ${protects ? `protects ${protects}` : "protects nothing yet"}` });
  }
  for (const [colour, devices] of rcbos) entries.push({ colour, text: `RCBO, its own RCD built in: ${labelsByPanel(site, devices)}` });
  if (site.devices.some((device) => device.group === null)) {
    entries.push({ colour: NO_GROUP_COLOUR, text: "Not behind an RCD" });
  }
  return entries;
}

/** What a device is, in a few words: "RCD 4P 40 A 30 mA type A, Hager CDA440D". */
export function equipment(device: Device): string {
  const words = [
    DEVICE_KINDS[device.kind],
    device.poles > 1 ? `${device.poles}P` : "",
    device.rating,
    device.sensitivity_ma !== null ? `${device.sensitivity_ma} mA` : "",
    device.rcd_type ? `type ${device.rcd_type}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return [words, device.make_model].filter(Boolean).join(", ");
}

/**
 * The table of every device in rail order, panel by panel, with its details as its label shows
 * them, leaving out panels with nothing in them. The protecting RCD names its panel when it is
 * in another one.
 */
export function table(site: SiteDetail): TableGroup[] {
  const detailed = { ...site, show_details: true };
  return site.panels.map((panel) => ({
    panel,
    heading: manyPanels(site) ? panel.name : "",
    lines: panel.rows.flatMap((row) =>
      site.devices
        .filter((device) => device.row_id === row.id)
        .map((device) => {
          const face = labelFace(device, detailed, panel, row);
          const protector = device.protecting_device_id === null ? undefined : deviceOf(site, device.protecting_device_id);
          let rcd = "–";
          if (device.protecting_device_id === device.id) rcd = "own";
          else if (protector) rcd = labelIn(site, protector, panel);
          return {
            device,
            colour: face.colour,
            label: device.display_label,
            name: device.name || DEVICE_KINDS[device.kind],
            details: face.details === face.name ? "" : face.details,
            equipment: equipment(device),
            rcd,
            phase: device.site_phase ?? "",
          };
        }),
    ),
  })).filter((group) => group.lines.length > 0);
}

/**
 * The tips at the foot of the map: what to do when an RCD trips and testing them, when the site
 * has any; each panel's second-power-source warning; the owner's isolation instructions, when
 * written; and reading a surge protector's window, when the site has one.
 */
export function tips(site: SiteDetail): Tip[] {
  const result: Tip[] = [];
  if (site.devices.some((device) => device.kind === "rcd" || device.kind === "rcbo")) {
    result.push(
      {
        title: "An RCD tripped?",
        text: "Switch off every breaker in its colour, switch the RCD back on, then switch the breakers on one at a time. The one that trips it again has the fault: leave it off and unplug what is on it.",
      },
      {
        title: "Test the RCDs",
        text: "Press the T button on each RCD and RCBO twice a year. It should switch off at once; switch it back on.",
      },
    );
  }
  for (const warning of warnings(site)) {
    result.push({ title: `${warning.panel.name}: ${warning.title}`, text: warning.body });
  }
  if (site.isolation_instructions) result.push({ title: "Isolation", text: site.isolation_instructions });
  if (site.devices.some((device) => device.kind === "spd")) {
    result.push({
      title: "Surge protector",
      text: "Its status window shows green while it protects. A red window means a cartridge to replace.",
    });
  }
  return result;
}
