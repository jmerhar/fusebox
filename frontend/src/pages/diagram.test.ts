import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DIAGRAM, DIAGRAM_SITE } from "../diagram-testing";
import { fakeApi, refuse } from "../testing";
import Diagram, { forgetViews } from "./Diagram.svelte";

// Each test opens the page afresh: unmounted first, so how it was left is kept, then forgotten.
afterEach(() => {
  cleanup();
  forgetViews();
});

/** The diagram page for site 3, answered from the made-up site and its diagram. */
function open(answers = {}, print = vi.fn()) {
  const fake = fakeApi({ "GET /sites/3": DIAGRAM_SITE, "GET /sites/3/diagram": DIAGRAM, ...answers });
  const view = render(Diagram, { api: fake.api, id: 3, print });
  return { ...fake, ...view, print };
}

/** Tells the page the browser is about to print, as the browser does. */
const startPrinting = () => fireEvent(window, new Event("beforeprint"));

/** The @page rules the page has put in the document's head. */
const pageRules = () => [...document.head.querySelectorAll("style[data-diagram-page]")].map((style) => style.textContent);

describe("Diagram", () => {
  it("draws every box the API placed, with its text, and every line", async () => {
    const { calls } = open();

    expect(await screen.findByRole("link", { name: "Diagram", current: "page" })).toBeInTheDocument();
    expect(calls.map((call) => call.path).sort()).toEqual(["/sites/3", "/sites/3/diagram"]);
    expect(screen.getByRole("heading", { name: "Farmhouse", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Panels" })).toHaveAttribute("href", "#/sites/3");
    const drawing = screen.getByRole("group", { name: "Wiring diagram of Farmhouse" });
    expect(drawing).toHaveAttribute("viewBox", "0 0 502 696");

    const boxes = [...drawing.querySelectorAll(".box")];
    expect(boxes.map((box) => box.getAttribute("data-key"))).toEqual(["device:20", "device:21", "device:22", "node:30", "node:31", "node:32"]);
    const rcd = boxes[0]!;
    expect(rcd.getAttribute("transform")).toBe("translate(46 352)");
    expect([...rcd.querySelectorAll("text")].map((text) => text.textContent)).toEqual(["Hall", "RCD 1", "3-phase", "40 A · 30 mA · type A"]);
    expect(rcd.querySelector(".group-band")).toHaveAttribute("fill", "#e8a33d");
    // The RCD, fed from the backup unit away from the battery's path, carries no mark; the
    // backup unit, on the path, does; the grid connection, where the path ends, does not.
    expect(rcd.querySelector(".live-mark")).toBeNull();
    expect(boxes[3]!.querySelector(".live-mark")).toBeNull();
    expect(boxes[4]!.querySelector(".live-mark")).not.toBeNull();
    expect(boxes[4]!.querySelector("title")!.textContent).toContain("On a power source's path to the grid connection");
    expect(boxes[5]!.classList.contains("source")).toBe(true);
    expect(boxes[3]!.querySelector(".group-band")).toBeNull();

    const edges = [...drawing.querySelectorAll(".edge")];
    // Sources' connections are drawn first, then wiring, then cables, over any run they share:
    // a dashed line never breaks up a solid one.
    expect(edges.map((edge) => [edge.getAttribute("data-parent"), edge.getAttribute("data-child"), edge.classList[1]])).toEqual([
      ["node:31", "node:32", "source"],
      ["device:20", "device:21", "wire"],
      ["device:20", "device:22", "wire"],
      ["node:31", "device:20", "cable"],
      ["node:30", "node:31", "cable"],
    ]);
    expect(edges[3]!.querySelector(".sheath")).toHaveAttribute("points", "138,264 138,352");
    expect(edges[1]!.querySelector(".sheath")).toBeNull();
    const crossed = [...edges[3]!.querySelectorAll(".crossed text")];
    expect(crossed.map((text) => text.textContent)).toEqual(["L3→L1", "L1→L3"]);
    expect(crossed[0]).toHaveAttribute("x", "132");
    expect(crossed[0]).toHaveAttribute("text-anchor", "end");
    expect(edges[3]!.querySelector(".crossed title")!.textContent).toContain("L3→L1 L1→L3");
    expect(drawing.querySelectorAll(".backed-up")).toHaveLength(2);
  });

  it("warns on screen and on every printed page that a site with power sources can be live with the grid off", async () => {
    open();
    await screen.findByRole("link", { name: "Diagram", current: "page" });

    const note = "With power sources present, parts of the installation can be live with the grid switched off. Isolate and verify before working.";
    expect(screen.getByRole("note")).toHaveTextContent(note);
    await startPrinting();
    const sheets = [...document.querySelectorAll(".print-only .sheet")];
    expect(sheets).toHaveLength(2);
    for (const sheet of sheets) expect(sheet).toHaveTextContent(note);
    // The mark says what it marks, and no more: an unmarked circuit is not said to be safe.
    expect(screen.getAllByText("On a power source's path to the grid connection")[0]).toBeInTheDocument();
    expect(screen.queryByText(/Can be live/)).not.toBeInTheDocument();
  });

  it("says in the legend that phases are in the grid connection's terms, in the site's own names", async () => {
    open({ "GET /sites/3": { ...DIAGRAM_SITE, phase_names: ["Brown", "Black", "Grey"] } });
    await screen.findByRole("link", { name: "Diagram", current: "page" });

    const legend = document.querySelector(".screen-only .legend")!;
    const phases = [...legend.querySelectorAll("li")].find((item) => item.textContent!.includes("grid connection's terms"))!;
    expect(phases.textContent).toBe("Brown (site Black)A circuit's phase in the grid connection's terms, after its panel's own name for it where the two differ");
  });

  it("leaves the warning out for a site without a power source", async () => {
    open({ "GET /sites/3/diagram": { ...DIAGRAM, power_sources: false } });
    await screen.findByRole("link", { name: "Diagram", current: "page" });

    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    await startPrinting();
    expect(document.querySelector(".print-only")).not.toHaveTextContent(/Isolate and verify/);
  });

  it("gives the drawing's view to the keyboard, labelled, and the legend in the site's own phase names", async () => {
    open({ "GET /sites/3": { ...DIAGRAM_SITE, phase_names: ["Brown", "Black", "Grey"] } });
    await screen.findByRole("link", { name: "Diagram", current: "page" });

    const view = screen.getByRole("region", { name: "The drawing: drag it, or use the arrow keys, to move around" });
    expect(view).toHaveAttribute("tabindex", "0");
    const legend = document.querySelector(".screen-only .legend")!;
    expect(legend).toHaveTextContent("Grey→BrownPhases crossed: the supply's phase, then the phase it arrives on");
    expect(legend).not.toHaveTextContent("L3→L1");
    expect(legend).toHaveTextContent("Kept supplied by the backup unit, with the sources connected into it");
  });

  it("gives a text version of the diagram: the supply tree, with everything each box says, uncut", async () => {
    open();
    await screen.findByRole("link", { name: "Diagram", current: "page" });
    const toggle = screen.getByRole("button", { name: "Text version" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("list", { name: "The supply tree" })).not.toBeInTheDocument();

    await fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector(".view")).toBeNull();
    const list = screen.getByRole("list", { name: "The supply tree" });
    const top = within(list).getAllByRole("listitem").filter((item) => item.parentElement === list);
    expect(top).toHaveLength(1);
    const text = (item: Element) => item.querySelector(":scope > .entry")!.textContent;
    // What the lightning mark means is said once, above the tree.
    expect(screen.getAllByText(/On a power source's path to the grid connection/)).toHaveLength(2);
    expect(screen.getByText("Lightning mark: On a power source's path to the grid connection.")).toBeInTheDocument();
    expect(text(top[0]!)).toBe("Grid · Grid connection");
    const unit = top[0]!.querySelector(":scope > ul > li")!;
    expect(text(unit)).toBe("Backup box · Backup unit · lightning mark");
    const fed = [...unit.querySelectorAll(":scope > ul > li")];
    // The RCD, a device, comes before the battery beside it, a node.
    expect(fed.map(text)).toEqual([
      "Hall: RCD 1 · 40 A · 30 mA · type A · 3-phase · kept supplied by Backup box · phases crossed L3→L1 L1→L3",
      "Battery · Power source · kept supplied by Backup box · lightning mark",
    ]);
    expect([...fed[0]!.querySelectorAll(":scope > ul > li")].map(text)).toEqual([
      "1 · Kitchen · B16 · L1 (site L3) · kept supplied by Backup box",
      "Hob · kept supplied by Backup box",
    ]);

    await fireEvent.click(toggle);
    expect(screen.queryByRole("list", { name: "The supply tree" })).not.toBeInTheDocument();
    expect(document.querySelector(".view")).not.toBeNull();
  });

  it("lists what is not connected to a grid connection", async () => {
    open();

    const section = await screen.findByRole("region", { name: "Not connected" });
    expect(within(section).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["3 · Spare · Breaker · Hall", "Generator"]);
  });

  it("links every box, entry of the text version and unconnected element to the editor with it selected", async () => {
    open();
    await screen.findByRole("link", { name: "Diagram", current: "page" });
    const href = (link: Element) => link.getAttribute("href");

    const drawing = screen.getByRole("group", { name: "Wiring diagram of Farmhouse" });
    const boxes = within(drawing).getAllByRole("link");
    expect(boxes.map((link) => [link.getAttribute("aria-label"), href(link)])).toEqual([
      ["Edit Hall: RCD 1 · kept supplied by Backup box", "#/sites/3?select=device:20"],
      ["Edit 1 · Kitchen · kept supplied by Backup box", "#/sites/3?select=device:21"],
      ["Edit Hob · kept supplied by Backup box", "#/sites/3?select=device:22"],
      ["Edit Grid · Grid connection", "#/sites/3/equipment?select=node:30"],
      ["Edit Backup box · Backup unit", "#/sites/3/equipment?select=node:31"],
      ["Edit Battery · kept supplied by Backup box", "#/sites/3/equipment?select=node:32"],
    ]);
    // Each link holds its whole box, so the box is what is pressed.
    expect(boxes[0]!.querySelector(":scope > .box")).toHaveAttribute("data-key", "device:20");

    const section = screen.getByRole("region", { name: "Not connected" });
    expect(within(section).getAllByRole("link").map(href)).toEqual(["#/sites/3?select=device:23", "#/sites/3/equipment?select=node:33"]);

    await fireEvent.click(screen.getByRole("button", { name: "Text version" }));
    const tree = screen.getByRole("list", { name: "The supply tree" });
    const entries = within(tree).getAllByRole("link");
    expect(entries.map(href)).toEqual([
      "#/sites/3/equipment?select=node:30",
      "#/sites/3/equipment?select=node:31",
      "#/sites/3?select=device:20",
      "#/sites/3?select=device:21",
      "#/sites/3?select=device:22",
      "#/sites/3/equipment?select=node:32",
    ]);
    expect(entries[3]).toHaveTextContent(/^1 · Kitchen · B16/);
  });

  it("prints the drawing as an image, without links", async () => {
    open();
    await screen.findByRole("link", { name: "Diagram", current: "page" });
    await startPrinting();

    const printed = [...document.querySelectorAll(".print-only svg.wiring")];
    expect(printed.length).toBeGreaterThan(0);
    for (const svg of printed) {
      expect(svg).toHaveAttribute("role", "img");
      expect(svg.querySelector("a")).toBeNull();
    }
    expect(document.querySelector(".print-only a")).toBeNull();
  });

  it("zooms in and out within bounds", async () => {
    open();
    await screen.findByRole("link", { name: "Diagram", current: "page" });
    const zoom = screen.getByRole("status", { name: "Zoom" });
    const drawing = () => screen.getByRole("group", { name: "Wiring diagram of Farmhouse" });
    expect(zoom).toHaveTextContent("100%");

    await fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(zoom).toHaveTextContent("125%");
    expect(drawing()).toHaveAttribute("width", String(502 * 1.25));
    for (let i = 0; i < 5; i++) await fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(zoom).toHaveTextContent("200%");
    // At a bound a button is marked unavailable, not disabled, so it keeps the focus.
    const zoomIn = screen.getByRole("button", { name: "Zoom in" });
    expect(zoomIn).toHaveAttribute("aria-disabled", "true");
    expect(zoomIn).not.toBeDisabled();
    zoomIn.focus();
    await fireEvent.click(zoomIn);
    expect(zoom).toHaveTextContent("200%");
    expect(document.activeElement).toBe(zoomIn);
    for (let i = 0; i < 10; i++) await fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(zoom).toHaveTextContent("25%");
    expect(screen.getByRole("button", { name: "Zoom out" })).toHaveAttribute("aria-disabled", "true");
    expect(zoomIn).toHaveAttribute("aria-disabled", "false");
    expect(drawing()).toHaveAttribute("height", String(696 * 0.25));
  });

  it("fits the width of the view, never past full size", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(251);
    try {
      open();
      await screen.findByRole("link", { name: "Diagram", current: "page" });
      const zoom = screen.getByRole("status", { name: "Zoom" });
      expect(zoom).toHaveTextContent("50%");
      await fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
      await fireEvent.click(screen.getByRole("button", { name: "Fit width" }));
      expect(zoom).toHaveTextContent("50%");
      width.mockReturnValue(5000);
      await fireEvent.click(screen.getByRole("button", { name: "Fit width" }));
      expect(zoom).toHaveTextContent("100%");
    } finally {
      width.mockRestore();
    }
  });

  it("sets the printed page from the paper chosen, and prints", async () => {
    const { print, unmount } = open();
    await screen.findByRole("link", { name: "Diagram", current: "page" });

    expect(pageRules()).toEqual(["@page { size: A3 landscape; margin: 10mm; }"]);
    // The diagram on one page, and the list of what is not connected on another.
    expect(screen.getByText(/Prints on 2 pages, A3 landscape/)).toBeInTheDocument();
    await startPrinting();
    const sheets = () => [...document.querySelectorAll(".print-only .sheet > svg")];
    expect(sheets()).toHaveLength(1);
    expect(sheets()[0]).toHaveAttribute("viewBox", "0 0 502 696");
    expect(sheets()[0]).toHaveAttribute("width", `${502 * 0.3}mm`);

    await fireEvent.change(screen.getByRole("combobox", { name: "Paper" }), { target: { value: "A4" } });
    expect(pageRules()).toEqual(["@page { size: A4 portrait; margin: 10mm; }"]);
    // The sheet is the page inside its margins, less a millimetre against rounding onto another.
    expect(document.querySelector(".print-only .sheet")!.getAttribute("style")).toBe("width: 190mm; height: 276mm;");
    expect(document.querySelector(".print-only .list-sheet")).toHaveTextContent("Generator");

    await fireEvent.click(screen.getByRole("button", { name: "Print" }));
    expect(print).toHaveBeenCalledOnce();

    unmount();
    expect(pageRules()).toEqual([]);
  });

  it("numbers the printed pages of a diagram too large for one", async () => {
    const box = DIAGRAM.boxes[3]!;
    const large = { ...DIAGRAM, width: 4000, boxes: [...DIAGRAM.boxes, { ...box, ref: { type: "node", id: 33 }, rect: { ...box.rect, x: 3700 } }] };
    open({ "GET /sites/3/diagram": large });
    await screen.findByRole("link", { name: "Diagram", current: "page" });

    expect(screen.getByText(/Prints on 3 pages/)).toBeInTheDocument();
    await startPrinting();
    const footers = [...document.querySelectorAll(".print-only .sheet footer p:first-child")].map((footer) => footer.textContent);
    // Counted among every sheet printed, the list of what is not connected the last of them.
    expect(footers).toEqual(["Farmhouse · wiring diagram · page 1 of 3 · row 1, column 1", "Farmhouse · wiring diagram · page 2 of 3 · row 1, column 2"]);
    expect(document.querySelector(".print-only .list-sheet h2")).toHaveTextContent("Farmhouse · not connected to a grid connection · page 3 of 3");
  });

  it("renders the printed pages only while printing, each drawing only its own part", async () => {
    const box = DIAGRAM.boxes[3]!;
    const far = { ...box, ref: { type: "node" as const, id: 33 }, rect: { ...box.rect, x: 3700 } };
    const pagesAtPrint: number[] = [];
    const { print } = open({ "GET /sites/3/diagram": { ...DIAGRAM, width: 4000, boxes: [...DIAGRAM.boxes, far] } }, vi.fn(() => {
      pagesAtPrint.push(document.querySelectorAll(".print-only .sheet").length);
    }));
    await screen.findByRole("link", { name: "Diagram", current: "page" });
    expect(document.querySelector(".print-only")).toBeNull();
    expect(document.querySelectorAll("svg.wiring")).toHaveLength(1);

    await startPrinting();
    const pages = [...document.querySelectorAll(".print-only .sheet > svg")];
    const keys = (page: Element) => [...page.querySelectorAll(".box")].map((each) => each.getAttribute("data-key"));
    expect(pages.map(keys)).toEqual([["device:20", "device:21", "device:22", "node:30", "node:31", "node:32"], ["node:33"]]);
    expect(pages[1]!.querySelectorAll(".edge, .backed-up")).toHaveLength(0);

    await fireEvent(window, new Event("afterprint"));
    expect(document.querySelector(".print-only")).toBeNull();

    // Print renders the pages before it asks the browser to print.
    await fireEvent.click(screen.getByRole("button", { name: "Print" }));
    expect(print).toHaveBeenCalledOnce();
    expect(pagesAtPrint).toEqual([3]);
  });

  it("says when nothing is connected to a grid connection yet, and offers nothing to print", async () => {
    open({ "GET /sites/3/diagram": { width: 32, height: 32, boxes: [], edges: [], regions: [], unconnected: [], power_sources: false } });

    expect(await screen.findByText(/Nothing is connected to a grid connection yet/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Not connected" })).not.toBeInTheDocument();
    expect(document.querySelector(".print-only .sheet")).toBeNull();
    expect(screen.queryByRole("button", { name: "Print" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Prints on/)).not.toBeInTheDocument();
  });

  it("prints the list alone when nothing is connected to a grid connection but something is there", async () => {
    open({ "GET /sites/3/diagram": { width: 32, height: 32, boxes: [], edges: [], regions: [], unconnected: [{ type: "node", id: 33 }], power_sources: true } });

    expect(await screen.findByText(/Nothing is connected to a grid connection yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print" })).toBeInTheDocument();
    expect(screen.getByText(/Prints on one page/)).toBeInTheDocument();
  });

  it("finds the zoom, text version, scroll and the link followed as they were left, on coming back", async () => {
    const first = open();
    await screen.findByRole("link", { name: "Diagram", current: "page" });
    await fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    const view = document.querySelector<HTMLElement>(".view")!;
    view.scrollLeft = 40;
    view.scrollTop = 30;
    await fireEvent.scroll(view);
    const kitchen = screen.getByRole("link", { name: /^Edit 1 · Kitchen/ });
    kitchen.addEventListener("click", (event) => event.preventDefault());
    await fireEvent.click(kitchen);
    first.unmount();

    open();
    await screen.findByRole("link", { name: "Diagram", current: "page" });
    expect(screen.getByRole("status", { name: "Zoom" })).toHaveTextContent("125%");
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole("link", { name: /^Edit 1 · Kitchen/ })));
    expect([document.querySelector<HTMLElement>(".view")!.scrollLeft, document.querySelector<HTMLElement>(".view")!.scrollTop]).toEqual([40, 30]);
    await fireEvent.click(screen.getByRole("button", { name: "Text version" }));
    cleanup();

    open();
    await screen.findByRole("link", { name: "Diagram", current: "page" });
    expect(screen.getByRole("list", { name: "The supply tree" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Text version" })).toHaveAttribute("aria-pressed", "true");
  });

  it("names itself in the browser's title", async () => {
    open();
    await screen.findByRole("link", { name: "Diagram", current: "page" });
    expect(document.title).toBe(`Wiring diagram of ${DIAGRAM_SITE.name} · Fusebox`);
  });

  it("says why the site could not be fetched, other than that it is not there", async () => {
    open({ "GET /sites/3": refuse(500, "boom"), "GET /sites/3/diagram": refuse(500, "boom") });
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong (boom).");
    expect(screen.queryByRole("navigation", { name: "Site pages" })).not.toBeInTheDocument();
  });

  it("says when the site is not there", async () => {
    open({ "GET /sites/3": refuse(404, "not_found"), "GET /sites/3/diagram": refuse(404, "not_found") });

    expect(await screen.findByRole("heading", { level: 1, name: "Not found" })).toBeInTheDocument();
    expect(screen.getByText("There is no site here: it may have been deleted.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All sites" })).toHaveAttribute("href", "#/");
    expect(pageRules()).toEqual([]);
  });
});
