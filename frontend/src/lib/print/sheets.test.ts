import { describe, expect, it } from "vitest";
import { cupboard, device, SITE_DETAIL } from "../../testing";
import type { CupboardDetail, Device, Panel, SiteDetail } from "../api";
import { cupboards } from "../labels";
import {
  CALIBRATION_MM,
  calibration,
  calibrationSpot,
  CAPTION_MM,
  GAP_MM,
  INSET_MM,
  layout,
  NUMBER_MM,
  offPaper,
  pack,
  type Piece,
  pieces,
  type Placed,
  room,
  slots,
  split,
  type StripPiece,
  WARNING_MIN_MM,
  WARNING_MM,
  warningSize,
} from "./sheets";
import { L7168, LETTER } from "./testing";
import type { Warning } from "./warning";

/** A row of a made-up site: its modules, label height, whether it prints, and its devices. */
type RowSpec = { modules: number; height?: number; print?: boolean; spans: (number | null)[] };

/**
 * A made-up site of panels with rows; each row's `spans` fill it from the left, a number a
 * device that many modules wide and null a free module. `warning` marks the panels that need
 * the warning, by index, and `together` the panels in one "Meter cupboard", whose warning is
 * theirs together; every other panel is a cupboard of its own, named after it. A cupboard that
 * needs the warning carries one sticker for it.
 */
function siteOf(panels: RowSpec[][], { warning = [] as number[], together = [] as number[], moduleWidth = 17.5 } = {}): SiteDetail {
  let ids = 100;
  const devices: Device[] = [];
  const built: Panel[] = panels.map((rows, panelIndex) => {
    const panelId = panelIndex + 1;
    return {
      id: panelId,
      site_id: 3,
      name: `Panel ${panelId}`,
      cupboard_id: together.includes(panelIndex) ? 1000 : panelId,
      position: panelIndex,
      module_width_mm: moduleWidth,
      numbering: "sequential",
      needs_warning: warning.includes(panelIndex),
      warning_sources: warning.includes(panelIndex) ? [31] : [],
      backed_up: false,
      backup_sourced: false,
      rows: rows.map((spec, rowIndex) => {
        const rowId = panelId * 10 + rowIndex;
        let position = 0;
        for (const span of spec.spans) {
          if (span !== null) {
            ids += 1;
            devices.push(device({ id: ids, row_id: rowId, position, kind: "breaker", span, display_label: String(ids) }));
          }
          position += span ?? 1;
        }
        return {
          id: rowId,
          panel_id: panelId,
          position: rowIndex,
          modules: spec.modules,
          label_height_mm: spec.height ?? 57,
          print: spec.print ?? true,
        };
      }),
    };
  });
  const grouped: CupboardDetail[] = [];
  for (const panel of built) {
    const shared = grouped.find((each) => each.id === panel.cupboard_id);
    const warned = { needs_warning: panel.needs_warning, warning_sources: panel.warning_sources };
    if (!shared) {
      const name = panel.cupboard_id === 1000 ? "Meter cupboard" : panel.name;
      grouped.push(cupboard({ id: panel.cupboard_id, name, panel_ids: [panel.id], ...warned }));
    } else {
      shared.panel_ids.push(panel.id);
      if (panel.needs_warning) Object.assign(shared, warned);
    }
  }
  for (const each of grouped) {
    if (each.needs_warning) each.stickers = [{ id: each.id, cupboard_id: each.id, position: 0, title: "Second power source", text: "", print: true }];
  }
  return { ...SITE_DETAIL, panels: built, cupboards: grouped, devices };
}

const strips = (list: Piece[]) => list.filter((piece): piece is StripPiece => piece.kind === "strip");
const spans = (list: Device[]) => list.map((d) => d.span);

describe("template geometry", () => {
  it("places Avery L7168's two labels one above the other inside its margins", () => {
    expect(slots(L7168)).toEqual([
      { x: 5.2, y: 5 },
      { x: 5.2, y: 148.5 },
    ]);
    expect(room(L7168)).toEqual({ width: 199.6 - 2 * INSET_MM, height: 143.5 - 2 * INSET_MM });
  });

  it("lays out any grid row by row, left to right, with its margins and gaps", () => {
    const places = slots(LETTER);
    expect(places).toHaveLength(12);
    expect(places.slice(0, 4)).toEqual([
      { x: 5, y: 4 },
      { x: 74, y: 4 },
      { x: 143, y: 4 },
      { x: 5, y: 72.5 },
    ]);
    expect(places.at(-1)).toEqual({ x: 143, y: 4 + 3 * 68.5 });
    // The last label ends inside the page.
    expect(places.at(-1)!.x + LETTER.label_width_mm).toBeLessThanOrEqual(LETTER.page_width_mm);
    expect(places.at(-1)!.y + LETTER.label_height_mm).toBeLessThanOrEqual(LETTER.page_height_mm);
  });
});

/**
 * A split's parts and its largest part, or null when a part holds more than `most` modules and
 * more than one device.
 */
function score(parts: number[][], most: number): [number, number] | null {
  const widths = parts.map((part) => part.reduce((sum, span) => sum + span, 0));
  if (parts.some((part, i) => part.length > 1 && widths[i]! > most)) return null;
  return [parts.length, Math.max(...widths)];
}

/** The best score of any split of `list`, found by trying every set of cuts. */
function bestScore(list: number[], most: number): [number, number] {
  let best: [number, number] | null = null;
  for (let cuts = 0; cuts < 2 ** (list.length - 1); cuts++) {
    const parts: number[][] = [[list[0]!]];
    for (let i = 1; i < list.length; i++) {
      if (cuts & (1 << (i - 1))) parts.push([list[i]!]);
      else parts.at(-1)!.push(list[i]!);
    }
    const each = score(parts, most);
    if (each && (!best || each[0] < best[0] || (each[0] === best[0] && each[1] < best[1]))) best = each;
  }
  return best!;
}

describe("split", () => {
  const run = (...list: number[]) => list.map((span, i) => device({ id: i + 1, row_id: 1, position: 0, kind: "breaker", span }));

  it("leaves a run that fits as it is", () => {
    expect(split(run(1, 2, 1), 10).map(spans)).toEqual([[1, 2, 1]]);
  });

  it("shares a long run out evenly between as few parts as hold it", () => {
    // 14 modules where 10 fit: two parts of 7, not 10 and 4.
    expect(split(run(...Array<number>(14).fill(1)), 10).map(spans)).toEqual([Array(7).fill(1), Array(7).fill(1)]);
  });

  it("splits only between devices, never through one", () => {
    const parts = split(run(4, 4, 4, 1), 10);
    expect(parts.map(spans)).toEqual([[4, 4], [4, 1]]);
    for (const part of parts) expect(part.reduce((sum, d) => sum + d.span, 0)).toBeLessThanOrEqual(10);
  });

  it("puts a device wider than a part alone", () => {
    expect(split(run(1, 12, 1), 10).map(spans)).toEqual([[1], [12], [1]]);
  });

  it("uses the fewest parts that hold the run", () => {
    // 21 modules where 10 fit: three parts, the most even of which is 10, 10 and 1 or the like.
    const parts = split(run(5, 5, 5, 5, 1), 10);
    expect(parts).toHaveLength(3);
    expect(Math.max(...parts.map((part) => part.reduce((sum, d) => sum + d.span, 0)))).toBe(10);
  });

  it("matches the best split found by trying every cut, on small runs", () => {
    const next = random(7);
    for (let trial = 0; trial < 400; trial++) {
      const list = Array.from({ length: 1 + Math.floor(next() * 8) }, () => 1 + Math.floor(next() * 6));
      const most = 1 + Math.floor(next() * 12);
      const parts = split(run(...list), most);
      expect(parts.flat().map((d) => d.span), `${list} at ${most}`).toEqual(list);
      expect(score(parts.map(spans), most), `${list} at ${most}`).toEqual(bestScore(list, most));
    }
  });

  it("makes no more parts than the run needs when an early cut leaves a part short", () => {
    // 6 modules where 4 fit: 2 then 3 + 1, not a third part for the last device.
    expect(split(run(2, 3, 1), 4).map(spans)).toEqual([[2], [3, 1]]);
  });
});

describe("pieces", () => {
  it("cuts each printed row at its free modules and captions where each piece goes", () => {
    const site = siteOf([[{ modules: 12, spans: [2, 1, null, 1, 1, null, null, 4] }, { modules: 6, print: false, spans: [1] }]]);
    const list = strips(pieces(site, L7168));
    expect(list.map((p) => p.caption)).toEqual([
      "Panel 1 · Row 1 · modules 1–3",
      "Panel 1 · Row 1 · modules 5–6",
      "Panel 1 · Row 1 · modules 9–12",
    ]);
    expect(list.map((p) => [p.width, p.height])).toEqual([
      [3 * 17.5, 57],
      [2 * 17.5, 57],
      [4 * 17.5, 57],
    ]);
  });

  it("says module for a piece one module wide, and splits a row wider than a label", () => {
    const site = siteOf([[{ modules: 24, height: 40, spans: [...Array<number>(13).fill(1), null, 1] }]]);
    const list = strips(pieces(site, L7168));
    // 195.6 mm of room holds 11 modules of 17.5 mm, so 13 are shared out as 7 and 6.
    expect(list.map((p) => p.caption)).toEqual([
      "Panel 1 · Row 1 · modules 1–7",
      "Panel 1 · Row 1 · modules 8–13",
      "Panel 1 · Row 1 · module 15",
    ]);
  });

  it("adds a warning sticker for exactly the cupboards that need one, sized to the label", () => {
    const site = siteOf([[{ modules: 4, spans: [1] }], [{ modules: 4, spans: [1] }], [{ modules: 4, spans: [1] }]], {
      warning: [0, 2],
    });
    const warnings = pieces(site, L7168).filter((p) => p.kind === "warning");
    expect(warnings.map((p) => p.warning.cupboard.name)).toEqual(["Panel 1", "Panel 3"]);
    expect(warnings[0]).toMatchObject({ width: WARNING_MM.width, height: WARNING_MM.height });
    expect(warnings[0]!.caption).toBe("Warning sticker · Panel 1, beside its main switch or on its door");
    const narrow = pieces(site, LETTER).find((p) => p.kind === "warning")!;
    expect([narrow.width, narrow.height]).toEqual([66 - 2 * INSET_MM, WARNING_MM.height]);
    const low = pieces(site, { ...LETTER, label_height_mm: 34 }).find((p) => p.kind === "warning")!;
    expect(low.height).toBeCloseTo(34 - 2 * INSET_MM - CAPTION_MM);
    expect(pieces(siteOf([[{ modules: 4, spans: [1] }]]), L7168).some((p) => p.kind === "warning")).toBe(false);
  });

  it("adds one warning sticker for a cupboard of several panels, captioned with the cupboard's name", () => {
    const rows = [[{ modules: 4, spans: [1] }], [{ modules: 4, spans: [1] }], [{ modules: 4, spans: [1] }]];
    for (const warning of [[0], [1], [0, 1]]) {
      const captions = pieces(siteOf(rows, { warning, together: [0, 1] }), L7168).flatMap((p) => (p.kind === "warning" ? [p.caption] : []));
      expect(captions, String(warning)).toEqual(["Warning sticker · Meter cupboard, beside its main switch or on its door"]);
    }
    const apart = pieces(siteOf(rows, { warning: [1, 2], together: [0, 1] }), L7168).filter((p) => p.kind === "warning");
    expect(apart.map((p) => p.warning.cupboard.name)).toEqual(["Meter cupboard", "Panel 3"]);
  });
});

describe("warningSize", () => {
  const site = siteOf([[{ modules: 4, spans: [1] }]], { warning: [0] });
  const warning = (text: string): Warning => ({
    cupboard: cupboards(site)[0]!,
    sticker: { id: 1, cupboard_id: 1, position: 0, title: "Second power source: Home battery", text, print: true },
  });
  const l7168 = room(L7168);

  it("is WARNING_MM while its words fit that", () => {
    expect(warningSize(warning(""), l7168)).toEqual(WARNING_MM);
    expect(warningSize(warning("Switch off the main switch."), l7168)).toEqual(WARNING_MM);
  });

  it("grows taller for a longer text, then as wide as the label, up to its room", () => {
    const some = warningSize(warning("Switch off the main switch, then the inverter's isolator. ".repeat(16)), l7168);
    expect(some.width).toBe(WARNING_MM.width);
    expect(some.height).toBeGreaterThan(WARNING_MM.height);
    expect(some.height).toBeLessThan(l7168.height - CAPTION_MM);
    // A text far longer than a sticker holds legibly needs the label's whole width.
    const many = warningSize(warning("Lock off each isolator and prove the tester before and after. ".repeat(63)), l7168);
    expect(many.width).toBe(l7168.width);
    expect(many.height).toBeGreaterThan(some.height);
    expect(many.height).toBeLessThanOrEqual(l7168.height - CAPTION_MM);
    // Lines of their own take a line each, however short.
    const lines = warningSize(warning(Array.from({ length: 14 }, (_, index) => `${index + 1}.`).join("\n")), l7168);
    expect(lines.height).toBeGreaterThan(WARNING_MM.height);
  });

  it("takes no more than a small label's room", () => {
    expect(warningSize(warning("x ".repeat(2000)), room(LETTER))).toEqual({ width: 62, height: 62 - CAPTION_MM });
    expect(warningSize(warning(""), { width: 70, height: 30 })).toEqual({ width: 70, height: 30 - CAPTION_MM });
  });
});

/** Two placed pieces' boxes, captions included, overlap. */
function overlap(a: Placed, b: Placed): boolean {
  return (
    a.x < b.x + b.piece.width &&
    b.x < a.x + a.piece.width &&
    a.y < b.y + b.piece.height + CAPTION_MM &&
    b.y < a.y + a.piece.height + CAPTION_MM
  );
}

/** A pseudo-random sequence from a seed, so a failing case can be replayed. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    return state / 2 ** 31;
  };
}

/** A made-up site of random rows: devices of 1–4 modules, free modules, heights and printing. */
function randomSite(seed: number): SiteDetail {
  const next = random(seed);
  const panels: RowSpec[][] = [];
  for (let p = 0; p < 1 + Math.floor(next() * 3); p++) {
    const rows: RowSpec[] = [];
    for (let r = 0; r < 1 + Math.floor(next() * 4); r++) {
      const modules = 4 + Math.floor(next() * 30);
      const list: (number | null)[] = [];
      for (let used = 0; used < modules; ) {
        const span = next() < 0.15 ? null : 1 + Math.floor(next() * Math.min(4, modules - used));
        list.push(span);
        used += span ?? 1;
      }
      rows.push({ modules, height: [30, 40, 57][Math.floor(next() * 3)]!, print: next() > 0.15, spans: list });
    }
    panels.push(rows);
  }
  return siteOf(panels, { warning: next() > 0.5 ? [0] : [] });
}

describe("pack and layout", () => {
  for (const template of [L7168, LETTER]) {
    it(`places every piece once, inside a label, overlapping none, on ${template.name}`, () => {
      for (let seed = 1; seed <= 40; seed++) {
        const site = randomSite(seed);
        const all = pieces(site, template);
        const { pages, tooLarge } = layout(site, template);
        const stickers = pages.flatMap((page) => page.stickers);
        const placed = stickers.flatMap((sticker) => sticker.items.map((item) => item.piece));
        expect([...placed, ...tooLarge].sort((a, b) => a.caption.localeCompare(b.caption))).toEqual(
          [...all].sort((a, b) => a.caption.localeCompare(b.caption)),
        );
        const space = room(template);
        for (const sticker of stickers) {
          for (const [i, item] of sticker.items.entries()) {
            expect(item.x).toBeGreaterThanOrEqual(0);
            expect(item.y).toBeGreaterThanOrEqual(0);
            expect(item.x + item.piece.width).toBeLessThanOrEqual(space.width + 0.01);
            expect(item.y + item.piece.height + CAPTION_MM).toBeLessThanOrEqual(space.height + 0.01);
            for (const other of sticker.items.slice(i + 1)) expect(overlap(item, other), `seed ${seed}`).toBe(false);
          }
        }
        expect(stickers.map((sticker) => sticker.number)).toEqual(stickers.map((_, i) => i + 1));
        for (const page of pages) expect(page.stickers.length).toBeLessThanOrEqual(template.columns * template.rows);
      }
    });
  }

  it("splits every printed row at device boundaries, keeping each device whole and in order", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const site = randomSite(seed);
      const list = strips(pieces(site, L7168));
      for (const row of site.panels.flatMap((panel) => panel.rows)) {
        const onRow = site.devices.filter((d) => d.row_id === row.id);
        const cut = list.filter((p) => p.row.id === row.id);
        expect(cut.flatMap((p) => p.devices)).toEqual(row.print ? onRow : []);
        for (const piece of cut) {
          piece.devices.forEach((d, i) => i > 0 && expect(d.position).toBe(piece.devices[i - 1]!.position + piece.devices[i - 1]!.span));
          const first = piece.devices[0]!.position;
          const last = piece.devices.at(-1)!;
          expect(piece.width).toBeCloseTo((last.position + last.span - first) * 17.5);
        }
      }
    }
  });

  it("fills a shelf before starting another, and a label before taking the next", () => {
    const site = siteOf([[{ modules: 12, spans: [4, null, 4, null, 2] }]]);
    const [label] = pack(pieces(site, L7168), L7168);
    expect(label!.map(({ x, y }) => [x, y])).toEqual([
      [0, 0],
      [70 + GAP_MM, 0],
      [140 + 2 * GAP_MM, 0],
    ]);
    // Three rows of 57 mm labels (60.4 mm with their captions) take two shelves of one label
    // and spill onto a second.
    const tall = siteOf([[11, 11, 11].map((n) => ({ modules: n, spans: Array<number>(n).fill(1) }))]);
    const bins = pack(pieces(tall, L7168), L7168);
    expect(bins.map((bin) => bin.map(({ y }) => y))).toEqual([[0, 57 + CAPTION_MM + 1.5], [0]]);
  });

  it("packs the tallest pieces first, so a lower one goes beside a taller one", () => {
    const site = siteOf([[{ modules: 4, height: 30, spans: [4] }, { modules: 2, height: 57, spans: [2] }]]);
    const [label] = pack(pieces(site, L7168), L7168);
    expect(label!.map(({ piece, x, y }) => [piece.height, x, y])).toEqual([
      [57, 0, 0],
      [30, 35 + GAP_MM, 0],
    ]);
  });

  it("puts the sheets' labels on as many pages as they need, and leaves out what cannot fit", () => {
    const site = siteOf(
      [[1, 2, 3, 4, 5].map(() => ({ modules: 11, spans: Array<number>(11).fill(1) })), [{ modules: 20, height: 150, spans: [1] }]],
      { warning: [1] },
    );
    const { pages, tooLarge } = layout(site, L7168);
    expect(pages.map((page) => page.stickers.map((s) => [s.number, s.x, s.y]))).toEqual([
      [
        [1, 5.2, 5],
        [2, 5.2, 148.5],
      ],
      [[3, 5.2, 5]],
    ]);
    // A 150 mm label is taller than the sticker; the warning still fits.
    expect(tooLarge.map((p) => p.caption)).toEqual(["Panel 2 · Row 1 · module 1"]);
  });

  it("leaves out a device wider than a label and labels taller than one", () => {
    const narrow = siteOf([[{ modules: 6, height: 30, spans: [4, 1] }]]);
    const { tooLarge, pages } = layout(narrow, LETTER);
    // 62 mm of room holds three 17.5 mm modules: the 4-module device cannot fit.
    expect(tooLarge.map((p) => p.caption)).toEqual(["Panel 1 · Row 1 · modules 1–4"]);
    expect(pages.flatMap((page) => page.stickers.flatMap((s) => s.items.map((i) => i.piece.caption)))).toEqual([
      "Panel 1 · Row 1 · module 5",
    ]);
    expect(layout(siteOf([[{ modules: 2, height: 60, spans: [1] }]]), LETTER).tooLarge).toHaveLength(1);
  });

  it("leaves out a warning sticker on a label too short for any", () => {
    const site = siteOf([[{ modules: 4, spans: [1] }]], { warning: [0] });
    // 7 mm of label leaves 3 mm of room, less than the caption alone.
    const { pages, tooLarge } = layout(site, { ...LETTER, label_height_mm: 7 });
    expect(tooLarge.map((p) => p.kind)).toEqual(["strip", "warning"]);
    expect(pages).toEqual([]);
  });

  it("prints a warning sticker no smaller than WARNING_MIN_MM, and lists it as too large below that", () => {
    const site = siteOf([[{ modules: 1, height: 2, spans: [1] }]], { warning: [0] });
    const placed = (template: typeof LETTER) =>
      layout(site, template).pages.flatMap((page) => page.stickers.flatMap((s) => s.items.map((i) => i.piece)));
    const smallest = {
      ...LETTER,
      label_width_mm: WARNING_MIN_MM.width + 2 * INSET_MM,
      label_height_mm: WARNING_MIN_MM.height + CAPTION_MM + 2 * INSET_MM,
    };
    expect(placed(smallest).find((p) => p.kind === "warning")).toMatchObject(WARNING_MIN_MM);
    for (const tooSmall of [
      { ...smallest, label_width_mm: smallest.label_width_mm - 0.5 },
      { ...smallest, label_height_mm: smallest.label_height_mm - 0.5 },
      // A sheet of 25.4 × 10 mm address labels, seven across.
      { ...LETTER, label_width_mm: 25.4, label_height_mm: 10, columns: 7, rows: 27, margin_top_mm: 4, gap_y_mm: 0 },
    ]) {
      const { tooLarge } = layout(site, tooSmall);
      expect(tooLarge.map((p) => p.caption)).toEqual(["Warning sticker · Panel 1, beside its main switch or on its door"]);
      expect(placed(tooSmall).some((p) => p.kind === "warning")).toBe(false);
    }
  });

  it("starts at a later label of the first sheet, numbering the labels as the sheet does", () => {
    // Two rows of nine modules: six pieces of three, a label each.
    const site = siteOf([[1, 2].map(() => ({ modules: 9, spans: Array<number>(9).fill(1) }))]);
    const numbers = (start: number) => layout(site, LETTER, start).pages.map((page) => page.stickers.map((s) => s.number));
    expect(numbers(1)).toEqual([[1, 2, 3, 4, 5, 6]]);
    expect(numbers(5)).toEqual([[5, 6, 7, 8, 9, 10]]);
    // Past the sheet's last label, the rest goes on the next sheet from its first.
    expect(numbers(10)).toEqual([[10, 11, 12], [13, 14, 15]]);
    const [, onSecond] = layout(site, LETTER, 10).pages;
    expect(onSecond!.stickers[0]).toMatchObject(slots(LETTER)[0]!);
    // A start before the first label, or past the last, is the first or the last.
    expect(numbers(0)).toEqual(numbers(1));
    expect(numbers(40)).toEqual([[12], [13, 14, 15, 16, 17]]);
  });

  it("prints nothing for a site with nothing to print", () => {
    expect(layout(siteOf([[{ modules: 4, spans: [null] }]]), L7168)).toEqual({ pages: [], tooLarge: [] });
  });
});

/** A page of LETTER's twelve labels, each holding a piece as tall as the label's room. */
const FULL_PAGE = {
  stickers: slots(LETTER).map((spot, index) => ({
    number: index + 1,
    ...spot,
    items: [{ x: 0, y: 0, piece: { kind: "warning", caption: "", width: 62, height: 62 - CAPTION_MM } as Piece }],
  })),
};

describe("calibrationSpot", () => {
  const none = { x: 0, y: 0 };
  const { edge, width, height } = CALIBRATION_MM;
  /** A sheet of 3 × 7 labels with a deep top margin. */
  const DEEP = { ...LETTER, page_width_mm: 210, page_height_mm: 297, label_width_mm: 63.5, label_height_mm: 38.1, columns: 3, rows: 7, margin_left_mm: 7.2, margin_top_mm: 20, gap_x_mm: 2.5, gap_y_mm: 0 };

  /** Every piece and label number printed on a page, as boxes on the page. */
  const printed = (template: typeof L7168, page: ReturnType<typeof layout>["pages"][number], nudge = none) =>
    page.stickers.flatMap((sticker) => [
      ...sticker.items.map((item) => ({
        x: sticker.x + INSET_MM + item.x + nudge.x,
        y: sticker.y + INSET_MM + item.y + nudge.y,
        width: item.piece.width,
        height: item.piece.height + CAPTION_MM,
      })),
      {
        x: sticker.x + template.label_width_mm - NUMBER_MM.width + nudge.x,
        y: sticker.y + template.label_height_mm - NUMBER_MM.height + nudge.y,
        ...NUMBER_MM,
      },
    ]);
  /** The room the bar keeps from anything printed near it: sheets.ts's `CLEARANCE_MM`. */
  const CLEARANCE = 1;
  /** Whether the bar at `spot` keeps `CLEARANCE` from each of `boxes` on whichever side it is. */
  const clear = (spot: { x: number; y: number }, boxes: { x: number; y: number; width: number; height: number }[]) =>
    boxes.every(
      (b) =>
        spot.x + width + CLEARANCE <= b.x + 1e-9 ||
        b.x + b.width + CLEARANCE <= spot.x + 1e-9 ||
        spot.y + height + CLEARANCE <= b.y + 1e-9 ||
        b.y + b.height + CLEARANCE <= spot.y + 1e-9,
    );
  const inside = (spot: { x: number; y: number }, template: typeof L7168) =>
    spot.x >= edge && spot.y >= edge && spot.x + width <= template.page_width_mm - edge && spot.y + height <= template.page_height_mm - edge;

  it("goes in a margin clear of every label when there is one, where the nudge prints them", () => {
    const page = layout(siteOf([[{ modules: 3, height: 20, spans: [1, 1, 1] }]]), DEEP).pages[0]!;
    expect(calibrationSpot(DEEP, page, none)).toEqual({ x: edge, y: edge });
    expect(calibrationSpot(DEEP, page, { x: 0, y: 5 })).toEqual({ x: edge, y: edge });
    // Nudged 8 mm up, the labels print from 12 mm: the margin is too shallow for the bar.
    const nudged = calibrationSpot(DEEP, page, { x: 0, y: -8 });
    expect(nudged!.y).toBeGreaterThan(edge);
    expect(clear(nudged!, printed(DEEP, page, { x: 0, y: -8 }))).toBe(true);
  });

  it("keeps its clearance from a label on each side", () => {
    /** A 300 × 100 mm sheet of one label of `size` at `at`. */
    const one = (at: { x: number; y: number }, size: { width: number; height: number }) => ({
      ...LETTER,
      page_width_mm: 300,
      page_height_mm: 100,
      label_width_mm: size.width,
      label_height_mm: size.height,
      columns: 1,
      rows: 1,
      margin_left_mm: at.x,
      margin_top_mm: at.y,
      gap_x_mm: 0,
      gap_y_mm: 0,
    });
    // Right of a label from 10 to 160 mm across, 1 mm clear of it.
    expect(calibrationSpot(one({ x: 10, y: 10 }, { width: 150, height: 80 }), { stickers: [] }, none)).toEqual({ x: 161, y: edge });
    // Left of a label from 110.5 mm there is 0.5 mm too little room, so it goes below it.
    expect(calibrationSpot(one({ x: 110.5, y: 10 }, { width: 150, height: 50 }), { stickers: [] }, none)).toEqual({ x: edge, y: 61 });
    // Above a label from 15 mm down there is 0.5 mm too little room, so it goes below it.
    expect(calibrationSpot(one({ x: 10, y: 15 }, { width: 280, height: 50 }), { stickers: [] }, none)).toEqual({ x: edge, y: 66 });
  });

  it("goes below the last label used when no margin or gap has room", () => {
    const page = layout(siteOf([[{ modules: 3, spans: [1, 1, 1] }]]), L7168).pages[0]!;
    expect(page.stickers).toHaveLength(1);
    expect(calibrationSpot(L7168, page, none)).toEqual({ x: edge, y: 5 + 143.5 + 1 });
  });

  it("goes clear of every piece and label number, inside the edge, wherever it goes", () => {
    let found = 0;
    for (let seed = 1; seed <= 60; seed++) {
      for (const template of [L7168, LETTER]) {
        for (const page of layout(randomSite(seed), template).pages) {
          const spot = calibrationSpot(template, page, { x: 1.5, y: -0.5 });
          if (!spot) continue;
          found++;
          expect(inside(spot, template), `seed ${seed} on ${template.name}`).toBe(true);
          expect(clear(spot, printed(template, page, { x: 1.5, y: -0.5 })), `seed ${seed} on ${template.name}`).toBe(true);
        }
      }
    }
    expect(found).toBeGreaterThan(60);
  });

  it("finds no room on a page too small for it or full", () => {
    const small = { ...LETTER, page_width_mm: 100, page_height_mm: 100, label_width_mm: 80, label_height_mm: 80, columns: 1, rows: 1 };
    expect(calibrationSpot(small, { stickers: [] }, none)).toBeNull();
    expect(calibrationSpot(LETTER, FULL_PAGE, none)).toBeNull();
  });
});

describe("offPaper", () => {
  const site = siteOf([[{ modules: 12, spans: Array<number>(12).fill(1) }]], { warning: [0] });
  const { pages } = layout(site, L7168);
  const captions = (nudge: { x: number; y: number }) => offPaper(pages, L7168, nudge).map((piece) => piece.caption);

  it("lists nothing printing clear of the paper's edge", () => {
    // L7168's margins and the label inset keep its pieces 7 mm or more from the edge.
    expect(captions({ x: 0, y: 0 })).toEqual([]);
    expect(captions({ x: -3, y: -3 })).toEqual([]);
  });

  it("lists the pieces the nudge takes into the printer's margin or off the paper, caption included", () => {
    // Every piece starts at its label's inset, 7.2 mm from the left edge.
    expect(captions({ x: -3.5, y: 0 })).toEqual([
      "Panel 1 · Row 1 · modules 1–6",
      "Panel 1 · Row 1 · modules 7–12",
      "Warning sticker · Panel 1, beside its main switch or on its door",
    ]);
    const pieceRight = pages.flatMap((page) => page.stickers.flatMap((s) => s.items.map((i) => s.x + INSET_MM + i.x + i.piece.width)));
    const furthest = Math.max(...pieceRight);
    expect(captions({ x: L7168.page_width_mm - 4 - furthest + 0.1, y: 0 }).length).toBeGreaterThan(0);
    expect(captions({ x: L7168.page_width_mm - 4 - furthest - 0.1, y: 0 })).toEqual([]);
    // Only the piece at the top of the first label reaches the top edge.
    expect(captions({ x: 0, y: -3.5 })).toEqual(["Panel 1 · Row 1 · modules 1–6"]);
    const pieceBottom = pages.flatMap((page) =>
      page.stickers.flatMap((s) => s.items.map((i) => s.y + INSET_MM + i.y + i.piece.height + CAPTION_MM)),
    );
    const lowest = Math.max(...pieceBottom);
    expect(captions({ x: 0, y: L7168.page_height_mm - 4 - lowest + 0.1 }).length).toBeGreaterThan(0);
    expect(captions({ x: 0, y: L7168.page_height_mm - 4 - lowest - 0.1 })).toEqual([]);
  });
});

describe("calibration", () => {
  const none = { x: 0, y: 0 };

  it("puts the bar on every page with room, with no page of its own", () => {
    const { pages } = layout(siteOf([[{ modules: 3, spans: [1, 1, 1] }]]), L7168);
    expect(calibration(L7168, pages, none)).toEqual({ spots: [{ x: 10, y: 149.5 }], extra: null });
  });

  it("gives the bar a sheet of its own when no page has room, centred on a narrow one", () => {
    expect(calibration(LETTER, [FULL_PAGE], none)).toEqual({ spots: [null], extra: { x: 10, y: 10 } });
    const narrow = { ...LETTER, page_width_mm: 110, label_width_mm: 30 };
    expect(calibration(narrow, [], none).extra).toEqual({ x: 5, y: 10 });
  });
});
