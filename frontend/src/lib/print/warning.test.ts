import { describe, expect, it } from "vitest";
import type { SiteDetail, Sticker } from "../api";
import { cupboards } from "../labels";
import { node, WITH_SOURCES } from "./testing";
import { DEFAULT_TITLE, defaultText, missing, sourceNames, warnings } from "./warning";

/** A sticker of the cupboard `cupboardId`, at `position`. */
const sticker = (id: number, cupboardId: number, position: number, title: string, print = true): Sticker => ({
  id,
  cupboard_id: cupboardId,
  position,
  title,
  text: `${title} text`,
  print,
});

/** `WITH_SOURCES` without its warning stickers. */
const UNWRITTEN: SiteDetail = { ...WITH_SOURCES, cupboards: WITH_SOURCES.cupboards.map((each) => ({ ...each, stickers: [] })) };

/** `UNWRITTEN` with two stickers on the Hall and one on the Barn, which needs no warning. */
const WRITTEN: SiteDetail = {
  ...UNWRITTEN,
  cupboards: UNWRITTEN.cupboards.map((each) =>
    each.id === 1
      ? { ...each, stickers: [sticker(1, 1, 0, "Second power source"), sticker(2, 1, 1, "Tweede voedingsbron", false)] }
      : each.id === 5
        ? { ...each, stickers: [sticker(3, 5, 0, "Spare")] }
        : each,
  ),
};

describe("sourceNames", () => {
  it("names each source by its name, else its kind, once, skipping ids the site lacks", () => {
    expect(sourceNames(WITH_SOURCES, [32, 33])).toBe("Home battery and inverter");
    const twins = { ...WITH_SOURCES, nodes: [...WITH_SOURCES.nodes, node(36, "battery", "Home battery")] };
    expect(sourceNames(twins, [32, 36, 99, 34])).toBe("Home battery and generator");
  });
});

describe("warnings", () => {
  it("lists every cupboard's stickers as written, cupboard by cupboard, whether they print or not", () => {
    expect(warnings(WRITTEN).map((w) => [w.cupboard.name, w.sticker.title, w.sticker.print])).toEqual([
      ["Hall", "Second power source", true],
      ["Hall", "Tweede voedingsbron", false],
      ["Barn", "Spare", true],
    ]);
    expect(warnings(UNWRITTEN)).toEqual([]);
  });
});

describe("missing", () => {
  it("names the cupboards that need a warning and have no sticker yet", () => {
    expect(missing(UNWRITTEN).map((each) => each.name)).toEqual(["Hall", "Shed"]);
    expect(missing(WRITTEN).map((each) => each.name)).toEqual(["Shed"]);
  });
});

describe("defaultText", () => {
  it("says what the warning means for the cupboard, for its owner to change", () => {
    const [hall, shed] = cupboards(WITH_SOURCES);
    expect(DEFAULT_TITLE).toBe("Second power source");
    expect(defaultText(hall!)).toBe("Switching off the grid supply does not make this cupboard dead: the backup unit keeps it live.");
    expect(defaultText(shed!)).toBe("This cupboard can be live from a second power source with its supply switched off.");
  });
});
