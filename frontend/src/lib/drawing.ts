/**
 * The panel drawing's geometry and words, in millimetres: devices on their rails and the label
 * strip under each row, laid out as the printed labels are. Every derived value it shows (the
 * label, number, group colour, protecting device, printed phase, what an RCD protects) comes
 * from the API; this only places and words them.
 */

import type { Device, Panel, Row, SiteDetail } from "./api";
import { deviceCupboard, protectsText, siteLabel } from "./labels";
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
/** The smallest a label's band or foot text shrinks to, to fit its width, in millimetres. */
export const LINE_MIN_MM = 1.2;
/**
 * The least height a label's band keeps, in millimetres, so its number stays readable on a short
 * label (a 25 mm row's band would be under 4 mm at its usual share); the room comes from the
 * name. On a label too short for that, it takes no more than `LINE_MAX_SHARE` of it.
 */
export const BAND_MIN_MM = 5;
/** The least height a label's foot keeps, in millimetres, as the band does (`BAND_MIN_MM`). */
export const FOOT_MIN_MM = 3.5;
/** The most of a label's height its band and its foot each take, keeping room for the name. */
export const LINE_MAX_SHARE = 0.3;
/** The band colour of a device in no RCD's group. */
export const NO_GROUP_COLOUR = "#4b5563";

/** The dark and light ink a band's text takes, whichever reads better on its colour. */
export const INK = { dark: "#111111", light: "#ffffff" } as const;

/** A colour's relative luminance (WCAG 2), from "#rgb" or "#rrggbb"; null for anything else. */
function luminance(colour: string): number | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour.trim())?.[1];
  if (!hex) return null;
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
  const [r, g, b] = [0, 2, 4].map((at) => {
    const channel = parseInt(full.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The ink for text on a band of `colour`: dark or light, whichever contrasts more with it
 * (WCAG 2), so a label stays readable whatever colour its RCD is given; light on a colour it
 * cannot read.
 */
export function inkOn(colour: string): string {
  const background = luminance(colour);
  if (background === null) return INK.light;
  const contrast = (ink: number) => (Math.max(ink, background) + 0.05) / (Math.min(ink, background) + 0.05);
  return contrast(luminance(INK.dark)!) > contrast(luminance(INK.light)!) ? INK.dark : INK.light;
}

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
  /** The band's text colour, dark or light by `inkOn`. */
  ink: string;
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
  /** The band's and the foot's starting font sizes, which text too wide for them shrinks from. */
  bandFont: number;
  footFont: number;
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
  const bandHeight = Math.min(Math.max(Math.min(6.5, height * 0.15), BAND_MIN_MM), height * LINE_MAX_SHARE);
  const footHeight = Math.min(Math.max(Math.min(4.4, height * 0.1), FOOT_MIN_MM), height * LINE_MAX_SHARE);
  const band = device.display_label === device.name ? "" : device.display_label;
  const home = deviceCupboard(site, device);
  const label = (id: number) => {
    const other = site.devices.find((each) => each.id === id);
    return other ? siteLabel(site, other, home) : "";
  };
  const protects = protectsText(site, device);
  const automatic = protects ? `Protects ${protects}` : "";
  const phase = device.printed_phase === "3-phase" && device.span === 1 ? "3~" : device.printed_phase;
  const foot = [site.show_rating && device.rating, site.show_phase && phase].filter(Boolean).join(" · ");
  const available = height - bandHeight - (foot ? footHeight : 0);
  let tag = "";
  if (device.span > 1 && device.kind !== "rcd" && device.protecting_device_id !== null) {
    tag = device.protecting_device_id === device.id ? "own RCD" : label(device.protecting_device_id);
  }
  const colour = device.group_colour ?? NO_GROUP_COLOUR;
  return {
    band,
    colour,
    ink: inkOn(colour),
    tag,
    name: device.name || (band ? "" : DEVICE_KINDS[device.kind]),
    details: site.show_details ? device.details || automatic : "",
    foot,
    width,
    bandHeight,
    footHeight,
    bandFont: bandHeight * 0.62,
    footFont: footHeight * 0.66,
    base: vertical ? Math.min(4.3, width * 0.25) : Math.min(5.8, available * 0.22, width * 0.16),
    vertical,
  };
}

/** How many modules are free on `row` from `position` up to the next device or the rail's end. */
export function freeRun(row: Row, devices: Device[], position: number): number {
  const next = Math.min(row.modules, ...devices.filter((device) => device.position >= position).map((device) => device.position));
  return Math.max(0, next - position);
}
