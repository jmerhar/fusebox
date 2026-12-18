/**
 * Sticker sheets for any template, in millimetres: the label strips of the rows chosen for
 * printing cut into pieces that fit a label, split only where one device ends and the next
 * begins, packed onto the template's labels in shelves, and the labels laid out page by page.
 *
 * Every piece is captioned with where it goes, and the caption is printed above it on the same
 * label. A piece too large for the template's labels even on its own (a row's labels taller than
 * a label, a device wider than one, or a warning sticker on a label smaller than
 * `WARNING_MIN_MM`) is left out and listed apart, so the page can say so.
 */

import type { Device, Panel, Row, SiteDetail, Template } from "../api";
import { warningFor, type Warning } from "./warning";

/** The margin kept clear inside each label's edge, which a sticker sheet's die-cut can miss. */
export const INSET_MM = 2;
/** The space between two pieces side by side, for the scissors. */
export const GAP_MM = 3;
/** The space between two shelves of pieces. */
export const SHELF_GAP_MM = 1.5;
/** The height of the caption above every piece. */
export const CAPTION_MM = 3.4;
/** The caption's font size, which a caption too long for its piece shrinks from. */
export const CAPTION_FONT_MM = 2.3;
/** The smallest a caption shrinks to; one that does not fit then is listed as cut short. */
export const CAPTION_MIN_MM = 1.2;
/**
 * The size of a warning sticker on a label large enough for it, when its words fit; a smaller
 * label gives it less, down to `WARNING_MIN_MM`, and more words make it larger, up to the
 * label's room (`warningSize`).
 */
export const WARNING_MM = { width: 110, height: 40 };
/** The smallest a warning sticker is printed, so it can be read; a smaller label cannot take one. */
export const WARNING_MIN_MM = { width: 60, height: 25 };
/** The warning's title and its words: the title's font, and the smallest the words shrink to. */
export const WARNING_FONT_MM = { title: 3.6, least: 2 };
/**
 * Paper within this distance of its edge is where many printers cannot print, so a piece that
 * reaches into it (or off the sheet), shifted by the printer nudge, is listed.
 */
export const PRINTER_MARGIN_MM = 4;
/** Slack for sizes that add up to a label's edge, against floating-point rounding. */
const SLACK_MM = 0.01;

/** A row's label strip, or part of it: devices next to each other, as they sit on the rail. */
export interface StripPiece {
  kind: "strip";
  panel: Panel;
  row: Row;
  devices: Device[];
  /** Where it goes, as "Hall · Row 2 · modules 1–6". */
  caption: string;
  width: number;
  height: number;
}

/** The second-power-source warning sticker of a panel that needs one. */
export interface WarningPiece {
  kind: "warning";
  panel: Panel;
  caption: string;
  width: number;
  height: number;
}

export type Piece = StripPiece | WarningPiece;

/** A piece where it is packed: its top-left corner inside a label's inset, caption included. */
export interface Placed {
  piece: Piece;
  x: number;
  y: number;
}

/** One label of a sheet, numbered from 1 across every page, at its place on the page. */
export interface Sticker {
  number: number;
  x: number;
  y: number;
  items: Placed[];
}

/** One sheet of the template, with the labels used on it. */
export interface Page {
  stickers: Sticker[];
}

/** The whole print: its pages, and the pieces too large for the template's labels. */
export interface Layout {
  pages: Page[];
  tooLarge: Piece[];
}

/** The room on one of a template's labels for pieces and their captions. */
export function room(template: Template): { width: number; height: number } {
  return { width: template.label_width_mm - 2 * INSET_MM, height: template.label_height_mm - 2 * INSET_MM };
}

/** Where each label of a template sits on its page, row by row and left to right. */
export function slots(template: Template): { x: number; y: number }[] {
  const result: { x: number; y: number }[] = [];
  for (let row = 0; row < template.rows; row++) {
    for (let column = 0; column < template.columns; column++) {
      result.push({
        x: template.margin_left_mm + column * (template.label_width_mm + template.gap_x_mm),
        y: template.margin_top_mm + row * (template.label_height_mm + template.gap_y_mm),
      });
    }
  }
  return result;
}

/** Modules a to b, 1-based, as a caption says it. */
const modules = (first: number, last: number) => (first === last ? `module ${first}` : `modules ${first}–${last}`);

/**
 * The runs of a row's devices that touch: a free module between two devices ends one run and
 * starts the next, since the two pieces are stuck on apart.
 */
function runs(devices: Device[]): Device[][] {
  const result: Device[][] = [];
  let previous: Device | undefined;
  for (const device of devices) {
    if (previous && device.position === previous.position + previous.span) result.at(-1)!.push(device);
    else result.push([device]);
    previous = device;
  }
  return result;
}

/**
 * A run of devices split into parts of at most `most` modules, at device boundaries only: the
 * fewest parts that hold it, and among those the split whose largest part is smallest, so the
 * parts come out as even as the devices allow. A device wider than `most` is a part of its own.
 */
export function split(run: Device[], most: number): Device[][] {
  // best[i]: the best split of the first i devices, as its parts, largest part and where its
  // last part starts.
  const best: { parts: number; largest: number; from: number }[] = [{ parts: 0, largest: 0, from: 0 }];
  for (let end = 1; end <= run.length; end++) {
    let width = 0;
    let choice: { parts: number; largest: number; from: number } | undefined;
    for (let from = end - 1; from >= 0; from--) {
      width += run[from]!.span;
      if (width > most && from < end - 1) break;
      const parts = best[from]!.parts + 1;
      const largest = Math.max(best[from]!.largest, width);
      if (!choice || parts < choice.parts || (parts === choice.parts && largest < choice.largest)) {
        choice = { parts, largest, from };
      }
    }
    best.push(choice!);
  }
  const parts: Device[][] = [];
  for (let end = run.length; end > 0; end = best[end]!.from) parts.unshift(run.slice(best[end]!.from, end));
  return parts;
}

/**
 * The room a warning sticker's words take beside its triangle, from its outer size: its border
 * (0.6 mm), padding (2.5 mm across, 1.5 mm down), the triangle (15 mm) and the gap after it (2 mm).
 */
const WARNING_TEXT = { width: 2 * (0.6 + 2.5) + 15 + 2, height: 2 * (0.6 + 1.5) };
/**
 * An average character's width as a share of its size in the warning's condensed face, rounded
 * up to allow for the room a line loses where it wraps.
 */
const WARNING_CHAR = 0.5;

/** How tall a warning's words are, in mm, set `width` mm wide at the title's starting size. */
function warningHeight(warning: Warning, width: number): number {
  const title = WARNING_FONT_MM.title;
  const words = title * 0.68;
  const lines = (text: string, size: number) =>
    text.split("\n").reduce((sum, paragraph) => sum + Math.max(1, Math.ceil((paragraph.length * WARNING_CHAR * size) / width)), 0);
  const instructions = warning.instructions ? lines(warning.instructions, words) * words * 1.1 + 0.6 : 0;
  return lines(warning.title, title) * title * 1.05 + 0.8 + lines(warning.body, words) * words * 1.1 + instructions;
}

/**
 * A warning sticker's size on a label with `space` for it beside its caption: `WARNING_MM` when
 * its words fit that at their starting size, else taller, then as wide as the label too, as
 * their length asks, up to the label's room. The page then shrinks the words to fit, and lists
 * the sticker if they would go below `WARNING_FONT_MM.least`.
 */
export function warningSize(warning: Warning, space: { width: number; height: number }): { width: number; height: number } {
  const most = { width: space.width, height: space.height - CAPTION_MM };
  const needed = (width: number) => warningHeight(warning, width - WARNING_TEXT.width) + WARNING_TEXT.height;
  let width = Math.min(WARNING_MM.width, most.width);
  if (needed(width) > most.height) width = most.width;
  return { width, height: Math.min(most.height, Math.max(WARNING_MM.height, needed(width))) };
}

/**
 * Every piece to print for `site` on `template`: the strips of each row chosen for printing, in
 * panel and rail order, then a warning sticker for each panel that needs one.
 */
export function pieces(site: SiteDetail, template: Template): Piece[] {
  const space = room(template);
  const result: Piece[] = [];
  for (const panel of site.panels) {
    const most = Math.max(1, Math.floor((space.width + SLACK_MM) / panel.module_width_mm));
    panel.rows.forEach((row, index) => {
      if (!row.print) return;
      const onRow = site.devices.filter((device) => device.row_id === row.id);
      for (const run of runs(onRow)) {
        for (const part of split(run, most)) {
          const first = part[0]!.position + 1;
          const last = part.at(-1)!.position + part.at(-1)!.span;
          result.push({
            kind: "strip",
            panel,
            row,
            devices: part,
            caption: `${panel.name} · Row ${index + 1} · ${modules(first, last)}`,
            width: (last - first + 1) * panel.module_width_mm,
            height: row.label_height_mm,
          });
        }
      }
    });
  }
  for (const panel of site.panels.filter((each) => each.needs_warning)) {
    result.push({
      kind: "warning",
      panel,
      caption: `Warning sticker · ${panel.name}, beside its main switch or on its door`,
      ...warningSize(warningFor(site, panel), space),
    });
  }
  return result;
}

/**
 * Whether a piece, caption included, fits on one of the template's labels at all; a warning
 * sticker shrunk below `WARNING_MIN_MM` to fit does not.
 */
export function fits(piece: Piece, template: Template): boolean {
  const space = room(template);
  const small = piece.width < WARNING_MIN_MM.width - SLACK_MM || piece.height < WARNING_MIN_MM.height - SLACK_MM;
  if (piece.kind === "warning" && small) return false;
  return (
    piece.height > 0 &&
    piece.width <= space.width + SLACK_MM &&
    piece.height + CAPTION_MM <= space.height + SLACK_MM
  );
}

/** A label being filled: its shelves, each with its top, height and how far it is filled. */
interface Bin {
  shelves: { y: number; height: number; x: number }[];
  /** The top of the next shelf. */
  y: number;
  items: Placed[];
}

/**
 * Pack pieces onto labels in shelves, tallest first (and widest first among equals): each piece
 * goes on the first shelf of the first label with room beside what is there, else on a new
 * shelf of the first label with room below, else on a new label. Every piece must fit a label
 * (`fits`).
 */
export function pack(list: Piece[], template: Template): Placed[][] {
  const space = room(template);
  const sorted = [...list].sort((a, b) => b.height - a.height || b.width - a.width);
  const bins: Bin[] = [];
  for (const piece of sorted) {
    const height = piece.height + CAPTION_MM;
    if (!placeOnShelf(bins, piece, height, space.width) && !placeOnNewShelf(bins, piece, height, space.height)) {
      bins.push({ shelves: [{ y: 0, height, x: piece.width + GAP_MM }], y: height + SHELF_GAP_MM, items: [{ piece, x: 0, y: 0 }] });
    }
  }
  return bins.map((bin) => bin.items);
}

/** Put a piece beside the others on the first shelf, of any label, tall and wide enough for it. */
function placeOnShelf(bins: Bin[], piece: Piece, height: number, width: number): boolean {
  for (const bin of bins) {
    for (const shelf of bin.shelves) {
      if (height <= shelf.height + SLACK_MM && shelf.x + piece.width <= width + SLACK_MM) {
        bin.items.push({ piece, x: shelf.x, y: shelf.y });
        shelf.x += piece.width + GAP_MM;
        return true;
      }
    }
  }
  return false;
}

/** Start a new shelf for a piece on the first label with room for it below its shelves. */
function placeOnNewShelf(bins: Bin[], piece: Piece, height: number, roomHeight: number): boolean {
  const bin = bins.find((each) => each.y + height <= roomHeight + SLACK_MM);
  if (!bin) return false;
  bin.shelves.push({ y: bin.y, height, x: piece.width + GAP_MM });
  bin.items.push({ piece, x: 0, y: bin.y });
  bin.y += height + SHELF_GAP_MM;
  return true;
}

/**
 * The print of `site` on `template`: its pieces packed onto labels, page by page, from label
 * `start` of the first sheet (1, the first, unless a partly used sheet goes in first; a start
 * past the sheet's last label is its last).
 */
export function layout(site: SiteDetail, template: Template, start = 1): Layout {
  const all = pieces(site, template);
  const packed = pack(
    all.filter((piece) => fits(piece, template)),
    template,
  );
  const places = slots(template);
  const skipped = Math.min(Math.max(1, Math.floor(start)), places.length) - 1;
  const pages: Page[] = [];
  packed.forEach((items, index) => {
    const at = index + skipped;
    if (index === 0 || at % places.length === 0) pages.push({ stickers: [] });
    pages.at(-1)!.stickers.push({ number: at + 1, ...places[at % places.length]!, items });
  });
  return { pages, tooLarge: all.filter((piece) => !fits(piece, template)) };
}

/**
 * The pieces that print off the paper, or within `PRINTER_MARGIN_MM` of its edge, where the
 * printer nudge shifts them, caption included: in the order they are printed.
 */
export function offPaper(pages: Page[], template: Template, nudge: { x: number; y: number }): Piece[] {
  const edge = PRINTER_MARGIN_MM - SLACK_MM;
  return pages.flatMap((page) =>
    page.stickers.flatMap((sticker) =>
      sticker.items
        .filter(({ piece, x, y }) => {
          const left = sticker.x + INSET_MM + x + nudge.x;
          const top = sticker.y + INSET_MM + y + nudge.y;
          return (
            left < edge ||
            top < edge ||
            left + piece.width > template.page_width_mm - edge ||
            top + piece.height + CAPTION_MM > template.page_height_mm - edge
          );
        })
        .map(({ piece }) => piece),
    ),
  );
}

/**
 * The test print's calibration bar, in millimetres: the bar that must measure 100 mm with its
 * words under it, the box the two take, and how far inside the paper's edge it is kept, clear of
 * the margin a printer cannot reach.
 */
export const CALIBRATION_MM = { bar: 100, width: 100, height: 4.5, edge: 10 };
/** The room a label's number takes in its corner on the test print, from the label's edges. */
export const NUMBER_MM = { width: 22, height: 5 };
/** The room kept between the calibration bar and anything printed near it. */
const CLEARANCE_MM = 1;

/** A rectangle on the page. */
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Whether two rectangles, one grown by `CLEARANCE_MM` on every side, overlap. */
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width + CLEARANCE_MM &&
  b.x - CLEARANCE_MM < a.x + a.width &&
  a.y < b.y + b.height + CLEARANCE_MM &&
  b.y - CLEARANCE_MM < a.y + a.height;

/**
 * Where the calibration bar goes on a page of the test print: its top-left corner, at least
 * `CALIBRATION_MM.edge` inside the paper's edge. The first place from the top, then from the
 * left, clear of every label of the template (in a margin or a gap between labels); else clear
 * of the labels used on this page (below the last of them); else clear of every piece printed on
 * it and its label's number. Null where nothing is clear, or the page is too small. The labels
 * and pieces print shifted by the printer nudge, so they are compared where they print.
 */
export function calibrationSpot(template: Template, page: Page, nudge: { x: number; y: number }): { x: number; y: number } | null {
  const { width, height, edge } = CALIBRATION_MM;
  const shifted = (box: Box): Box => ({ ...box, x: box.x + nudge.x, y: box.y + nudge.y });
  const label = (spot: { x: number; y: number }): Box =>
    shifted({ ...spot, width: template.label_width_mm, height: template.label_height_mm });
  const printed = page.stickers.flatMap((sticker) => [
    ...sticker.items.map((item) =>
      shifted({
        x: sticker.x + INSET_MM + item.x,
        y: sticker.y + INSET_MM + item.y,
        width: item.piece.width,
        height: item.piece.height + CAPTION_MM,
      }),
    ),
    // The label's number, in its bottom-right corner.
    shifted({
      x: sticker.x + template.label_width_mm - NUMBER_MM.width,
      y: sticker.y + template.label_height_mm - NUMBER_MM.height,
      ...NUMBER_MM,
    }),
  ]);
  const passes = [slots(template).map(label), page.stickers.map(label), printed];
  for (const boxes of passes) {
    const ys = steps(edge, template.page_height_mm - edge - height, boxes.map((box) => box.y + box.height + CLEARANCE_MM));
    const xs = steps(edge, template.page_width_mm - edge - width, boxes.map((box) => box.x + box.width + CLEARANCE_MM));
    for (const y of ys) {
      for (const x of xs) {
        const bar = { x, y, width, height };
        if (!boxes.some((box) => overlaps(bar, box))) return { x, y };
      }
    }
  }
  return null;
}

/**
 * The places on a 0.5 mm grid from `start` to `end` where the calibration bar's top (or left)
 * edge can first come clear of a box: `start` itself and the first grid steps at or past each
 * box's far edge, in order. The first clear place from the top, then from the left, on that grid
 * is always among them, since stepping back from it brings it over the box it just cleared; a
 * step either side of each is included against floating-point rounding.
 */
function steps(start: number, end: number, edges: number[]): number[] {
  const last = Math.floor((end + SLACK_MM - start) * 2);
  const ks = new Set([0]);
  for (const edge of edges) {
    const k = Math.ceil((edge - start) * 2);
    for (const near of [k - 1, k, k + 1]) if (near >= 0 && near <= last) ks.add(near);
  }
  if (last < 0) return [];
  return [...ks].sort((a, b) => a - b).map((k) => start + k / 2);
}

/**
 * Where the calibration bar goes on each page of the test print, and whether it needs a page of
 * its own: when no page has room for it, it is printed on an extra, otherwise empty, sheet,
 * centred across a sheet too narrow for its margin.
 */
export function calibration(
  template: Template,
  pages: Page[],
  nudge: { x: number; y: number },
): { spots: ({ x: number; y: number } | null)[]; extra: { x: number; y: number } | null } {
  const spots = pages.map((page) => calibrationSpot(template, page, nudge));
  if (spots.some(Boolean)) return { spots, extra: null };
  const { width, edge } = CALIBRATION_MM;
  const extra = calibrationSpot(template, { stickers: [] }, nudge) ?? { x: Math.max(0, (template.page_width_mm - width) / 2), y: edge };
  return { spots, extra };
}
