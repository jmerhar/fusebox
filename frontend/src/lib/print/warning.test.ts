import { describe, expect, it } from "vitest";
import { SITE_DETAIL } from "../../testing";
import { node, WITH_SOURCES } from "./testing";
import { sentenceList, sourceNames, warningFor, warnings } from "./warning";

describe("sentenceList", () => {
  it("joins words as a sentence lists them", () => {
    expect([[], ["a"], ["a", "b"], ["a", "b", "c"]].map(sentenceList)).toEqual(["", "a", "a and b", "a, b and c"]);
  });
});

describe("sourceNames", () => {
  it("names each source by its name, else its kind, once, skipping ids the site lacks", () => {
    expect(sourceNames(WITH_SOURCES, [32, 33])).toBe("Home battery and inverter");
    const twins = { ...WITH_SOURCES, nodes: [...WITH_SOURCES.nodes, node(36, "battery", "Home battery")] };
    expect(sourceNames(twins, [32, 36, 99, 34])).toBe("Home battery and generator");
  });
});

describe("warnings", () => {
  it("warns on exactly the panels that need it, naming the sources behind each", () => {
    expect(warnings(WITH_SOURCES).map((w) => [w.panel.name, w.title])).toEqual([
      ["Hall", "Second power sources: Home battery and inverter"],
      ["Shed", "Second power source: generator"],
    ]);
    expect(warnings(SITE_DETAIL).map((w) => w.panel.name)).toEqual(["Hall"]);
  });

  it("says a backup unit keeps a panel live when one with a source is upstream of it", () => {
    const [backed, plain] = warnings(WITH_SOURCES);
    expect(backed!.body).toBe("Switching off the grid supply does not make this panel dead: the backup unit keeps it live.");
    expect(plain!.body).toBe("This panel can be live from it with its supply switched off.");
    // Behind a backup unit with no source in it or behind it, the sources elsewhere are what to say.
    const unsourced = warningFor(WITH_SOURCES, { ...WITH_SOURCES.panels[0]!, backup_sourced: false });
    expect(unsourced.body).toBe("This panel can be live from them with its supply switched off.");
    const two = warningFor(WITH_SOURCES, { ...WITH_SOURCES.panels[1]!, warning_sources: [33, 34] });
    expect(two.body).toBe("This panel can be live from them with its supply switched off.");
  });

  it("carries the owner's isolation instructions as written, and none when none are written", () => {
    expect(warnings(WITH_SOURCES)[0]!.instructions).toBe("Switch off the backup unit first.");
    expect(warnings({ ...WITH_SOURCES, isolation_instructions: "" })[0]!.instructions).toBe("");
  });
});
