import { describe as group, expect, it } from "vitest";
import { DIAGRAM, DIAGRAM_SITE } from "../diagram-testing";
import tree from "../fixtures/binary-tree-diagram.json";
import sample from "../fixtures/sample-site.json";
import { device } from "../testing";
import type { Diagram, DiagramRect } from "./api";
import {
  CHAR_WIDTH,
  CUT_GUTTER,
  FONT,
  INSIDE,
  MAX_SCALE,
  MIN_SCALE,
  PRINT_FOOTER,
  PRINT_MARGIN,
  boxLines,
  crop,
  crossedLines,
  crossedText,
  cuts,
  describe,
  deviceText,
  fit,
  nodeText,
  printFooter,
  printPlan,
  SHRINK_SCALE,
  supplyTree,
  refKey,
  textWidth,
  unconnectedText,
} from "./diagram";

group("the sample site", () => {
  it("is what the API answers for it: its diagram, and the values derived for its devices, nodes, panels and cupboards", () => {
    expect(DIAGRAM).toEqual(sample.diagram);
    const derived = sample.derived as Record<string, Record<string, unknown>>;
    const elements = [
      ...DIAGRAM_SITE.devices.map((each) => [`device:${each.id}`, each] as const),
      ...DIAGRAM_SITE.nodes.map((each) => [`node:${each.id}`, each] as const),
    ];
    expect(elements.map(([key]) => key).sort()).toEqual(Object.keys(derived).sort());
    for (const [key, element] of elements) {
      const values = derived[key]!;
      const fields = element as unknown as Record<string, unknown>;
      expect(Object.fromEntries(Object.keys(values).map((field) => [field, fields[field]])), key).toEqual(values);
    }
    const panels = sample.panels as Record<string, Record<string, unknown>>;
    expect(DIAGRAM_SITE.panels.map((panel) => String(panel.id)).sort()).toEqual(Object.keys(panels).sort());
    for (const panel of DIAGRAM_SITE.panels) {
      const values = panels[String(panel.id)]!;
      const fields = panel as unknown as Record<string, unknown>;
      expect(Object.fromEntries(Object.keys(values).map((field) => [field, fields[field]])), `panel ${panel.id}`).toEqual(values);
    }
    const cupboards = sample.cupboards as Record<string, unknown>[];
    expect(
      DIAGRAM_SITE.cupboards.map((each, index) => {
        const fields = each as unknown as Record<string, unknown>;
        return Object.fromEntries(Object.keys(cupboards[index] ?? {}).map((field) => [field, fields[field]]));
      }),
    ).toEqual(cupboards);
  });
});

group("fitting text", () => {
  it("measures the monospaced face by what is drawn: wide characters two cells, emoji two and a half", () => {
    const cell = 10 * CHAR_WIDTH;
    expect(textWidth("Oven", 10)).toBe(4 * cell);
    expect(textWidth("炉", 10)).toBe(2 * cell);
    expect(textWidth("ｷ", 10)).toBe(cell);
    // A letter with a combining accent is one character drawn, however it is encoded.
    expect(textWidth("e\u0301", 10)).toBe(cell);
    expect(textWidth("é", 10)).toBe(cell);
    // An emoji is wider than two cells of the face; a sequence joined into one is one emoji.
    expect(textWidth("😀", 10)).toBe(2.5 * cell);
    expect(textWidth("👨\u200d👩\u200d👧", 10)).toBe(2.5 * cell);
    expect(textWidth("☀\ufe0f", 10)).toBe(2.5 * cell);
    expect(textWidth("☀", 10)).toBe(cell);
    expect(textWidth("🇸🇮", 10)).toBe(2.5 * cell);
    expect(textWidth("🇸🇮🇸", 10)).toBe(5 * cell);
    expect(textWidth("👍🏽", 10)).toBe(2.5 * cell);
    // A mark with nothing before it is still a character.
    expect(textWidth("\u0301a", 10)).toBe(2 * cell);
    expect(textWidth("", 10)).toBe(0);
  });

  it("cuts between the characters drawn, never inside one", () => {
    const emoji = "😀".repeat(14);
    const fitted = fit(emoji, 140, 11);
    expect(fitted).toBe(`${"😀".repeat(8)}…`);
    expect(textWidth(fitted, 11)).toBeLessThanOrEqual(140);
    expect(fit("e\u0301".repeat(30), 60, 10)).toBe(`${"e\u0301".repeat(9)}…`);
    expect(fit("👨\u200d👩\u200d👧".repeat(3), 40, 10)).toBe(`${"👨\u200d👩\u200d👧".repeat(2)}…`);
  });

  it("keeps text that fits and cuts what does not, ending in an ellipsis", () => {
    expect(fit("Kitchen", 7 * 6, 10)).toBe("Kitchen");
    expect(fit("Kitchen sockets", 8 * 6, 10)).toBe("Kitchen…");
    expect(textWidth(fit("Kitchen sockets", 8 * 6, 10), 10)).toBeLessThanOrEqual(8 * 6);
    expect(fit("Kitchen sockets", 3, 10)).toBe("");
    // A cut never leaves a space before the ellipsis.
    expect(fit("Two words", 5 * 6, 10)).toBe("Two…");
  });
});

group("what a box says", () => {
  it("gives a circuit its label, phase, name and rating", () => {
    const breaker = device({ id: 1, row_id: 1, position: 0, kind: "breaker", name: "Oven", display_label: "4", rating: "B16", site_phase: "L2" });
    expect(deviceText(breaker, "")).toEqual({ heading: "", title: "4", phase: "L2", name: "Oven", detail: "B16" });
  });

  it("gives a circuit's phase in the grid connection's terms, after its panel's name for it when that differs", () => {
    const behind = device({ id: 1, row_id: 1, position: 0, kind: "breaker", display_label: "4", printed_phase: "Brown", site_phase: "Black" });
    expect(deviceText(behind, "").phase).toBe("Brown (site Black)");
    const same = device({ id: 2, row_id: 1, position: 0, kind: "breaker", display_label: "5", printed_phase: "L2", site_phase: "L2" });
    expect(deviceText(same, "").phase).toBe("L2");
    const three = device({ id: 3, row_id: 1, position: 0, kind: "rcd", display_label: "RCD", printed_phase: "3-phase", site_phase: "3-phase" });
    expect(deviceText(three, "").phase).toBe("3-phase");
    expect(deviceText(device({ id: 4, row_id: 1, position: 0, kind: "breaker" }), "").phase).toBe("");
  });

  it("gives a long phase the room a short label leaves it", () => {
    const width = 184;
    const lines = boxLines({ heading: "", title: "4", phase: "Brown (site Black)", name: "", detail: "" }, width);
    const title = lines.find((line) => line.part === "title")!;
    const phase = lines.find((line) => line.part === "phase")!;
    expect([title.text, phase.text]).toEqual(["4", "Brown (site Black)"]);
    expect(title.x + textWidth(title.text, FONT.title)).toBeLessThan(phase.x - textWidth(phase.text, FONT.phase));
  });

  it("gives an RCD and an RCBO their rating, sensitivity and type, and names the incoming device's panel", () => {
    const rcd = device({ id: 1, row_id: 1, position: 0, kind: "rcd", display_label: "RCD 1", rating: "40 A", sensitivity_ma: 30, rcd_type: "A", poles: 4 });
    expect(deviceText(rcd, "Hall")).toEqual({ heading: "Hall", title: "RCD 1", phase: "", name: "", detail: "40 A · 30 mA · type A" });
    const rcbo = device({ id: 2, row_id: 1, position: 0, kind: "rcbo", name: "Charger", display_label: "8", rating: "B32", sensitivity_ma: 30, poles: 2 });
    expect(deviceText(rcbo, "").detail).toBe("B32 · 30 mA · 2P");
  });

  it("gives a surge protector its type and configuration, and its kind under its name", () => {
    const spd = device({ id: 1, row_id: 1, position: 0, kind: "spd", name: "Surge", display_label: "Surge", spd_type: "1+2", spd_config: "3+1", spd_signalling: true });
    expect(deviceText(spd, "")).toMatchObject({ title: "Surge", name: "Surge protector", detail: "Type 1+2 · 3+1 · signal" });
    const bare = device({ id: 2, row_id: 1, position: 0, kind: "spd", display_label: "" });
    expect(deviceText(bare, "")).toMatchObject({ title: "Surge protector", name: "", detail: "" });
  });

  it("calls a node by its name and kind, and marks a source", () => {
    expect(nodeText(DIAGRAM_SITE.nodes[1]!, false)).toEqual({ heading: "", title: "Backup box", phase: "", name: "Backup unit", detail: "" });
    // A name that is its kind is said once.
    expect(nodeText({ ...DIAGRAM_SITE.nodes[0]!, name: "grid connection " }, false)).toMatchObject({ title: "grid connection", name: "" });
    expect(nodeText(DIAGRAM_SITE.nodes[2]!, true)).toEqual({ heading: "", title: "Battery", phase: "", name: "", detail: "Power source" });
  });

  it("places the lines right of the symbol, lower under a heading, with the phase at the right", () => {
    const width = 184;
    const lines = boxLines({ heading: "Hall", title: "RCD 1", phase: "3-phase", name: "", detail: "40 A" }, width);
    expect(lines.map((line) => [line.part, line.text, line.y, line.anchor])).toEqual([
      ["heading", "Hall", 13, "start"],
      ["title", "RCD 1", 29, "start"],
      ["phase", "3-phase", 29, "end"],
      ["detail", "40 A", 61, "start"],
    ]);
    expect(lines.find((line) => line.part === "phase")!.x).toBe(width - INSIDE.right);
    expect(lines.filter((line) => line.anchor === "start").every((line) => line.x === INSIDE.textX)).toBe(true);
    const plain = boxLines({ heading: "", title: "1", phase: "", name: "Oven", detail: "" }, width);
    expect(plain.map((line) => [line.part, line.y])).toEqual([["title", 21], ["name", 39]]);
  });

  it("keeps the title clear of the phase beside it", () => {
    const width = 184;
    const lines = boxLines({ heading: "", title: "A very long label for this", phase: "L3", name: "", detail: "" }, width);
    const title = lines.find((line) => line.part === "title")!;
    const phase = lines.find((line) => line.part === "phase")!;
    expect(title.text.endsWith("…")).toBe(true);
    expect(title.x + textWidth(title.text, FONT.title)).toBeLessThan(phase.x - textWidth(phase.text, FONT.phase));
  });
});

group("describing the drawn elements", () => {
  it("words every box the API placed, naming the panel only over an incoming device", () => {
    const drawn = describe(DIAGRAM_SITE, DIAGRAM);
    expect(drawn.map((item) => item.key)).toEqual(["device:20", "device:21", "device:22", "node:30", "node:31", "node:32"]);
    const rcd = drawn[0]!;
    expect(rcd.text.heading).toBe("Hall");
    expect(drawn[1]!.text.heading).toBe("");
    expect(rcd.colour).toBe("#e8a33d");
    // Fed from the backup unit, away from the battery's path, the RCD carries no mark.
    expect(rcd.live).toBe(false);
    expect(drawn.find((item) => item.key === "node:31")!.live).toBe(true);
    expect(rcd.backup).toBe("kept supplied by Backup box");
    expect(drawn.find((item) => item.key === "node:30")!.backup).toBe("");
    expect(rcd.tooltip).toBe(
      "Hall\nRCD 1\n3-phase\n40 A · 30 mA · type A\nKept supplied by Backup box",
    );
    expect(drawn.find((item) => item.key === "node:32")!.source).toBe(true);
    expect(drawn.find((item) => item.key === "node:31")!.source).toBe(false);
  });

  it("names the panel over a label another panel uses too", () => {
    // The Shed gets a row with a device labelled 1, as the Hall's Kitchen is.
    const shed = { ...DIAGRAM_SITE.panels[1]!, rows: [{ id: 20, panel_id: 2, position: 0, modules: 6, label_height_mm: 30, print: true }] };
    const site = { ...DIAGRAM_SITE, panels: [DIAGRAM_SITE.panels[0]!, shed], devices: [...DIAGRAM_SITE.devices, device({ id: 60, row_id: 20, position: 0, kind: "breaker", display_label: "1" })] };
    const drawn = describe(site, DIAGRAM);
    expect(drawn.find((item) => item.key === "device:21")!.text.heading).toBe("Hall");
    expect(drawn.find((item) => item.key === "device:22")!.text.heading).toBe("");
  });

  it("names the backup unit whose shading holds a backed-up box, the innermost where they nest", () => {
    const rcd = DIAGRAM.boxes[0]!.rect;
    const inner = { backup_unit_id: 33, rect: { x: rcd.x - 5, y: rcd.y - 5, width: rcd.width + 10, height: rcd.height + 10 } };
    const nodes = [...DIAGRAM_SITE.nodes.filter((node) => node.id !== 33), { ...DIAGRAM_SITE.nodes[1]!, id: 33, name: "" }];
    const nested = describe({ ...DIAGRAM_SITE, nodes }, { ...DIAGRAM, regions: [...DIAGRAM.regions, inner] });
    expect(nested[0]!.backup).toBe("kept supplied by the backup unit");
    expect(nested[1]!.backup).toBe("kept supplied by Backup box");
  });

  it("lists an element's devices in rail order in the text version, then its nodes", () => {
    const drawn = describe(DIAGRAM_SITE, DIAGRAM);
    // Draw the Hob left of the Kitchen and the battery left of the RCD: the order stays.
    const moved = drawn.map((item) =>
      item.key === "device:22" || item.key === "node:32" ? { ...item, box: { ...item.box, rect: { ...item.box.rect, x: 0 } } } : item,
    );
    const [grid] = supplyTree(moved, DIAGRAM);
    const [unit] = grid!.children;
    expect(unit!.children.map((branch) => branch.item.key)).toEqual(["device:20", "node:32"]);
    expect(unit!.children[0]!.children.map((branch) => branch.item.key)).toEqual(["device:21", "device:22"]);
  });

  it("leaves out a box for an element the site no longer has", () => {
    const stale: Diagram = { ...DIAGRAM, boxes: [...DIAGRAM.boxes, { ref: { type: "device", id: 99 }, rect: DIAGRAM.boxes[0]!.rect, placement: "tree" }] };
    expect(describe(DIAGRAM_SITE, stale)).toHaveLength(DIAGRAM.boxes.length);
  });

  it("says a crossed feed's phases as the supply's phase, then the phase it arrives on", () => {
    expect(crossedText(DIAGRAM.edges[0]!)).toBe("L3→L1 L1→L3");
    expect(refKey({ type: "node", id: 4 })).toBe("node:4");
  });

  it("puts each pair of a crossed feed's label on a line of its own, whole, right-aligned in the room the layout sized for it", () => {
    const label = DIAGRAM.edges[0]!.label!;
    const lines = crossedLines(DIAGRAM.edges[0]!, label);
    expect(lines.map((line) => line.text)).toEqual(["L3→L1", "L1→L3"]);
    const pitch = label.height / 2;
    expect(lines).toEqual([
      { text: "L3→L1", x: label.x + label.width, y: label.y + pitch - FONT.label * 0.25, size: FONT.label },
      { text: "L1→L3", x: label.x + label.width, y: label.y + 2 * pitch - FONT.label * 0.25, size: FONT.label },
    ]);
    // Long phase names are never cut: the layout makes the room as wide as the longest pair.
    const long = {
      ...DIAGRAM.edges[0]!,
      crossed: [
        { own: "Phase 1 brown", supply: "Brown/Black/Grey" },
        { own: "Brown/Black/Grey", supply: "Phase 1 brown" },
        { own: "Grey", supply: "Grey 2" },
      ],
    };
    const room = { x: 0, y: 100, width: 30 * FONT.label * CHAR_WIDTH, height: 36 };
    const texts = crossedLines(long, room);
    expect(texts.map((line) => line.text)).toEqual(["Brown/Black/Grey→Phase 1 brown", "Phase 1 brown→Brown/Black/Grey", "Grey 2→Grey"]);
    for (const line of texts) {
      expect(textWidth(line.text, line.size)).toBeLessThanOrEqual(room.width);
      expect(line.y - line.size * 0.8).toBeGreaterThanOrEqual(room.y);
      expect(line.y + line.size * 0.25).toBeLessThanOrEqual(room.y + room.height);
    }
  });

  it("names what is not connected, with its kind and panel", () => {
    expect(unconnectedText(DIAGRAM_SITE, { type: "device", id: 23 })).toBe("3 · Spare · Breaker · Hall");
    // A kind already named is not named twice.
    const rcbo = device({ id: 24, row_id: 11, position: 1, kind: "rcbo", display_label: "8" });
    expect(unconnectedText({ ...DIAGRAM_SITE, devices: [rcbo] }, { type: "device", id: 24 })).toBe("8 · RCBO · Hall");
    expect(unconnectedText(DIAGRAM_SITE, { type: "node", id: 33 })).toBe("Generator");
    expect(unconnectedText(DIAGRAM_SITE, { type: "node", id: 31 })).toBe("Backup box · Backup unit");
    expect(unconnectedText(DIAGRAM_SITE, { type: "device", id: 99 })).toBe("");
    expect(unconnectedText(DIAGRAM_SITE, { type: "node", id: 99 })).toBe("");
  });
});

group("cropping", () => {
  it("keeps the boxes, lines, labels and regions that reach into a part of the drawing, and drops the rest", () => {
    const box = (id: number, x: number, y: number) => ({ ref: { type: "device" as const, id }, rect: { x, y, width: 100, height: 50 }, placement: "tree" as const });
    const line = (id: number, points: [number, number][], label: DiagramRect | null = null): Diagram["edges"][number] => ({
      parent: { type: "device", id: 1 },
      child: { type: "device", id },
      kind: "wire",
      points: points.map(([x, y]) => ({ x, y })),
      crossed: [],
      label,
    });
    const whole: Diagram = {
      ...DIAGRAM,
      width: 2000,
      height: 2000,
      boxes: [box(1, 0, 0), box(2, 450, 450), box(3, 1500, 1500), box(4, 1002, 600)],
      edges: [
        line(2, [[50, 50], [50, 470], [450, 470]]),
        // Round the part's corner, with no point inside it.
        line(3, [[300, 1200], [300, 300], [1200, 300]]),
        line(4, [[1500, 1500], [1500, 1700]]),
        // Its label alone reaches in.
        line(5, [[1100, 1100], [1100, 1200]], { x: 990, y: 990, width: 30, height: 24 }),
      ],
      regions: [
        { backup_unit_id: 1, rect: { x: 400, y: 400, width: 300, height: 300 } },
        { backup_unit_id: 1, rect: { x: 1400, y: 1400, width: 300, height: 300 } },
      ],
    };
    const part = crop(whole, { x: 200, y: 200, width: 800, height: 800 });
    // Box 4 starts just past the part's edge, within a stroke's width, and still shows.
    expect(part.boxes.map((each) => each.ref.id)).toEqual([2, 4]);
    expect(part.edges.map((each) => each.child.id)).toEqual([2, 3, 5]);
    expect(part.regions).toEqual([whole.regions[0]]);
    expect(crop(whole, { x: 0, y: 0, width: 2000, height: 2000 })).toEqual(whole);
  });
});

group("printing", () => {
  it("cuts a length only where no box is, a gutter clear of it, and only when it must", () => {
    expect(CUT_GUTTER).toBe(2);
    expect(cuts([[0, 10]], 50, 100)).toEqual([0, 50]);
    // The cut falls a gutter before the box that would not fit, not through it.
    expect(cuts([[0, 40], [50, 90], [100, 140]], 140, 70)).toEqual([0, 48, 98, 140]);
    // Boxes closer than two gutters leave no clean cut between them.
    expect(cuts([[0, 40], [43, 140]], 140, 60)).toEqual([0, 60, 120, 140]);
    // Where the limit falls in a gap, the cut is there.
    expect(cuts([[0, 40], [50, 90], [100, 140]], 140, 95)).toEqual([0, 95, 140]);
    // In a gap reaching past the limit, the cut is at the limit.
    expect(cuts([[0, 40], [200, 240]], 240, 100)).toEqual([0, 100, 198, 240]);
    // A box longer than a page is cut where it must be.
    expect(cuts([[0, 250]], 250, 100)).toEqual([0, 100, 200, 250]);
  });

  it("cuts through a box only where no clean cut is within a page's reach, then through the fewest", () => {
    /** Whether `at` lies a gutter clear of every span. */
    const clean = (spans: [number, number][], at: number) => spans.every(([start, end]) => at <= start - CUT_GUTTER || at >= end + CUT_GUTTER);
    /** How many spans a cut at `at` goes through. */
    const crossing = (spans: [number, number][], at: number) => spans.filter(([start, end]) => !clean([[start, end]], at)).length;
    /** Every way `cuts` must hold for these spans. */
    const check = (spans: [number, number][], length: number, most: number) => {
      const boundaries = cuts(spans, length, most);
      expect(boundaries[0]).toBe(0);
      expect(boundaries.at(-1)).toBe(length);
      for (let index = 1; index < boundaries.length; index++) {
        const [start, cut] = [boundaries[index - 1]!, boundaries[index]!];
        expect(cut - start).toBeGreaterThan(0);
        expect(cut - start).toBeLessThanOrEqual(most);
        if (cut === length) continue;
        // Checked every half pixel: a clean cut is the furthest in reach; a cut through a box is
        // where none was clean, at least half a page along, through no more boxes than any other
        // point from there to the limit, and the furthest of those.
        if (clean(spans, cut)) {
          for (let at = cut + 0.5; at <= start + most; at += 0.5) expect(clean(spans, at)).toBe(false);
          continue;
        }
        expect(cut - start).toBeGreaterThanOrEqual(most / 2);
        for (let at = start + 0.5; at <= start + most; at += 0.5) expect(clean(spans, at)).toBe(false);
        for (let at = start + most / 2; at <= start + most; at += 0.5) {
          expect(crossing(spans, at)).toBeGreaterThanOrEqual(crossing(spans, cut));
          if (at > cut + 1e-9) expect(crossing(spans, at)).toBeGreaterThan(crossing(spans, cut));
        }
      }
      return boundaries;
    };
    // A tree whose parents stand between their children's columns, as the API lays it out: no
    // clean cut down it once its first box starts, so every cut after that one goes through
    // boxes, the fewest it can.
    const rects = (tree.boxes as Diagram["boxes"]).map((box) => box.rect);
    expect(rects).toHaveLength(127);
    const spans = rects.map((r): [number, number] => [r.x, r.x + r.width]);
    const across = check(spans, tree.width, 950);
    const first = Math.min(...rects.map((r) => r.x)) - CUT_GUTTER;
    expect(across[1]).toBe(first);
    // Fewer boxes cut than at each page's full width.
    const atLimit = across.slice(2, -1).map((_, index) => crossing(spans, first + (index + 1) * 950));
    const chosen = across.slice(2, -1).map((cut) => crossing(spans, cut));
    expect(chosen.reduce((a, b) => a + b, 0)).toBeLessThan(atLimit.reduce((a, b) => a + b, 0));
    const down = check(rects.map((r) => [r.y, r.y + r.height]), tree.height, 600);
    // Down it, every cut is clean: the rows' grid leaves room between any two lines.
    expect(down.slice(1, -1).every((cut) => clean(rects.map((r) => [r.y, r.y + r.height]), cut))).toBe(true);
    // And on made-up spans of every shape.
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let run = 0; run < 300; run++) {
      const made = Array.from({ length: 1 + Math.floor(random() * 12) }, (): [number, number] => {
        const start = Math.floor(random() * 900);
        return [start, start + 10 + Math.floor(random() * 200)];
      });
      check(made, 1200, 150 + Math.floor(random() * 300));
    }
  });

  it("keeps room under the drawing for the footer as it wraps at the page's width", () => {
    // Measured in Chrome with the longest site name and phase names: 25 mm on A4 portrait's
    // 190 mm, 19 mm on the 277 mm and 400 mm of the others, with 2 mm to spare.
    expect(PRINT_FOOTER).toEqual({ narrow: 27, wide: 21 });
    expect(printFooter(190)).toBe(PRINT_FOOTER.narrow);
    expect(printFooter(277)).toBe(PRINT_FOOTER.wide);
    expect(printFooter(400)).toBe(PRINT_FOOTER.wide);
    const portrait = printPlan({ ...DIAGRAM, width: 500, height: 1100 }, "A4");
    expect(portrait).toMatchObject({ size: "A4 portrait", footer: PRINT_FOOTER.narrow, height: 297 - 2 * PRINT_MARGIN - PRINT_FOOTER.narrow });
  });

  it("prints a diagram that fits on one page, no larger than the largest scale", () => {
    const plan = printPlan({ ...DIAGRAM, width: 700, height: 600 }, "A4");
    expect(plan.size).toBe("A4 landscape");
    expect(plan.pages).toEqual([{ x: 0, y: 0, width: 700, height: 600, row: 1, column: 1 }]);
    expect([plan.rows, plan.columns]).toEqual([1, 1]);
    expect(plan.footer).toBe(PRINT_FOOTER.wide);
    expect(plan.scale).toBeCloseTo((210 - 2 * PRINT_MARGIN - PRINT_FOOTER.wide) / 600);
    expect(plan.width).toBe(297 - 2 * PRINT_MARGIN);
    const small = printPlan({ ...DIAGRAM, width: 100, height: 100 }, "A3");
    expect(small.scale).toBe(MAX_SCALE);
  });

  it("turns the page when that fits the diagram on fewer pages, or larger on as many", () => {
    const bottom = { ref: { type: "node" as const, id: 99 }, rect: { x: 46, y: 1400, width: 184, height: 72 }, placement: "tree" as const };
    const tall = printPlan({ ...DIAGRAM, width: 600, height: 1500, boxes: [...DIAGRAM.boxes, bottom] }, "A3");
    expect(tall.size).toBe("A3 portrait");
    // On landscape it needs two pages: boxes at the top and at the bottom.
    expect(tall.pages).toHaveLength(1);
    // A wide one goes on fewer pages on landscape: two against portrait's three.
    const at = (x: number) => ({ ref: { type: "node" as const, id: x }, rect: { x, y: 32, width: 184, height: 72 }, placement: "tree" as const });
    const wide = printPlan({ ...DIAGRAM, width: 3000, height: 600, boxes: [at(46), at(1500), at(2800)] }, "A3");
    expect(wide.size).toBe("A3 landscape");
    expect(wide.pages).toHaveLength(2);
    // Where both split, the orientation needing fewer pages wins: a tall one on portrait.
    const down = Array.from({ length: 15 }, (_, index) => ({ ...at(46), ref: { type: "node" as const, id: 100 + index }, rect: { x: 46, y: 32 + index * 200, width: 184, height: 72 } }));
    const tallSplit = { ...DIAGRAM, width: 900, height: 3000, boxes: down, edges: [] };
    const [portrait, landscape] = (["portrait", "landscape"] as const).map((turn) => {
      const [pageWidth, pageHeight] = turn === "portrait" ? [210, 297] : [297, 210];
      const across = Math.ceil(tallSplit.width / ((pageWidth - 2 * PRINT_MARGIN) / MIN_SCALE));
      return across * Math.ceil(tallSplit.height / ((pageHeight - 2 * PRINT_MARGIN - printFooter(pageWidth - 2 * PRINT_MARGIN)) / MIN_SCALE));
    });
    expect([portrait, landscape]).toEqual([3, 4]);
    expect(printPlan(tallSplit, "A4")).toMatchObject({ size: "A4 portrait", scale: MIN_SCALE });
    expect(printPlan(tallSplit, "A4").pages).toHaveLength(3);
    // Portrait splits nothing either and prints this one larger.
    expect(printPlan({ ...DIAGRAM, width: 600, height: 1500 }, "A3")).toMatchObject({ size: "A3 portrait", pages: [{ height: 1500 }] });
  });

  it("shrinks a little, rather than leave a page holding a sliver of the diagram", () => {
    const at = (x: number, y: number, id: number) => ({ ref: { type: "node" as const, id }, rect: { x, y, width: 184, height: 72 }, placement: "tree" as const });
    // A3 landscape draws 2000 × 1280 pixels a page at the smallest scale: a diagram 60 pixels
    // taller would put its bottom boxes on a row of pages of their own.
    const height = 1280 / 1 + 60;
    const tall = { ...DIAGRAM, width: 1900, height, boxes: [at(40, 40, 1), at(1600, 40, 2), at(40, height - 80, 3), at(1600, height - 80, 4)], edges: [] };
    const plan = printPlan(tall, "A3");
    expect(plan.pages).toHaveLength(1);
    expect(plan.scale).toBeLessThan(MIN_SCALE);
    expect(plan.scale).toBeGreaterThanOrEqual(SHRINK_SCALE);
    // Too far over to shrink into one, it splits at the smallest scale, two rows of one page.
    const taller = { ...tall, height: 1700, boxes: [...tall.boxes.slice(0, 2), at(40, 1600, 3), at(1600, 1600, 4)] };
    const split = printPlan(taller, "A3");
    expect(split.scale).toBe(MIN_SCALE);
    expect(split.pages.map((page) => [page.row, page.column])).toEqual([
      [1, 1],
      [2, 1],
    ]);
    // A wider one shrinks a column of pages away: two columns of 2000 pixels, not three.
    const wide = { ...tall, width: 4100, height: 1000, boxes: [at(40, 40, 1), at(2100, 40, 2), at(3900, 40, 3)] };
    const narrowed = printPlan(wide, "A3");
    expect(narrowed.columns).toBe(2);
    expect(narrowed.pages).toHaveLength(2);
    expect(narrowed.scale).toBeCloseTo(((420 - 2 * PRINT_MARGIN) * 2) / 4100, 6);
    for (const page of narrowed.pages) expect(page.width * narrowed.scale).toBeLessThanOrEqual(narrowed.width + 1e-9);
  });

  it("tries steps under the smallest scale, where the exact fit still cuts before a box", () => {
    const at = (x: number, id: number) => ({ ref: { type: "node" as const, id }, rect: { x, y: 40, width: 184, height: 72 }, placement: "tree" as const });
    // On A3 landscape at 0.2 the cuts fall a gutter before the boxes at 1990 and 3900: three
    // pages. Two columns of 2050 pixels fit the width exactly, but cut before 1990 all the same.
    const wide = { ...DIAGRAM, width: 4100, height: 1000, boxes: [at(40, 1), at(1990, 2), at(3900, 3)], edges: [] };
    const plan = printPlan(wide, "A3");
    expect(plan.pages).toHaveLength(2);
    expect(plan.scale).toBeLessThan((2 * 400) / 4100);
    expect(plan.scale).toBeGreaterThanOrEqual(SHRINK_SCALE);
  });

  it("shrinks a diagram a little too wide for one page onto it whole", () => {
    // A4 landscape draws 277 mm across: 1460 pixels take 0.19 mm a pixel, under the smallest scale.
    const far = { ...DIAGRAM.boxes[0]!, ref: { type: "node" as const, id: 99 }, rect: { ...DIAGRAM.boxes[0]!.rect, x: 1260 } };
    const plan = printPlan({ ...DIAGRAM, width: 1460, height: 600, boxes: [...DIAGRAM.boxes, far] }, "A4");
    expect(plan.size).toBe("A4 landscape");
    expect(plan.pages).toHaveLength(1);
    expect(plan.scale).toBeLessThan(MIN_SCALE);
    expect(plan.scale).toBeGreaterThanOrEqual(277 / 1460 - 1e-9);
    const [page] = plan.pages;
    expect(page!.width * plan.scale).toBeLessThanOrEqual(plan.width + 1e-9);
    expect(page!.x + page!.width).toBeGreaterThanOrEqual(far.rect.x + far.rect.width);
  });

  it("numbers the rows and columns of pages among those printed", () => {
    // The tree's first column of the cut is empty: nothing stands left of its first box.
    const plan = printPlan(tree as Diagram, "A4");
    expect(plan.pages.length).toBeGreaterThan(1);
    const numbered = (key: "row" | "column", count: number) =>
      expect([...new Set(plan.pages.map((page) => page[key]))].sort((a, b) => a - b)).toEqual(Array.from({ length: count }, (_, index) => index + 1));
    numbered("row", plan.rows);
    numbered("column", plan.columns);
    expect(plan.pages[0]).toMatchObject({ row: 1, column: 1 });
  });

  it("prints on US Letter too", () => {
    expect(printPlan({ ...DIAGRAM, width: 700, height: 600 }, "Letter")).toMatchObject({ size: "Letter landscape", width: 279.4 - 2 * PRINT_MARGIN });
  });

  it("splits a large diagram across pages between its boxes, at the smallest scale or a little under, leaving out empty pages", () => {
    const box = (x: number, y: number) => ({ ref: { type: "device" as const, id: x * 1000 + y }, rect: { x, y, width: 184, height: 72 }, placement: "tree" as const });
    const wide: Diagram = {
      ...DIAGRAM,
      width: 4000,
      height: 1000,
      boxes: [box(40, 40), box(1300, 40), box(2600, 40), box(40, 900 - 72)],
      edges: [{ ...DIAGRAM.edges[0]!, label: { x: 3800, y: 500, width: 100, height: 24 } }],
    };
    const plan = printPlan(wide, "A4");
    expect(plan.scale).toBeLessThanOrEqual(MIN_SCALE);
    expect(plan.scale).toBeGreaterThanOrEqual(SHRINK_SCALE);
    for (const page of plan.pages) {
      expect(page.width * plan.scale).toBeLessThanOrEqual(plan.width + 1e-9);
      expect(page.height * plan.scale).toBeLessThanOrEqual(plan.height + 1e-9);
      for (const { rect } of wide.boxes) {
        const cutAcross = rect.x < page.x + page.width && page.x + page.width < rect.x + rect.width;
        const cutDown = rect.y < page.y + page.height && page.y + page.height < rect.y + rect.height;
        expect(cutAcross || cutDown).toBe(false);
      }
    }
    // Every box is on a page, and no page is empty.
    for (const { rect } of wide.boxes) {
      expect(plan.pages.some((page) => rect.x >= page.x && rect.x + rect.width <= page.x + page.width && rect.y >= page.y && rect.y + rect.height <= page.y + page.height)).toBe(true);
    }
    expect(plan.pages.length).toBeLessThan(Math.ceil(4000 / (plan.width / MIN_SCALE)) * Math.ceil(1000 / (plan.height / MIN_SCALE)));
  });
});
