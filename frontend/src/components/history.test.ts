import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { SiteDetail } from "../lib/api";
import Site from "../pages/Site.svelte";
import { type Answer, SITE_DETAIL, change, fakeApi, refuse, settle } from "../testing";

/** The Site page, at `tab`, over a fake API whose site a write's answer can change. */
async function open(answers: (state: { site: SiteDetail }) => Record<string, Answer> = () => ({}), tab: "panels" | "settings" = "panels") {
  const state = { site: SITE_DETAIL };
  const fake = fakeApi({
    "GET /sites/3": () => state.site,
    "GET /sites/3/changes": [],
    // Something to undo, so Undo shows.
    "GET /sites/3/undo": [change({ id: 1, batch: "b1", entity: "panel", action: "create", after: { name: "Loft" } })],
    "GET /templates": [{ id: 1, name: "Avery L7168" }],
    ...answers(state),
  });
  render(Site, { api: fake.api, id: 3, tab });
  await screen.findByRole("heading", { name: "Farmhouse" });
  const writes = () => fake.calls.filter((call) => call.method !== "GET");
  return { ...fake, state, writes };
}

/** The Site page's settings tab, as `open`. */
const openSettings = (answers: (state: { site: SiteDetail }) => Record<string, Answer> = () => ({})) => open(answers, "settings");
/** Undo, once what it would revert has been fetched. */
const undoButton = () => screen.findByRole("button", { name: /^Undo/ });

const KITCHEN = { name: "Kitchen", label: null, kind: "breaker", rating: "B16" };
const CHANGES = [
  change({ id: 9, batch: "b3", before: KITCHEN, after: { ...KITCHEN, name: "Cooker", rating: "B20" } }),
  change({ id: 8, batch: "b3", entity: "panel", action: "create", after: { name: "Loft" } }),
  change({ id: 7, batch: "b2", user_name: null, action: "delete", before: KITCHEN, undone: true }),
];

describe("Undo", () => {
  it("reverts the newest batch, says what it reverted, and fetches the site again", async () => {
    let undos = 0;
    const { writes, calls, urls } = await open(() => ({
      "POST /sites/3/undo": () => (++undos === 1 ? CHANGES.slice(0, 2) : refuse(409, "nothing_to_undo")),
    }));
    await fireEvent.click(await undoButton());
    await settle();
    expect(writes()).toEqual([{ method: "POST", path: "/sites/3/undo", body: undefined }]);
    expect(urls).toContain(`/api/sites/3/undo?revision=${SITE_DETAIL.revision}`);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Undone: Changed Kitchen (name, rating); Added the panel Loft."));
    expect(screen.getByRole("status")).toHaveClass("alert", "ok");
    expect(calls.filter((call) => call.path === "/sites/3")).toHaveLength(2);

    // The next action says what it did instead, and one that is refused says nothing.
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    await fireEvent.click(screen.getByRole("button", { name: "Move right" }));
    await settle();
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Saved."));
    await fireEvent.click(await undoButton());
    await settle();
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(""));
    expect(screen.getByRole("status")).not.toHaveClass("alert");
  });

  it("fetches the site again and reverts nothing when someone else changed it meanwhile", async () => {
    const { calls } = await open(() => ({ "POST /sites/3/undo": refuse(409, "site_changed") }));
    await fireEvent.click(await undoButton());
    await settle();
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed this site meanwhile");
    expect(screen.getByRole("status").textContent).toBe("");
    expect(calls.filter((call) => call.path === "/sites/3")).toHaveLength(2);
  });

  it("says when there is nothing left to undo", async () => {
    await open(() => ({ "POST /sites/3/undo": refuse(409, "nothing_to_undo") }));
    await fireEvent.click(await undoButton());
    await settle();
    expect(await screen.findByRole("alert")).toHaveTextContent("There is nothing left to undo.");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("names what it would revert, as the API says, and goes when nothing is left", async () => {
    let next = CHANGES.slice(0, 2);
    const { writes } = await open(() => ({
      "GET /sites/3/undo": () => next,
      "POST /sites/3/undo": () => {
        next = [];
        return CHANGES.slice(0, 2);
      },
    }));
    const named = "Undo: Changed Kitchen (name, rating); Added the panel Loft";
    await waitFor(async () => expect(await undoButton()).toHaveAccessibleName(named));
    expect(await undoButton()).toHaveTextContent("UndoChanged Kitchen (name, rating); Added the panel Loft");
    expect(await undoButton()).toHaveAttribute("title", named);

    await fireEvent.click(await undoButton());
    await settle();
    expect(writes()).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Undo/ })).toBeNull());
    // Its button gone, the site's name takes the focus.
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Farmhouse", level: 1 }));
  });

  it("redoes the change undone last, naming it, and goes when nothing is left to redo", async () => {
    let next = CHANGES.slice(0, 2);
    const { writes } = await open(() => ({
      "GET /sites/3/redo": () => next,
      "POST /sites/3/redo": () => {
        next = [];
        return CHANGES.slice(0, 2);
      },
    }));
    const redo = await screen.findByRole("button", { name: /^Redo/ });
    expect(redo).toHaveAccessibleName("Redo: Changed Kitchen (name, rating); Added the panel Loft");
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    await fireEvent.click(redo);
    await settle();
    expect(writes()).toEqual([{ method: "POST", path: "/sites/3/redo", body: undefined }]);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Redone: Changed Kitchen (name, rating); Added the panel Loft."));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Redo/ })).toBeNull());
    const heading = screen.getByRole("heading", { name: "Farmhouse", level: 1 });
    expect(document.activeElement).toBe(heading);
    // The focus moves to the heading without scrolling the page up to it.
    expect(focus.mock.contexts.at(-1)).toBe(heading);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it("shows no Undo when what it would revert could not be fetched", async () => {
    await open(() => ({ "GET /sites/3/undo": refuse(500, "boom") }));
    await screen.findByRole("region", { name: "Hall" });
    expect(screen.queryByRole("button", { name: /^Undo/ })).toBeNull();
  });
});

describe("Change history", () => {
  it("lists each batch with who made it and when once opened, and fetches it again after a change", async () => {
    const { calls } = await openSettings(() => ({ "GET /sites/3/changes": CHANGES, "POST /sites/3/undo": [] }));
    const history = screen.getByRole("region", { name: "Change history" });
    const items = await within(history).findAllByRole("listitem");
    expect(items.map((item) => item.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      expect.stringMatching(/^Changed Kitchen \(name, rating\); Added the panel Loft Ana, \d{1,2} Dec 2026, \d\d:\d\d$/),
      expect.stringMatching(/^Deleted Kitchen Someone whose account is gone, .* Undone$/),
    ]);
    expect(items[1]).toHaveClass("undone");
    expect(within(history).queryByRole("button", { name: "Show older changes" })).not.toBeInTheDocument();

    const before = calls.filter((call) => call.path === "/sites/3/changes").length;
    await fireEvent.click(await undoButton());
    await settle();
    await waitFor(() => expect(calls.filter((call) => call.path === "/sites/3/changes").length).toBe(before + 1));
  });

  it("shows an import as one entry summing it up", async () => {
    const summary = { source: "prototype" as const, panels: 2, devices: 17, nodes: 0 };
    const imported = [
      change({ id: 12, batch: "i", entity: "device", action: "create", after: { name: "Lamp" }, summary }),
      change({ id: 11, batch: "i", entity: "panel", action: "create", after: { name: "Hall" }, summary }),
      change({ id: 10, batch: "i", entity: "site", action: "create", after: { name: "Farmhouse" }, summary }),
    ];
    await openSettings(() => ({ "GET /sites/3/changes": imported }));
    const history = screen.getByRole("region", { name: "Change history" });
    const items = await within(history).findAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0]!.textContent).toMatch(/^Imported from the earlier label maker: 2 panels and 17 devices/);
  });

  it("offers no older changes past the import that made the site, however many pages it fills", async () => {
    const summary = { source: "document" as const, panels: 3, devices: 48, nodes: 7 };
    const imported = Array.from({ length: 50 }, (_, index) =>
      change({ id: 200 - index, batch: "i", entity: "device", action: "create", after: { name: `Device ${index}` }, summary }),
    );
    await openSettings(() => ({ "GET /sites/3/changes": imported }));
    const history = screen.getByRole("region", { name: "Change history" });
    expect(await within(history).findAllByRole("listitem")).toHaveLength(1);
    expect(within(history).queryByRole("button", { name: "Show older changes" })).not.toBeInTheDocument();
  });

  it("fetches older changes a page at a time", async () => {
    const page = Array.from({ length: 50 }, (_, index) =>
      change({ id: 100 - index, batch: `b${100 - index}`, before: { ...KITCHEN, rating: "B16" }, after: { ...KITCHEN, rating: "B20" } }),
    );
    const older = [change({ id: 50, batch: "b50", entity: "site", before: { name: "A" }, after: { name: "B" } })];
    // The history is fetched as the tab shows, before `open` answers with the URLs asked for.
    let urls: string[] = [];
    ({ urls } = await openSettings(() => ({
      "GET /sites/3/changes": () => (urls.some((url) => url.includes("before=")) ? older : page),
    })));
    const history = screen.getByRole("region", { name: "Change history" });
    await within(history).findAllByRole("listitem");
    await fireEvent.click(within(history).getByRole("button", { name: "Show older changes" }));
    await settle();
    expect(urls.filter((url) => url.includes("/changes"))).toEqual(["/api/sites/3/changes?limit=50", "/api/sites/3/changes?limit=50&before=51"]);
    await waitFor(() => expect(within(history).getAllByRole("listitem")).toHaveLength(51));
    expect(within(history).getAllByRole("listitem").at(-1)).toHaveTextContent("Changed the site's settings (name)");
    expect(within(history).queryByRole("button", { name: "Show older changes" })).not.toBeInTheDocument();
  });

  it("lands fetches that overlap in the order they were asked for", async () => {
    let answerFirst!: (changes: unknown) => void;
    let asked = 0;
    await openSettings(() => ({
      "GET /sites/3/changes": () => (++asked === 1 ? new Promise((resolve) => (answerFirst = resolve)) : CHANGES.slice(0, 2)),
      "POST /sites/3/undo": [],
    }));
    const history = screen.getByRole("region", { name: "Change history" });
    await waitFor(() => expect(asked).toBe(1));
    // A change while the first fetch is on its way asks for the history again; the first answer,
    // older, arrives last.
    await fireEvent.click(await undoButton());
    await settle();
    answerFirst(CHANGES);
    await waitFor(() => expect(asked).toBe(2));
    await waitFor(() => expect(within(history).getAllByRole("listitem")).toHaveLength(1));
    expect(within(history).getByRole("listitem")).toHaveTextContent(/^Changed Kitchen \(name, rating\); Added the panel Loft/);
  });

  it("fetches as many pages again after a change as were shown", async () => {
    const page = Array.from({ length: 50 }, (_, index) =>
      change({ id: 100 - index, batch: `b${100 - index}`, before: { ...KITCHEN, rating: "B16" }, after: { ...KITCHEN, rating: "B20" } }),
    );
    const older = [change({ id: 50, batch: "b50", entity: "site", before: { name: "A" }, after: { name: "B" } })];
    let urls: string[] = [];
    ({ urls } = await openSettings(() => ({
      "GET /sites/3/changes": () => (urls.at(-1)?.includes("before=") ? older : page),
      "POST /sites/3/undo": [],
    })));
    const history = screen.getByRole("region", { name: "Change history" });
    await within(history).findAllByRole("listitem");
    await fireEvent.click(within(history).getByRole("button", { name: "Show older changes" }));
    await waitFor(() => expect(within(history).getAllByRole("listitem")).toHaveLength(51));

    await fireEvent.click(await undoButton());
    await settle();
    await waitFor(() => expect(urls.filter((url) => url.includes("/changes"))).toHaveLength(4));
    expect(urls.filter((url) => url.includes("/changes")).slice(2)).toEqual(["/api/sites/3/changes?limit=50", "/api/sites/3/changes?limit=50&before=51"]);
    await waitFor(() => expect(within(history).getAllByRole("listitem")).toHaveLength(51));
    expect(within(history).queryByRole("button", { name: "Show older changes" })).not.toBeInTheDocument();
  });

  it("says why the history could not be fetched", async () => {
    await openSettings(() => ({ "GET /sites/3/changes": refuse(404, "not_found") }));
    const history = screen.getByRole("region", { name: "Change history" });
    expect(await within(history).findByRole("alert")).toHaveTextContent("That is no longer here.");
  });
});

describe("Site settings", () => {
  it("saves each setting the moment it changes, with every other setting, from the revision fetched", async () => {
    const { writes } = await openSettings((state) => ({
      "PUT /sites/3": (body: unknown) => {
        state.site = { ...state.site, ...(body as object), revision: state.site.revision + 1 };
        return state.site;
      },
    }));
    const settings = screen.getByRole("region", { name: "Site settings" });
    const field = (name: string) => within(settings).getByLabelText(name) as HTMLInputElement;
    expect(field("Name").value).toBe("Farmhouse");
    expect([field("Phase 1").value, field("Phase 2").value, field("Phase 3").value]).toEqual(["L1", "L2", "L3"]);
    await waitFor(() => expect(within(field("Sticker template")).getAllByRole("option")).toHaveLength(2));
    expect((field("Sticker template") as unknown as HTMLSelectElement).selectedOptions[0]).toHaveTextContent("Avery L7168");

    await fireEvent.change(field("Name"), { target: { value: "Old farm" } });
    await fireEvent.change(field("Phase 3"), { target: { value: "L3b" } });
    const template = field("Sticker template") as unknown as HTMLSelectElement;
    template.selectedIndex = 0;
    await fireEvent.change(template);
    await settle();

    const every = {
      name: "Farmhouse",
      phase_names: ["L1", "L2", "L3"],
      show_details: true,
      show_phase: true,
      show_rating: true,
      default_template_id: 1,
      // The settings the print view keeps are carried along unchanged.
      nudge_x_mm: 1.5,
      nudge_y_mm: -0.5,
    };
    // Each change is built from the site as the one before it left it.
    expect(writes().map((write) => write.body)).toEqual([
      { ...every, name: "Old farm", revision: 4 },
      { ...every, name: "Old farm", phase_names: ["L1", "L2", "L3b"], revision: 5 },
      { ...every, name: "Old farm", phase_names: ["L1", "L2", "L3b"], default_template_id: null, revision: 6 },
    ]);
    expect(writes().every((write) => write.method === "PUT" && write.path === "/sites/3")).toBe(true);
    expect(await screen.findByRole("heading", { name: "Old farm" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Saved the site's settings.");
    expect(template.value).toBe("");
  });

  it("keeps a setting typed while the site is fetched again after another change", async () => {
    await openSettings((state) => ({
      "PUT /sites/3": (body: unknown) => {
        state.site = { ...state.site, ...(body as object), revision: state.site.revision + 1 };
        return state.site;
      },
    }));
    const settings = screen.getByRole("region", { name: "Site settings" });
    const name = within(settings).getByLabelText("Name") as HTMLInputElement;
    await fireEvent.change(within(settings).getByLabelText("Phase 1"), { target: { value: "R" } });
    await fireEvent.input(name, { target: { value: "Half typ" } });
    await settle();
    expect(name.value).toBe("Half typ");
  });

  it("puts a refused setting back, fetches the site when someone changed it meanwhile, and can apply it again", async () => {
    let changedMeanwhile = true;
    const { writes, calls } = await openSettings((state) => ({
      "PUT /sites/3": (body: unknown) => {
        if (changedMeanwhile) {
          changedMeanwhile = false;
          state.site = { ...state.site, phase_names: ["R", "S", "T"], revision: 7 };
          return refuse(409, "site_changed");
        }
        state.site = { ...state.site, ...(body as object), revision: 8 };
        return state.site;
      },
    }));
    const settings = screen.getByRole("region", { name: "Site settings" });
    const name = within(settings).getByLabelText("Name") as HTMLInputElement;
    await fireEvent.change(name, { target: { value: "Mine" } });
    await settle();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Someone else changed this site meanwhile; it has been reloaded, so check it and try again.",
    );
    expect(calls.filter((call) => call.path === "/sites/3" && call.method === "GET")).toHaveLength(2);
    await waitFor(() => expect(name.value).toBe("Farmhouse"));
    expect((within(settings).getByLabelText("Phase 1") as HTMLInputElement).value).toBe("R");

    await fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Apply my change again" }));
    await settle();
    expect(writes()[1]!.body).toMatchObject({ name: "Mine", phase_names: ["R", "S", "T"], revision: 7 });
    expect(await screen.findByRole("heading", { name: "Mine" })).toBeInTheDocument();
    await waitFor(() => expect(name.value).toBe("Mine"));
    // The button has gone, and the settings tab has no inspector: the site's name takes the focus.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Mine", level: 1 })));
  });

  it("says why the templates could not be fetched", async () => {
    await openSettings(() => ({ "GET /templates": refuse(401, "not_authenticated") }));
    const settings = screen.getByRole("region", { name: "Site settings" });
    expect(await within(settings).findByRole("alert")).toHaveTextContent("You are not logged in; log in again.");
  });
});
