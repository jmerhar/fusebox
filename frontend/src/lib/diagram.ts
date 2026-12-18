/**
 * What the wiring diagram needs beyond the layout the API sends: the words in each box, cut to
 * fit it, the symbol for each kind, the label of a crossed feed, and how the drawing is split
 * into printed pages. Every fact about the installation comes from the API; this only words and
 * arranges it.
 */

import type { Device, Diagram, DiagramBox, DiagramEdge, DiagramRect, DiagramRef, SiteDetail, SupplyNode } from "./api";
import { DEVICE_KINDS, NODE_KINDS } from "./words";

/** The width of a character of the diagram's monospaced face, as a share of its size (common
 * monospaced faces are within half a percent of it, which the space kept on a box's right
 * takes up). */
export const CHAR_WIDTH = 0.6;

/** The sizes of the diagram's text, in CSS pixels. */
export const FONT = { heading: 9, title: 12, name: 11, detail: 10, phase: 11, label: 10 } as const;

/** Where things sit inside a box, in CSS pixels from its top-left corner. */
export const INSIDE = {
  /** The width of the colour band of the box's group, down its left side. */
  band: 5,
  /** The kind's symbol: its corner and size. */
  symbolX: 10,
  symbolY: 8,
  symbol: 20,
  /** Where the text starts, and the space kept free on the right. */
  textX: 36,
  right: 8,
  /** The lightning mark (`LIVE_MEANING`), under the symbol: its size, and its distance from the
   * box's bottom. */
  badge: 14,
  badgeInset: 6,
} as const;

/** What the lightning mark marks: an element on a power source's path back to the grid connection
 * (the connection itself, the grid's side, is never marked), fed from where a source connects, or
 * supplied by a backup unit on that path, which keeps it live from the source with the grid side
 * off. Other elements can be live too, so it never means "safe". */
export const LIVE_MEANING = "On a power source's path to the grid connection, fed from where it connects, or supplied by a backup unit on that path";

/** The warning a site with a power source carries, on screen and on every printed page. */
export const SOURCES_NOTE =
  "With power sources present, parts of the installation can be live with the grid switched off. Isolate and verify before working.";

/** A key naming an element across the API's lists: "device:12" or "node:3". */
export const refKey = (ref: DiagramRef): string => `${ref.type}:${ref.id}`;

/** The characters a reader sees (graphemes), near enough for fitting: a flag's two letters; or
 * a character with its combining marks, skin tone and tags, and the symbols (emoji) joined to it.
 * Not Intl.Segmenter, which Firefox lacks before 125. The backend's `diagram.graphemes` splits
 * text the same way, and fixtures/text-cells.json holds the two to the same counts. */
const GRAPHEME = /\p{Regional_Indicator}{2}|[^\p{M}\u200d](?:[\p{M}\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]|\u200d\p{So})*|[\s\S]/gu;

/** Characters drawn as emoji, from a colour font a little wider than two cells of the face. */
const EMOJI = /\p{Emoji_Presentation}|\ufe0f|\p{Regional_Indicator}/u;
/** Characters the East Asian scripts draw two cells of the face wide: Unicode's wide and
 * full-width characters, apart from the emoji. */
const WIDE =
  /^(?:[\u1100-\u115f\u2329\u232a\u2630-\u2637\u268a-\u268f\u2e80-\u303e\u3041-\u3247\u3250-\ua4c6\ua960-\ua97c\uac00-\ud7a3\uf900-\ufad9\ufe10-\ufe19\ufe30-\ufe6b\uff01-\uff60\uffe0-\uffe6]|[\u{16fe0}-\u{1b2fb}\u{1d300}-\u{1d376}\u{1f200}-\u{1f265}\u{20000}-\u{3fffd}])/u;
/** A grapheme of characters that draw nothing: a joiner, a soft hyphen. */
const NOTHING = /^\p{Cf}+$/u;

/** How many cells of the monospaced face `grapheme` takes: two and a half for an emoji, two for
 * a wide character, none for one that draws nothing, else one. */
const cells = (grapheme: string): number => (NOTHING.test(grapheme) ? 0 : EMOJI.test(grapheme) ? 2.5 : WIDE.test(grapheme) ? 2 : 1);

/** The graphemes of `text`. */
const graphemes = (text: string): string[] => text.match(GRAPHEME) ?? [];

/** How wide `text` is at `size` in the monospaced face. */
export const textWidth = (text: string, size: number): number =>
  graphemes(text).reduce((sum, grapheme) => sum + cells(grapheme), 0) * size * CHAR_WIDTH;

/** `text` cut between graphemes to fit `width` at `size` in the monospaced face, ending in "…"
 * when cut. */
export function fit(text: string, width: number, size: number): string {
  if (textWidth(text, size) <= width) return text;
  const room = width - textWidth("…", size);
  let kept = "";
  let used = 0;
  for (const grapheme of graphemes(text)) {
    used += cells(grapheme) * size * CHAR_WIDTH;
    if (used > room) break;
    kept += grapheme;
  }
  return room < 0 ? "" : `${kept.trimEnd()}…`;
}

/** What a box says, before it is fitted: an incoming device's panel above, its label and phase,
 * its name, and a line of ratings. */
export interface BoxText {
  heading: string;
  title: string;
  phase: string;
  name: string;
  detail: string;
}

/** One line of text in a box, fitted and placed. */
export interface Line {
  text: string;
  x: number;
  y: number;
  size: number;
  part: "heading" | "title" | "phase" | "name" | "detail";
  anchor: "start" | "end";
}

/** An element as the diagram draws it. */
export interface Drawn {
  key: string;
  box: DiagramBox;
  kind: string;
  /** A power source (an inverter, a battery…). */
  source: boolean;
  /** On a power source's path to the grid connection, fed from where one connects, or supplied by a backup
   * unit on that path (`LIVE_MEANING`). */
  live: boolean;
  colour: string | null;
  /** What keeps it supplied when it is backed up ("kept supplied by Backup unit"), else "". */
  backup: string;
  /** Where it stands in rail order (panels, their rows, then modules), for a device; nodes after. */
  rail: number;
  text: BoxText;
  lines: Line[];
  /** Everything the box says, uncut, for a tooltip. */
  tooltip: string;
}

/** The line of ratings under a device's name: what its kind is rated by. */
function ratings(device: Device): string {
  const parts =
    device.kind === "spd"
      ? [device.spd_type && `Type ${device.spd_type}`, device.spd_config, device.spd_signalling ? "signal" : ""]
      : [
          device.rating,
          device.sensitivity_ma === null ? "" : `${device.sensitivity_ma} mA`,
          device.rcd_type ? `type ${device.rcd_type}` : "",
          device.poles > 1 && device.kind !== "rcd" ? `${device.poles}P` : "",
        ];
  return parts.filter(Boolean).join(" · ");
}

/** A device's phase in the grid connection's terms, after the phase its panel prints when the
 * two differ: "Brown (site Black)" behind a crossed feed. */
export function phaseText(device: Device): string {
  const { printed_phase: printed, site_phase: site } = device;
  return printed && site && printed !== site ? `${printed} (site ${site})` : (site ?? "");
}

/** What a device's box says; `panel` names its panel above it, for a panel's incoming device or
 * a label another panel uses too. */
export function deviceText(device: Device, panel: string): BoxText {
  const kind = DEVICE_KINDS[device.kind];
  const name = device.name && device.name !== device.display_label ? device.name : "";
  const fallback = device.kind === "breaker" || device.display_label.includes(kind) ? "" : kind;
  return {
    heading: panel,
    title: device.display_label || kind,
    phase: phaseText(device),
    name: name || (device.display_label ? fallback : ""),
    detail: ratings(device),
  };
}

/** What a node's box says, its kind under its name unless the name already says it; `source`
 * when it generates or stores power. */
export function nodeText(node: SupplyNode, source: boolean): BoxText {
  const kind = NODE_KINDS[node.kind];
  const named = node.name.trim();
  return {
    heading: "",
    title: named || kind,
    phase: "",
    name: named && named.toLowerCase() !== kind.toLowerCase() ? kind : "",
    detail: source ? "Power source" : "",
  };
}

/** A box's text fitted into a box `width` wide, right of its symbol and the mark under it. */
export function boxLines(text: BoxText, width: number): Line[] {
  const right = width - INSIDE.right;
  const room = right - INSIDE.textX;
  // The baselines of the lines, lower when a heading takes the top one.
  const rows = text.heading ? { heading: 13, title: 29, name: 45, detail: 61 } : { heading: 0, title: 21, name: 39, detail: 57 };
  const lines: Line[] = [];
  const add = (part: Line["part"], value: string, y: number, width: number, anchor: Line["anchor"] = "start") => {
    const fitted = fit(value, width, FONT[part]);
    if (fitted) lines.push({ text: fitted, x: anchor === "end" ? right : INSIDE.textX, y, size: FONT[part], part, anchor });
  };
  add("heading", text.heading, rows.heading, room);
  // The phase takes half the line, or whatever a shorter label leaves it.
  const phaseRoom = Math.max(room / 2, room - textWidth(text.title, FONT.title) - 6);
  const phase = fit(text.phase, phaseRoom, FONT.phase);
  add("phase", phase, rows.title, phaseRoom, "end");
  add("title", text.title, rows.title, room - (phase ? textWidth(phase, FONT.phase) + 6 : 0));
  add("name", text.name, rows.name, room);
  add("detail", text.detail, rows.detail, room);
  return lines.sort((a, b) => a.y - b.y || (a.anchor === "start" ? -1 : 1));
}

/** Every drawn element of `site`, in the order the API lists the boxes. A device names its
 * panel above its label when it is the panel's incoming device, or when a device in another
 * panel has the same label, so "RCD 1" always says which one it is. */
export function describe(site: SiteDetail, diagram: Diagram): Drawn[] {
  const devices = new Map(site.devices.map((device) => [device.id, device]));
  const nodes = new Map(site.nodes.map((node) => [node.id, node]));
  const rows = new Map(
    site.panels.flatMap((panel, panelIndex) => panel.rows.map((row, rowIndex) => [row.id, { panel, rank: panelIndex * 1e6 + rowIndex * 1e3 }] as const)),
  );
  // The panels each label is used in.
  const used = new Map<string, Set<number>>();
  for (const device of site.devices) {
    const panel = rows.get(device.row_id)?.panel;
    if (panel && device.display_label) used.set(device.display_label, (used.get(device.display_label) ?? new Set()).add(panel.id));
  }
  const fedBy = (kind: DiagramEdge["kind"]) => new Set(diagram.edges.filter((edge) => edge.kind === kind).map((edge) => refKey(edge.child)));
  // A cable into a device makes it its panel's incoming device; every drawn source is
  // connected by a line of its own kind.
  const incoming = fedBy("cable");
  const sources = fedBy("source");
  return diagram.boxes.flatMap((box): Drawn[] => {
    const key = refKey(box.ref);
    const element = box.ref.type === "device" ? devices.get(box.ref.id) : nodes.get(box.ref.id);
    if (!element) return [];
    const source = sources.has(key);
    let text: BoxText;
    let rail = Infinity;
    if (box.ref.type === "device") {
      const device = element as Device;
      const place = rows.get(device.row_id);
      const shared = (used.get(device.display_label)?.size ?? 0) > 1;
      text = deviceText(device, place && (incoming.has(key) || shared) ? place.panel.name : "");
      rail = (place?.rank ?? 0) + device.position;
    } else {
      text = nodeText(element as SupplyNode, source);
    }
    const live = element.second_source;
    const backup = element.backed_up ? backupText(site, diagram, box.rect) : "";
    return [
      {
        key,
        box,
        kind: element.kind,
        source,
        live,
        colour: element.group_colour,
        backup,
        rail,
        text,
        lines: boxLines(text, box.rect.width),
        tooltip: [text.heading, text.title, text.phase, text.name, text.detail, backup && capital(backup), live ? LIVE_MEANING : ""]
          .filter(Boolean)
          .join("\n"),
      },
    ];
  });
}

/** `text` with its first letter a capital. */
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What keeps a backed-up box supplied: the backup unit whose shaded region holds it, the
 * innermost where they nest, by its name. */
function backupText(site: SiteDetail, diagram: Diagram, rect: DiagramRect): string {
  const holding = diagram.regions
    .filter(({ rect: area }) => area.x <= rect.x && area.y <= rect.y && rect.x + rect.width <= area.x + area.width && rect.y + rect.height <= area.y + area.height)
    .sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height)[0];
  const unit = holding && site.nodes.find((node) => node.id === holding.backup_unit_id);
  return `kept supplied by ${unit?.name.trim() || "the backup unit"}`;
}

/** An element in the text version of the diagram: what its box says, the phases its supply
 * link crosses, and what it feeds, in the order the drawing shows them. */
export interface Branch {
  item: Drawn;
  crossed: string;
  children: Branch[];
}

/** The supply tree the drawing shows, as `Branch`es from each grid connection: an element's
 * devices in rail order (as the panels hold them), then its nodes left to right, then top to
 * bottom, as they stand in the drawing. */
export function supplyTree(drawn: Drawn[], diagram: Diagram): Branch[] {
  const links = new Map(diagram.edges.map((edge) => [refKey(edge.child), edge]));
  const shown = new Set(drawn.map((item) => item.key));
  const fed = new Map<string, Drawn[]>();
  const roots: Drawn[] = [];
  for (const item of drawn) {
    const link = links.get(item.key);
    const parent = link && shown.has(refKey(link.parent)) ? refKey(link.parent) : null;
    if (parent) fed.set(parent, [...(fed.get(parent) ?? []), item]);
    else roots.push(item);
  }
  const place = (a: Drawn, b: Drawn) =>
    (a.rail === b.rail ? 0 : a.rail < b.rail ? -1 : 1) || a.box.rect.x - b.box.rect.x || a.box.rect.y - b.box.rect.y;
  const grow = (item: Drawn): Branch => {
    const link = links.get(item.key);
    return { item, crossed: link ? crossedText(link) : "", children: (fed.get(item.key) ?? []).sort(place).map(grow) };
  };
  return roots.sort(place).map(grow);
}

/** What a branch of the text version says: everything its box says, uncut, what keeps it
 * supplied when it is backed up, its lightning mark (which the text version explains once, as
 * `LIVE_MEANING`), and the phases its link crosses. */
export function branchText({ item, crossed }: Branch): string {
  const { heading, title, name, detail, phase } = item.text;
  const parts = [
    heading ? `${heading}: ${title}` : title,
    name,
    detail,
    phase,
    item.backup,
    item.live ? "lightning mark" : "",
    crossed && `phases crossed ${crossed}`,
  ];
  return parts.filter(Boolean).join(" · ");
}

/** What names a box in a few words: its panel and title, its name, and what keeps it supplied
 * when it is backed up. */
export function boxName({ text: { heading, title, name }, backup }: Pick<Drawn, "text" | "backup">): string {
  return [heading ? `${heading}: ${title}` : title, name, backup].filter(Boolean).join(" · ");
}

/** What the label of a crossed feed says: each supply phase and the phase it arrives on. */
export const crossedText = (edge: DiagramEdge): string =>
  edge.crossed.map((pair) => `${pair.supply}→${pair.own}`).join(" ");

/** A crossed feed's label in the room the layout sized for it: each pair, the supply's phase and
 * the phase it arrives on, on a line of its own, right-aligned beside the line. The layout makes
 * the room as wide as the longest pair and a line high for each, so nothing is cut. */
export function crossedLines(edge: DiagramEdge, label: DiagramRect): { text: string; x: number; y: number; size: number }[] {
  const pitch = label.height / edge.crossed.length;
  return edge.crossed.map((pair, index) => ({
    text: `${pair.supply}→${pair.own}`,
    x: label.x + label.width,
    // The baseline sits a descender's depth above the bottom of the pair's line.
    y: label.y + (index + 1) * pitch - FONT.label * 0.25,
    size: FONT.label,
  }));
}

/** What an element not connected to a grid connection is called in the list of them. */
export function unconnectedText(site: SiteDetail, ref: DiagramRef): string {
  if (ref.type === "device") {
    const device = site.devices.find((each) => each.id === ref.id);
    if (!device) return "";
    const panel = site.panels.find((each) => each.rows.some((row) => row.id === device.row_id));
    const text = deviceText(device, "");
    const parts = [text.title, text.name, DEVICE_KINDS[device.kind], panel?.name];
    return parts.filter((part, index) => part && parts.indexOf(part) === index).join(" · ");
  }
  const node = site.nodes.find((each) => each.id === ref.id);
  return node ? [node.name, NODE_KINDS[node.kind]].filter(Boolean).join(" · ") : "";
}

/** Each kind's symbol, as SVG path data in a 20 × 20 box, drawn as a line. */
export const SYMBOLS: Record<string, string> = {
  grid: "M10 1 L4 19 M10 1 L16 19 M3 6 H17 M6.5 11 H13.5 M5.3 15 H14.7",
  meter: "M18 10 A8 8 0 1 1 2 10 A8 8 0 1 1 18 10 M10 11 L14 6 M6 14 H14",
  backup_unit: "M2 3 H18 V17 H2 Z M5 8 H13 M11 6 L13 8 L11 10 M15 12 H7 M9 10 L7 12 L9 14",
  switch: "M10 1 V7 M10 19 V13 M10 13 L5 6",
  isolator: "M10 1 V7 M10 19 V13 M10 13 L5 6 M8 7 H12",
  breaker: "M10 1 V7 M10 19 V13 M10 13 L5 6 M8.5 5.5 L11.5 8.5 M11.5 5.5 L8.5 8.5",
  rcd: "M10 1 V7 M10 19 V13 M10 13 L5 6 M14.5 16 A4.5 2 0 1 1 5.5 16 A4.5 2 0 1 1 14.5 16",
  rcbo: "M10 1 V7 M10 19 V13 M10 13 L5 6 M8.5 5.5 L11.5 8.5 M11.5 5.5 L8.5 8.5 M14.5 16 A4.5 2 0 1 1 5.5 16 A4.5 2 0 1 1 14.5 16",
  spd: "M10 1 V4 M6 4 H14 V12 H6 Z M11 5.5 L8.5 8 H11.5 L9 10.5 M10 12 V15 M5 15 H15 M7 17 H13 M9 19 H11",
  inverter: "M2 2 H18 V18 H2 Z M2 18 L18 2 M4 7 Q5.5 4.5 7 7 T10 7 M10.5 13 H16 M10.5 15.5 H16",
  microinverters: "M1 3 H11 V13 H1 Z M1 13 L11 3 M9 7 H19 V17 H9 Z M9 17 L19 7",
  battery: "M10 1 V6 M4 6 H16 M7 9 H13 M4 12 H16 M7 15 H13 M10 15 V19",
  generator: "M18 10 A8 8 0 1 1 2 10 A8 8 0 1 1 18 10 M5.5 10 Q7.75 5.5 10 10 T14.5 10",
  terminal: "M7 10 A2 2 0 1 1 3 10 A2 2 0 1 1 7 10 M17 10 A2 2 0 1 1 13 10 A2 2 0 1 1 17 10 M7 10 H13",
  other: "M3 3 H17 V17 H3 Z",
};

/** The mark of an element on a power source's path (`LIVE_MEANING`): a lightning bolt, filled,
 * in a 14 × 14 box. */
export const LIVE_MARK = "M8.5 0.5 L2.5 8 H6.5 L5.5 13.5 L11.5 6 H7.5 Z";

/** How far outside a part of the drawing a box, line or region still counts as in it, in CSS
 * pixels: past the widest stroke, so a page shows the edge of what stands just beyond it. */
const CROP_MARGIN = 4;

/** Whether two rectangles share any area; a line, a rectangle with no width or height, meets
 * one it passes inside. */
const meets = (a: DiagramRect, b: DiagramRect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Whether `edge`'s line or label reaches into `area`. */
function reaches(edge: DiagramEdge, area: DiagramRect): boolean {
  if (edge.label && meets(edge.label, area)) return true;
  return edge.points.slice(1).some((to, index) => {
    const from = edge.points[index]!;
    const run = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) };
    return meets(run, area);
  });
}

/** `diagram` with only the boxes, lines and regions that reach into `view`, for a printed page,
 * which then draws its own part rather than the whole drawing clipped. */
export function crop(diagram: Diagram, view: DiagramRect): Diagram {
  const area = { x: view.x - CROP_MARGIN, y: view.y - CROP_MARGIN, width: view.width + 2 * CROP_MARGIN, height: view.height + 2 * CROP_MARGIN };
  return {
    ...diagram,
    boxes: diagram.boxes.filter((box) => meets(box.rect, area)),
    edges: diagram.edges.filter((edge) => reaches(edge, area)),
    regions: diagram.regions.filter((region) => meets(region.rect, area)),
  };
}

/** The paper the diagram prints on: its long and short sides in millimetres. */
export const PAPER = { A4: [297, 210], A3: [420, 297], Letter: [279.4, 215.9] } as const;
export type Paper = keyof typeof PAPER;
/** The printed page's margin, in mm. */
export const PRINT_MARGIN = 10;
/** The room kept under the drawing for its caption, warning and legend, in mm: more on a narrow
 * page, where the legend wraps onto more lines. The longest site name and phase names measured
 * in Chrome take 25 mm at 190 mm wide and 19 mm at 277 mm or wider, and these leave 2 mm over. */
export const PRINT_FOOTER = { narrow: 27, wide: 21 } as const;

/** The room kept under the drawing on a page whose printable width is `width` mm. */
export const printFooter = (width: number): number => (width < 250 ? PRINT_FOOTER.narrow : PRINT_FOOTER.wide);
/** The smallest and largest print scale, in millimetres per CSS pixel: at the smallest, the
 * smallest text in a box prints at about 5 pt. */
export const MIN_SCALE = 0.2;
export const MAX_SCALE = 0.3;
/** How far below `MIN_SCALE` a diagram shrinks where that prints it on fewer pages: its
 * smallest text then prints at about 4.5 pt. */
export const SHRINK_SCALE = 0.18;
/** How many steps a diagram tries on the way from `MIN_SCALE` down to `SHRINK_SCALE`. */
const SHRINK_STEPS = 8;

/** A printed page of the diagram: the part of the drawing it shows, and its row and column
 * among the rows and columns printed, from 1. */
export type PrintPage = DiagramRect & { row: number; column: number };

/** How the diagram prints on a paper size: the page's size and orientation for `@page`, the
 * scale, the area each page draws in and the room under it for the footer (mm), how many rows
 * and columns of pages it is cut into, and the pages, leaving out those with nothing on them. */
export interface PrintPlan {
  size: string;
  scale: number;
  width: number;
  height: number;
  footer: number;
  rows: number;
  columns: number;
  pages: PrintPage[];
}

/** How far a page's edge stays from a box it does not cut, in CSS pixels: clear of its outline. */
export const CUT_GUTTER = 2;

/**
 * Where to cut a length into parts at most `most` long, a gutter clear of every one of `spans`
 * (the extents of the boxes along that axis) where possible: the boundaries, from 0 to `length`.
 *
 * Each cut is the furthest clean point in reach, which is the limit itself or a gutter before
 * a box's start. Where no point in reach is clean (a tree whose parents stand between their
 * children's columns covers the whole width), it falls where it crosses the fewest boxes, at
 * least half a part along so no part is a sliver, and the furthest such point.
 */
export function cuts(spans: [number, number][], length: number, most: number): number[] {
  // Where boxes start and end being crossed, sorted: a cut at `at` crosses every box whose
  // start lies a gutter before it and whose end does not lie a gutter before it.
  const starts = spans.map(([start]) => start - CUT_GUTTER).sort((a, b) => a - b);
  const ends = spans.map(([, end]) => end + CUT_GUTTER).sort((a, b) => a - b);
  const crossing = (at: number) => below(starts, at, false) - below(ends, at, true);
  const boundaries = [0];
  let start = 0;
  while (length - start > most) {
    const limit = start + most;
    // The count of boxes crossed changes only at a gutter from a box's edge, so its fewest is
    // at one of those or the limit.
    const points = [limit, ...within(starts, start, limit), ...within(ends, start, limit)];
    const clean = points.filter((at) => crossing(at) === 0);
    let cut = clean.length > 0 ? Math.max(...clean) : limit;
    if (clean.length === 0) {
      for (const at of points.filter((each) => each >= start + most / 2)) {
        const fewer = crossing(at) - crossing(cut);
        if (fewer < 0 || (fewer === 0 && at > cut)) cut = at;
      }
    }
    boundaries.push(cut);
    start = cut;
  }
  boundaries.push(length);
  return boundaries;
}

/** How many of `sorted` are below `at`, or at it too when `inclusive`, by binary search. */
function below(sorted: number[], at: number, inclusive: boolean): number {
  let [low, high] = [0, sorted.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < at || (inclusive && sorted[middle] === at)) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The values of `sorted` after `start`, up to `limit`. */
const within = (sorted: number[], start: number, limit: number): number[] =>
  sorted.slice(below(sorted, start, true), below(sorted, limit, true));

/** How `diagram` prints on `paper`: one page at a readable scale when it fits, else as few pages
 * as the two orientations allow, cut between boxes, leaving out pages with no box or label on
 * them. Where printing a little smaller, down to `SHRINK_SCALE`, takes fewer pages, it prints
 * that much smaller, rather than leave a page holding a sliver of it. */
export function printPlan(diagram: Diagram, paper: Paper): PrintPlan {
  const [long, short] = PAPER[paper];
  // Boxes and phase labels are cut only where no cut between them will do: the layout puts
  // every box's top on one grid, which leaves room to cut across between any two rows of it.
  const rects = [...diagram.boxes.map((box) => box.rect), ...diagram.edges.flatMap((edge) => (edge.label ? [edge.label] : []))];
  const plans = (["landscape", "portrait"] as const).map((orientation): PrintPlan => {
    const [pageWidth, pageHeight] = orientation === "landscape" ? [long, short] : [short, long];
    const width = pageWidth - 2 * PRINT_MARGIN;
    const footer = printFooter(width);
    const height = pageHeight - 2 * PRINT_MARGIN - footer;
    const size = `${paper} ${orientation}`;
    const whole = Math.min(width / diagram.width, height / diagram.height);
    if (whole >= MIN_SCALE) {
      const pages = [{ x: 0, y: 0, width: diagram.width, height: diagram.height, row: 1, column: 1 }];
      return { size, scale: Math.min(whole, MAX_SCALE), width, height, footer, rows: 1, columns: 1, pages };
    }
    /** The pages at `scale`, cut between boxes, with no box or label left out. */
    const tile = (scale: number): PrintPlan => {
      const xs = cuts(
        rects.map((r) => [r.x, r.x + r.width]),
        diagram.width,
        width / scale,
      );
      const ys = cuts(
        rects.map((r) => [r.y, r.y + r.height]),
        diagram.height,
        height / scale,
      );
      const pages: PrintPage[] = [];
      for (let row = 0; row + 1 < ys.length; row++) {
        for (let column = 0; column + 1 < xs.length; column++) {
          const page = { x: xs[column]!, y: ys[row]!, width: xs[column + 1]! - xs[column]!, height: ys[row + 1]! - ys[row]! };
          if (rects.some((rect) => meets(rect, page))) pages.push({ ...page, row, column });
        }
      }
      // Rows and columns are numbered among those printed, leaving out any with nothing on it.
      const rows = [...new Set(pages.map((page) => page.row))];
      const columns = [...new Set(pages.map((page) => page.column))].sort((a, b) => a - b);
      for (const page of pages) {
        page.row = rows.indexOf(page.row) + 1;
        page.column = columns.indexOf(page.column) + 1;
      }
      return { size, scale, width, height, footer, rows: rows.length, columns: columns.length, pages };
    };
    // The smallest scale, the scales that fit the whole or a row or column of pages fewer
    // exactly (a hair under, against rounding), and steps between, down to SHRINK_SCALE: the
    // fewest pages, and the largest scale that gives them. Where the cuts fall between boxes
    // decides how many pages a scale takes, so each is tried rather than worked out.
    const smallest = tile(MIN_SCALE);
    const exact = [whole, ((smallest.columns - 1) * width) / diagram.width, ((smallest.rows - 1) * height) / diagram.height];
    const steps = Array.from({ length: SHRINK_STEPS }, (_, step) => MIN_SCALE - ((MIN_SCALE - SHRINK_SCALE) * (step + 1)) / SHRINK_STEPS);
    const scales = [...exact.map((scale) => scale * (1 - 1e-9)), ...steps]
      .filter((scale) => scale >= SHRINK_SCALE && scale < MIN_SCALE)
      .sort((a, b) => b - a);
    return scales.map(tile).reduce((best, plan) => (plan.pages.length < best.pages.length ? plan : best), smallest);
  });
  const [landscape, portrait] = plans as [PrintPlan, PrintPlan];
  if (portrait.pages.length !== landscape.pages.length) return portrait.pages.length < landscape.pages.length ? portrait : landscape;
  return portrait.scale > landscape.scale ? portrait : landscape;
}
