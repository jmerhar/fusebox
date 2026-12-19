import { describe, expect, it } from "vitest";
import { SITE_DETAIL, device } from "../testing";
import type { Device } from "./api";
import { BAND_MIN_MM, FOOT_MIN_MM, INK, MIN_PLATE_MM, MIN_SCALE, MM, NO_GROUP_COLOUR, cells, inkOn, labelFace, panelWidth, scaleToFit } from "./drawing";
import { ranges, sentenceList } from "./format";
import { TWO_PANELS } from "./print/testing";
import { deviceTitle } from "./words";

const [hall, shed] = SITE_DETAIL.panels as [(typeof SITE_DETAIL.panels)[0], (typeof SITE_DETAIL.panels)[0]];
const [top, bottom] = hall.rows as [(typeof hall.rows)[0], (typeof hall.rows)[0]];
const byId = (id: number) => SITE_DETAIL.devices.find((d) => d.id === id)!;

describe("cells", () => {
  it("fills a rail with each device where it starts and every module none covers", () => {
    const devices = SITE_DETAIL.devices.filter((d) => d.row_id === top.id);
    expect(cells(top, devices).map((cell) => [cell.position, cell.device?.id ?? null])).toEqual([
      [0, 20],
      [2, 21],
      [3, 22],
      [5, null],
      [6, null],
      [7, null],
      [8, null],
      [9, null],
      [10, null],
      [11, null],
    ]);
  });
});

describe("inkOn", () => {
  it("writes a band's text dark on a light colour and light on a dark one, whichever contrasts more", () => {
    expect(inkOn("#ffd400")).toBe(INK.dark);
    expect(inkOn("#e8a33d")).toBe(INK.dark);
    expect(inkOn("#FFF")).toBe(INK.dark);
    expect(inkOn(NO_GROUP_COLOUR)).toBe(INK.light);
    expect(inkOn("#1f6fd1")).toBe(INK.light);
    expect(inkOn("#000")).toBe(INK.light);
    // Mid grey sits where the two meet: #777 contrasts 4.48:1 with white and 4.22:1 with the dark ink.
    expect(inkOn("#777777")).toBe(INK.light);
    expect(inkOn("#808080")).toBe(INK.dark);
  });

  it("falls back to light ink for a colour it cannot read", () => {
    expect(inkOn("rebeccapurple")).toBe(INK.light);
    expect(inkOn("#12345")).toBe(INK.light);
  });
});

describe("panelWidth and scaleToFit", () => {
  it("measures a panel by its widest row and the plate's padding, never narrower than the floor", () => {
    expect(panelWidth(hall)).toBe(12 * 17.5 + 6);
    expect(panelWidth(shed)).toBe(MIN_PLATE_MM);
    expect(panelWidth({ ...hall, rows: [{ ...top, modules: 2 }] })).toBe(MIN_PLATE_MM);
    expect(panelWidth({ ...hall, rows: [{ ...top, modules: 3 }] })).toBe(3 * 17.5 + 6);
  });

  it("fits the widest panel into the frame, never above true size nor below the floor", () => {
    const natural = panelWidth(hall) * MM;
    expect(scaleToFit(SITE_DETAIL.panels, natural * 2)).toBe(1);
    expect(scaleToFit(SITE_DETAIL.panels, natural * 0.75)).toBeCloseTo(0.75);
    expect(scaleToFit(SITE_DETAIL.panels, natural * 0.1)).toBe(MIN_SCALE);
  });

  it("leaves a frame not yet measured, or a site with no panels, at true size", () => {
    expect(scaleToFit(SITE_DETAIL.panels, 0)).toBe(1);
    expect(scaleToFit([], 500)).toBe(1);
  });
});

describe("labelFace", () => {
  const face = (d: Device, site = SITE_DETAIL, row = top) => labelFace(d, site, hall, row);

  it("bands a circuit with its number and group colour, and shows its name, rating and phase", () => {
    expect(face(byId(21))).toMatchObject({
      band: "1",
      colour: "#e8a33d",
      tag: "",
      name: "Kitchen",
      details: "",
      foot: "B16 · L1",
      width: 17.5,
      vertical: true,
      bandHeight: 6.5,
      footHeight: 4.4,
      base: 4.3,
    });
  });

  it("lists what an RCD protects when it has no details of its own", () => {
    expect(face(byId(20))).toMatchObject({ band: "RCD 1", ink: INK.dark, name: "", details: "Protects 1, Hob", foot: "40 A · 3-phase" });
    expect(face({ ...byId(20), details: "Downstairs" }).details).toBe("Downstairs");
    expect(face({ ...byId(20), protects: [] }).details).toBe("");
  });

  it("names the panel of what an RCD protects in another panel", () => {
    const rcd = TWO_PANELS.devices.find((d) => d.id === 20)!;
    expect(labelFace(rcd, TWO_PANELS, hall, top).details).toBe("Protects 1, Hob; Shed · 2");
  });

  it("names the protecting RCD on a wide label, and writes 3-phase short on a narrow one", () => {
    const hob = face(byId(22));
    expect(hob).toMatchObject({ band: "", name: "Hob", details: "Induction", tag: "RCD 1", foot: "3-phase", vertical: false });
    expect(hob.base).toBeCloseTo(Math.min(5.8, (57 - 6.5 - 4.4) * 0.22, 35 * 0.16));
    expect(face({ ...byId(22), span: 1 }).foot).toBe("3~");
    expect(face({ ...byId(23), span: 2 }, SITE_DETAIL, bottom).tag).toBe("own RCD");
    expect(face({ ...byId(20), span: 3 }).tag).toBe("");
  });

  it("shows a device in no group in the neutral colour, and an unnamed, unnumbered one by its kind", () => {
    const main = face(byId(24), SITE_DETAIL, bottom);
    expect(main).toMatchObject({ band: "", name: "Main switch", colour: NO_GROUP_COLOUR, tag: "", foot: "" });
    expect(face(device({ id: 99, row_id: 10, position: 9, kind: "isolator" })).name).toBe("Isolator");
  });

  it("leaves out what the site's settings hide", () => {
    const hidden = { ...SITE_DETAIL, show_details: false, show_rating: false, show_phase: false };
    expect(face(byId(22), hidden)).toMatchObject({ details: "", foot: "" });
    expect(face(byId(21), { ...SITE_DETAIL, show_phase: false }).foot).toBe("B16");
  });

  it("sets a one-module label sideways once it is more than 1.6 times as tall as it is wide", () => {
    // 17.5 mm wide: 28 mm is exactly 1.6 times that.
    expect(face(byId(21), SITE_DETAIL, { ...top, label_height_mm: 28 }).vertical).toBe(false);
    expect(face(byId(21), SITE_DETAIL, { ...top, label_height_mm: 28.1 }).vertical).toBe(true);
    expect(face({ ...byId(21), span: 2 }, SITE_DETAIL, { ...top, label_height_mm: 300 }).vertical).toBe(false);
  });

  it("keeps the band and the foot readable on a short label, taking the room from the name", () => {
    // A 25 mm row: at their usual shares the band would be 3.75 mm and the foot 2.5 mm.
    const short = face(byId(22), SITE_DETAIL, { ...top, label_height_mm: 25 });
    expect([short.bandHeight, short.footHeight]).toEqual([BAND_MIN_MM, FOOT_MIN_MM]);
    expect(short.bandFont).toBeCloseTo(BAND_MIN_MM * 0.62);
    expect(short.base).toBeCloseTo(Math.min(5.8, (25 - BAND_MIN_MM - FOOT_MIN_MM) * 0.22, 35 * 0.16));
    // A label too short for both keeps room for the name.
    const tiny = face(byId(22), SITE_DETAIL, { ...top, label_height_mm: 10 });
    expect([tiny.bandHeight, tiny.footHeight]).toEqual([3, 3]);
    // A tall label's band and foot stop at their usual most.
    expect(face(byId(22), SITE_DETAIL, { ...top, label_height_mm: 200 })).toMatchObject({ bandHeight: 6.5, footHeight: 4.4 });
  });

  it("names the cupboard of a protecting RCD in another cupboard on a wide label", () => {
    const shedHob = { ...TWO_PANELS.devices.find((d) => d.id === 52)!, span: 2 };
    const shed = TWO_PANELS.panels[1]!;
    expect(labelFace(shedHob, TWO_PANELS, shed, shed.rows[0]!).tag).toBe("Hall · RCD 1");
    const together = { ...TWO_PANELS, panels: TWO_PANELS.panels.map((panel) => ({ ...panel, cupboard: "Meter cupboard" })) };
    expect(labelFace(shedHob, together, together.panels[1]!, together.panels[1]!.rows[0]!).tag).toBe("RCD 1");
  });

  it("gives a footless label the foot's room", () => {
    const bare = face({ ...byId(22), rating: "", printed_phase: null });
    expect(bare.foot).toBe("");
    expect(bare.base).toBeCloseTo(Math.min(5.8, (57 - 6.5) * 0.22, 35 * 0.16));
  });
});

describe("ranges", () => {
  it("writes three or more consecutive numbers with the same prefix as a range", () => {
    expect(ranges(["1", "2", "3", "5", "B1", "B2", "Hob", "7", "8", "9", "10"])).toBe("1–3, 5, B1, B2, Hob, 7–10");
    expect(ranges([])).toBe("");
  });
});

describe("sentenceList", () => {
  it("joins words as a sentence lists them", () => {
    expect([[], ["a"], ["a", "b"], ["a", "b", "c"]].map(sentenceList)).toEqual(["", "a", "a and b", "a, b and c"]);
  });
});

describe("deviceTitle", () => {
  it("names a device by its label, then its name when that differs, else by its kind", () => {
    expect(deviceTitle(byId(21))).toBe("1 Kitchen");
    expect(deviceTitle(byId(22))).toBe("Hob");
    expect(deviceTitle(byId(20))).toBe("RCD 1");
    expect(deviceTitle(device({ id: 99, row_id: 10, position: 9, kind: "meter" }))).toBe("Meter");
  });
});
