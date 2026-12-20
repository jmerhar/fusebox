/**
 * A cupboard's door map's content: each of its panels' rows drawn small, a legend of the colour
 * groups, the table of its devices, and the tips. Each cupboard has a door map of its own, for
 * its own door, within which every label is unambiguous; a label from another cupboard follows
 * that cupboard's name. Every derived value it shows (labels, colours, what an RCD protects, the
 * protecting device, the printed and site phases, the warnings) comes from the API.
 */

import type { Device, Panel, Row, SiteDetail } from "../api";
import { phaseText } from "../diagram";
import { cells, inkOn, labelFace, NO_GROUP_COLOUR } from "../drawing";
import { type Cupboard, cupboards, deviceCupboard, labelsByCupboard, protectsText, siteLabel } from "../labels";
import { DEVICE_KINDS } from "../words";

/** The margin kept clear on every side of each printed page of the door map. */
export const MAP_MARGIN_MM = 10;

/** One module or device of a row as the door map draws it. */
export interface MapCell {
  position: number;
  span: number;
  /** The number or code in the coloured band; "" for a free module. */
  band: string;
  colour: string;
  /** The band's text colour (`inkOn`). */
  ink: string;
  /** What goes under the band (`cellName`): the device's name, or what an unnamed RCD protects. */
  name: string;
  free: boolean;
}

/** A row of a panel, numbered from 1, with its cells. */
export interface MapRow {
  row: Row;
  number: number;
  /** Its width as a share of the panel's widest row, by modules, so a short rail draws short. */
  share: number;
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
  /** The phase its label prints, with the grid connection's name for it where the two differ. */
  phase: string;
}

/** A panel's lines of the circuit table, under its name when more than one of the cupboard's panels has devices. */
export interface TableGroup {
  panel: Panel;
  /** The panel's name as a heading, or "" in a cupboard of one panel with devices. */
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

/** The devices in `cupboard`, in rail order. */
const devicesIn = (site: SiteDetail, cupboard: Cupboard) => site.devices.filter((device) => deviceCupboard(site, device)?.key === cupboard.key);

/**
 * The door maps to print: one cupboard's, or every cupboard's in the site's order when `only` is
 * undefined; a cupboard with no panel has none.
 */
export const mapsOf = (site: SiteDetail, only?: Cupboard): Cupboard[] =>
  (only ? [only] : cupboards(site)).filter((cupboard) => cupboard.panels.length > 0);

/**
 * What the door map writes under a device's band, which holds its label: its name where that
 * says more than the label, and for an RCD without a name of its own, what it protects ("1–4").
 */
function cellName(site: SiteDetail, device: Device): string {
  if (device.kind === "rcd" && !device.name) return protectsText(site, device);
  return device.name !== device.display_label ? device.name : "";
}

/**
 * The name column of an RCD without a name of its own in the door map's table: what it
 * protects, else what it is.
 */
function rcdName(site: SiteDetail, device: Device): string {
  const protects = protectsText(site, device);
  return protects ? `Protects ${protects}` : DEVICE_KINDS.rcd;
}

/**
 * A panel's rows as the door map draws them: every device, and every free module hatched, each
 * row as wide as its modules make it beside the panel's widest.
 */
export function mapRows(site: SiteDetail, panel: Panel): MapRow[] {
  const widest = Math.max(1, ...panel.rows.map((row) => row.modules));
  return panel.rows.map((row, index) => ({
    row,
    number: index + 1,
    share: row.modules / widest,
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
            ink: inkOn(device.group_colour ?? NO_GROUP_COLOUR),
            name: cellName(site, device),
            free: false,
          }
        : { position, span: 1, band: "", colour: "", ink: "", name: "", free: true },
    ),
  }));
}

/**
 * A cupboard's legend: each group of its devices, as "RCD 2: protects 1–4", in rail order of the
 * RCDs heading them; one entry for each colour its RCBOs are banded in, listing them; and what no
 * RCD protects, when anything in it is. An RCD of the cupboard lists all it protects, a label of
 * another cupboard after that cupboard's name ("RCD 2: protects 1–4; Garage · 1–3"); an RCD of
 * another cupboard is named with its cupboard and lists only what it protects in this one
 * ("Meter cupboard · RCD 2: protects 5").
 */
export function legend(site: SiteDetail, cupboard: Cupboard): LegendEntry[] {
  const inside = devicesIn(site, cupboard);
  const heads = new Set(inside.flatMap((device) => (device.group === null ? [] : [device.group])));
  const entries: LegendEntry[] = [];
  const rcbos = new Map<string, Device[]>();
  for (const device of site.devices) {
    if (device.group !== device.id || !heads.has(device.id)) continue;
    const colour = device.group_colour ?? NO_GROUP_COLOUR;
    if (device.kind === "rcbo") {
      rcbos.set(colour, [...(rcbos.get(colour) ?? []), device]);
      continue;
    }
    // An RCD of another cupboard is explained by what it protects here.
    const foreign = deviceCupboard(site, device)?.key !== cupboard.key;
    const listed = device.protects
      .flatMap((id) => deviceOf(site, id) ?? [])
      .filter((each) => each.display_label && (!foreign || deviceCupboard(site, each)?.key === cupboard.key));
    const protects = labelsByCupboard(site, listed, cupboard);
    entries.push({ colour, text: `${siteLabel(site, device, cupboard)}: ${protects ? `protects ${protects}` : "protects nothing yet"}` });
  }
  for (const [colour, devices] of rcbos) entries.push({ colour, text: `RCBO, its own RCD built in: ${labelsByCupboard(site, devices, cupboard)}` });
  if (inside.some((device) => device.group === null)) {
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
 * The table of a cupboard's devices in rail order, panel by panel, with its details as its label
 * shows them, leaving out panels with nothing in them. The protecting RCD names its cupboard when
 * it is in another one, and the phase is the one its sticker prints, followed by the grid
 * connection's name for it behind a crossed feed: "L1 (site L2)".
 */
export function table(site: SiteDetail, cupboard: Cupboard): TableGroup[] {
  const detailed = { ...site, show_details: true };
  const used = new Set(site.devices.map((device) => device.row_id));
  const headed = cupboard.panels.filter((panel) => panel.rows.some((row) => used.has(row.id))).length > 1;
  return cupboard.panels.map((panel) => ({
    panel,
    heading: headed ? panel.name : "",
    lines: panel.rows.flatMap((row) =>
      site.devices
        .filter((device) => device.row_id === row.id)
        .map((device) => {
          const face = labelFace(device, detailed, panel, row);
          const protector = device.protecting_device_id === null ? undefined : deviceOf(site, device.protecting_device_id);
          let rcd = "–";
          if (device.protecting_device_id === device.id) rcd = "own";
          else if (protector) rcd = siteLabel(site, protector, cupboard);
          const name = device.name || (device.kind === "rcd" ? rcdName(site, device) : DEVICE_KINDS[device.kind]);
          return {
            device,
            colour: face.colour,
            label: device.display_label,
            name,
            details: face.details === face.name || face.details === name ? "" : face.details,
            equipment: equipment(device),
            rcd,
            phase: phaseText(device),
          };
        }),
    ),
  })).filter((group) => group.lines.length > 0);
}

/**
 * The tips at the foot of a cupboard's map: what to do when an RCD trips and testing them, when
 * anything in it is behind one, and reading a surge protector's window, when it has one. The
 * cupboard's second-power-source warning is on its warning stickers, beside the map.
 */
export function tips(site: SiteDetail, cupboard: Cupboard): Tip[] {
  const result: Tip[] = [];
  const inside = devicesIn(site, cupboard);
  if (inside.some((device) => device.group !== null)) {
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
  if (inside.some((device) => device.kind === "spd")) {
    result.push({
      title: "Surge protector",
      text: "Its status window shows green while it protects. A red window means a cartridge to replace.",
    });
  }
  return result;
}
