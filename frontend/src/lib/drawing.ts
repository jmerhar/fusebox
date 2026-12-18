/**
 * The panel drawing's geometry and words, in millimetres: devices on their rails and the label
 * strip under each row, laid out as the printed labels are. Every derived value it shows (the
 * label, number, group colour, protecting device, printed phase, what an RCD protects) comes
 * from the API; this only places and words them.
 */

import type { Device, Panel, Row, SiteDetail } from "./api";
import { ranges } from "./format";
import { DEVICE_KINDS } from "./words";

/** CSS pixels in a millimetre. */
export const MM = 96 / 25.4;
/** The plate's padding left and right of its rows, in millimetres. */
export const PLATE_PADDING_MM = 3;
/**
 * The narrowest a plate is drawn, in millimetres, padding included: wide enough for a panel's
 * name of a word or two and an empty panel's "No rows yet." on one line each.
 */
export const MIN_PLATE_MM = 50;
/** The smallest scale the drawing shrinks to; a frame narrower than that scrolls sideways. */
export const MIN_SCALE = 0.5;
/** The band colour of a device in no RCD's group. */
export const NO_GROUP_COLOUR = "#4b5563";

/** What fills a row's rail at a module: a device starting there, or a free module. */
export type Cell = { position: number; device: Device | null };

/** A row's rail from left to right: each device where it starts, and every module none covers. */
export function cells(row: Row, devices: Device[]): Cell[] {
  const starts = new Map(devices.map((device) => [device.position, device]));
  const result: Cell[] = [];
  for (let position = 0; position < row.modules; ) {
    const device = starts.get(position);
    result.push({ position, device: device ?? null });
    position += device ? device.span : 1;
  }
  return result;
}

/** A panel's drawn width in millimetres: its widest row and the plate's padding, or MIN_PLATE_MM. */
export function panelWidth(panel: Panel): number {
  const modules = Math.max(0, ...panel.rows.map((row) => row.modules));
  return Math.max(MIN_PLATE_MM, modules * panel.module_width_mm + 2 * PLATE_PADDING_MM);
}

/**
 * The scale that fits the widest panel into `available` CSS pixels: never above true size,
 * and never below MIN_SCALE, under which the frame scrolls instead.
 */
export function scaleToFit(panels: Panel[], available: number): number {
  const widest = Math.max(0, ...panels.map(panelWidth)) * MM;
  if (widest === 0 || available <= 0) return 1;
  return Math.min(1, Math.max(MIN_SCALE, available / widest));
}

/** What a label shows and how it is laid out, in millimetres. */
export interface LabelFace {
  /** The coloured band at the top: the number or code, and its colour. */
  band: string;
  colour: string;
  /** Beside the number on a wide label: the RCD protecting it ("own RCD" for an RCBO). */
  tag: string;
  /** The large text, and the small print under it. */
  name: string;
  details: string;
  /** The line at the foot: rating and phase, as the site's settings choose. */
  foot: string;
  width: number;
  bandHeight: number;
  footHeight: number;
  /** The name's starting font size before it is shrunk to fit. */
  base: number;
  /** A narrow, tall label sets its text sideways. */
  vertical: boolean;
}

/** The face of `device`'s label on its row in `panel`, from its values and the site's settings. */
export function labelFace(device: Device, site: SiteDetail, panel: Panel, row: Row): LabelFace {
  const width = device.span * panel.module_width_mm;
  const height = row.label_height_mm;
  const vertical = device.span === 1 && height > width * 1.6;
  const bandHeight = Math.min(6.5, height * 0.15);
  const footHeight = Math.min(4.4, height * 0.1);
  const band = device.display_label === device.name ? "" : device.display_label;
  const label = (id: number) => site.devices.find((other) => other.id === id)?.display_label ?? "";
  const protects = device.protects.map(label).filter(Boolean);
  const automatic = protects.length > 0 ? `Protects ${ranges(protects)}` : "";
  const phase = device.printed_phase === "3-phase" && device.span === 1 ? "3~" : device.printed_phase;
  const foot = [site.show_rating && device.rating, site.show_phase && phase].filter(Boolean).join(" · ");
  const available = height - bandHeight - (foot ? footHeight : 0);
  let tag = "";
  if (device.span > 1 && device.kind !== "rcd" && device.protecting_device_id !== null) {
    tag = device.protecting_device_id === device.id ? "own RCD" : label(device.protecting_device_id);
  }
  return {
    band,
    colour: device.group_colour ?? NO_GROUP_COLOUR,
    tag,
    name: device.name || (band ? "" : DEVICE_KINDS[device.kind]),
    details: site.show_details ? device.details || automatic : "",
    foot,
    width,
    bandHeight,
    footHeight,
    base: vertical ? Math.min(4.3, width * 0.25) : Math.min(5.8, available * 0.22, width * 0.16),
    vertical,
  };
}

/** How many modules are free on `row` from `position` up to the next device or the rail's end. */
export function freeRun(row: Row, devices: Device[], position: number): number {
  const next = Math.min(row.modules, ...devices.filter((device) => device.position >= position).map((device) => device.position));
  return Math.max(0, next - position);
}
