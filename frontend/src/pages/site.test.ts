import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { TWO_PANELS, WITH_SOURCES } from "../lib/print/testing";
import { SITE_DETAIL, fakeApi, inCupboards, refuse, settle } from "../testing";
import Site from "./Site.svelte";

/** The Site page, at `tab`, over a fake API answering with `site`. */
async function open(site = SITE_DETAIL, tab: "panels" | "devices" | "equipment" | "settings" = "panels") {
  const fake = fakeApi({ "GET /sites/3": site });
  const page = render(Site, { api: fake.api, id: 3, tab });
  await screen.findByRole("heading", { name: site.name });
  return { ...fake, page };
}

const inspector = () => screen.getByRole("complementary", { name: "Selected" });

describe("Site drawing", () => {
  it("draws each panel's rows to scale, with every device's label from the API's values", async () => {
    const { calls } = await open();
    expect(calls[0]!.path).toBe("/sites/3");
    const tabs = within(screen.getByRole("navigation", { name: "Site pages" })).getAllByRole("link");
    expect(tabs.map((tab) => [tab.textContent, tab.getAttribute("href")])).toEqual([
      ["Panels", "#/sites/3"],
      ["Devices", "#/sites/3/devices"],
      ["Equipment", "#/sites/3/equipment"],
      ["Stickers", "#/sites/3/stickers"],
      ["Door map", "#/sites/3/map"],
      ["Diagram", "#/sites/3/diagram"],
      ["Settings", "#/sites/3/settings"],
    ]);
    expect(tabs.filter((tab) => tab.getAttribute("aria-current") === "page").map((tab) => tab.textContent)).toEqual(["Panels"]);

    const hall = screen.getByRole("region", { name: "Hall" });
    expect(within(hall).getByRole("button", { name: "Row 1 of Hall" })).toBeInTheDocument();
    const kitchen = within(hall).getByRole("button", { name: "1 Kitchen" });
    expect([kitchen.style.left, kitchen.style.width]).toEqual(["35mm", "17.5mm"]);
    expect((kitchen.querySelector(".bd") as HTMLElement).style.background).toBe("rgb(232, 163, 61)");
    expect(kitchen.textContent?.replace(/\s+/g, " ").trim()).toBe("1 Kitchen B16 · L1");
    expect(kitchen).toHaveClass("v");
    const rcd = within(hall).getByRole("button", { name: "RCD 1" });
    expect(rcd.querySelector(".dt")).toHaveTextContent("Protects 1, Hob");
    expect(within(hall).getByRole("button", { name: "Hob" }).querySelector(".bd")).toHaveTextContent("RCD 1");

    const strip = kitchen.parentElement!;
    expect([strip.style.width, strip.style.height]).toEqual(["210mm", "57mm"]);
    // Seven free modules on the top row after the RCD, the kitchen and the hob.
    expect(within(hall).getAllByRole("button", { name: /^Free module \d+ on row 1 of Hall$/ })).toHaveLength(7);
    const levers = hall.querySelectorAll(".brk")[1]!.querySelectorAll(".dv:not(.blank) i");
    // The RCBO's lever is blue; the main switch, in no group, has red ones.
    expect([...levers].map((lever) => (lever as HTMLElement).style.background)).toEqual([
      "rgb(31, 111, 209)",
      "rgb(200, 50, 45)",
      "rgb(200, 50, 45)",
    ]);

    const shed = screen.getByRole("region", { name: "Shed" });
    expect(within(shed).getByText("No rows yet.")).toBeInTheDocument();
    // Empty, it is still wide enough for its name and that line.
    expect(shed.style.width).toBe("50mm");
    expect(within(shed).getByRole("button", { name: "Panel Shed" })).toHaveAttribute("title", "Shed");
    // The Hall is backed up, off the battery's path: no warning.
    expect(screen.queryByText(/a second power source is behind/)).not.toBeInTheDocument();
    // The other tabs' parts are not on this one.
    expect(screen.queryByRole("region", { name: "Supply equipment" })).toBeNull();
    expect(screen.queryByRole("region", { name: "All devices" })).toBeNull();
  });

  it("selects a label, a row, a panel or a free module, and shows it in the inspector", async () => {
    await open();
    expect(inspector()).toHaveTextContent("Select a label, a row, a panel or a free module");

    const kitchen = screen.getByRole("button", { name: "1 Kitchen" });
    await fireEvent.click(kitchen);
    expect(kitchen).toHaveAttribute("aria-pressed", "true");
    expect(kitchen).toHaveClass("selected");
    expect(within(inspector()).getByRole("heading", { name: "1 Kitchen" })).toBeInTheDocument();
    const facts = within(inspector()).getAllByRole("definition").map((fact) => fact.textContent?.trim());
    expect(facts).toEqual(["Breaker", "Hall, row 1, module 3", "RCD 1", "L1, L3 in the site's terms"]);

    await fireEvent.click(screen.getByRole("button", { name: "Hob" }));
    expect(kitchen).toHaveAttribute("aria-pressed", "false");
    expect(within(inspector()).getByText("Hall, row 1, modules 4–5")).toBeInTheDocument();
    expect(within(inspector()).getAllByRole("definition").at(-1)).toHaveTextContent(/^3-phase$/);

    await fireEvent.click(screen.getByRole("button", { name: "RCD 1" }));
    expect(within(inspector()).getByText("No RCD")).toBeInTheDocument();
    expect(within(inspector()).getByText("1, Hob")).toBeInTheDocument();
    expect(within(inspector()).getByText("Backed up")).toBeInTheDocument();
    expect(within(inspector()).queryByText("Second power source")).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "3 Garden" }));
    expect(within(inspector()).getByText("Itself")).toBeInTheDocument();
    expect(within(inspector()).queryByText("Backed up")).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "Main switch" }));
    expect(within(inspector()).getByText("Not known")).toBeInTheDocument();

    const row = screen.getByRole("button", { name: "Row 2 of Hall" });
    await fireEvent.click(row);
    expect(row).toHaveAttribute("aria-pressed", "true");
    expect(within(inspector()).getByRole("heading", { name: "Row 2 of Hall" })).toBeInTheDocument();
    expect(within(inspector()).getByLabelText("Modules")).toHaveValue(8);
    expect(within(inspector()).getByLabelText("Label height (mm)")).toHaveValue(40);

    const panel = screen.getByRole("button", { name: "Panel Shed" });
    await fireEvent.click(panel);
    expect(panel).toHaveAttribute("aria-pressed", "true");
    expect(row).toHaveAttribute("aria-pressed", "false");
    expect(within(inspector()).getByRole("heading", { name: "Panel Shed" })).toBeInTheDocument();
    expect(within(inspector()).getByLabelText("Numbering")).toHaveValue("module");

    const slot = screen.getByRole("button", { name: "Free module 6 on row 1 of Hall" });
    await fireEvent.click(slot);
    expect(slot).toHaveAttribute("aria-pressed", "true");
    expect(within(inspector()).getByRole("heading", { name: "Free module 6" })).toBeInTheDocument();
    expect(inspector()).toHaveTextContent("On row 1 of Hall.");
  });

  it("marks each cupboard with a second power source behind it, without a banner over the drawing", async () => {
    await open(inCupboards(WITH_SOURCES, [["Meter cupboard", [1, 2]], ["Barn", [5]]]));
    expect(screen.queryByText(/a second power source is behind/)).not.toBeInTheDocument();
    const meter = screen.getByRole("button", { name: /^Meter cupboard/ });
    expect(meter).toHaveTextContent("Second power source");
    expect(screen.getByRole("button", { name: /^Barn/ })).not.toHaveTextContent("Second power source");
    await fireEvent.click(meter);
    expect(within(inspector()).getByRole("heading", { name: "Cupboard Meter cupboard" })).toBeInTheDocument();
  });

  it("draws a cupboard's panels together under its name, and warns of a label two of its devices show", async () => {
    const together = {
      ...inCupboards(TWO_PANELS, [["Meter cupboard", [1, 2]]]),
      // The Shed's lights typed "1" by hand, which the Hall's kitchen is by number.
      devices: TWO_PANELS.devices.map((d) => (d.id === 52 ? { ...d, label: "1", display_label: "1" } : d)),
    };
    await open(together);
    const cupboard = screen.getByRole("group", { name: "Cupboard Meter cupboard" });
    expect(within(cupboard).getByText("Meter cupboard")).toHaveClass("cn");
    expect(within(cupboard).getAllByRole("region").map((plate) => plate.getAttribute("aria-label"))).toEqual(["Hall", "Shed"]);
    expect(screen.getAllByText(/devices show the label/).map((warning) => warning.textContent)).toEqual([
      "Meter cupboard: 2 devices show the label “1” (in Hall and Shed), so its door map cannot tell them apart: give one of them another label.",
    ]);
    cleanup();
    // Each cupboard is drawn under its name, and labels may repeat across cupboards.
    await open(TWO_PANELS);
    expect(screen.getAllByRole("group", { name: /^Cupboard/ }).map((each) => each.getAttribute("aria-label"))).toEqual(["Cupboard Hall", "Cupboard Shed"]);
    expect(screen.queryByText(/devices show the label/)).toBeNull();
  });

  it("names the cupboard of a protecting RCD or supply another cupboard's label could mean", async () => {
    const fedNode = { ...TWO_PANELS, nodes: TWO_PANELS.nodes.map((node) => (node.id === 35 ? { ...node, supply_node_id: null, supply_device_id: 50 } : node)) };
    const { page } = await open(fedNode);
    await fireEvent.click(screen.getByRole("button", { name: "2 Lights" }));
    await settle();
    const facts = within(inspector()).getAllByRole("definition").map((d) => d.textContent?.trim());
    expect(facts).toContain("Hall · RCD 1");
    await page.rerender({ tab: "equipment" });
    expect(within(screen.getByRole("region", { name: "Supply equipment" })).getByText(/connected into Shed · RCD 1/)).toBeInTheDocument();
  });

  it("says when a site is empty", async () => {
    const { page } = await open({ ...SITE_DETAIL, panels: [], devices: [], nodes: [] });
    expect(screen.getByText("No panels yet.")).toBeInTheDocument();
    await page.rerender({ tab: "equipment" });
    expect(screen.getByText(/^None yet: add the grid connection/)).toBeInTheDocument();
  });

  it("says when the site is not there", async () => {
    render(Site, { api: fakeApi({ "GET /sites/9": refuse(404, "not_found") }).api, id: 9 });

    expect(await screen.findByRole("heading", { level: 1, name: "Not found" })).toBeInTheDocument();
    expect(screen.getByText("There is no site here: it may have been deleted.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All sites" })).toHaveAttribute("href", "#/");
  });
});

describe("Site links", () => {
  /** The Site page with the address's `select` value, once the site is shown. */
  async function openSelecting(select: string) {
    const fake = fakeApi({ "GET /sites/3": SITE_DETAIL, "POST /sites/3/undo": [] });
    const view = render(Site, { api: fake.api, id: 3, select });
    await screen.findByRole("heading", { name: SITE_DETAIL.name });
    return { ...fake, ...view };
  }

  it("opens with the device the address names selected, and hands the inspector the focus", async () => {
    await openSelecting("device:21");

    const heading = await within(inspector()).findByRole("heading", { name: "1 Kitchen" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole("button", { name: "1 Kitchen" })).toHaveAttribute("aria-pressed", "true");
  });

  it("selects supply equipment, a row or a panel the same way", async () => {
    const { rerender, calls } = await openSelecting("node:31");
    expect(await within(inspector()).findByRole("heading", { name: /Box/ })).toBeInTheDocument();

    await rerender({ select: "row:11" });
    expect(await screen.findByRole("heading", { name: "Row 2 of Hall" })).toBeInTheDocument();
    await rerender({ select: "panel:2" });
    expect(await screen.findByRole("heading", { name: "Panel Shed" })).toBeInTheDocument();
    expect(calls.filter((call) => call.path === "/sites/3")).toHaveLength(1);
  });

  it("selects nothing for a record the site does not hold, or an address it cannot read", async () => {
    for (const [select, said] of [
      ["device:99", "The device that link names is not in this site any more."],
      ["node:20", "The supply equipment that link names is not in this site any more."],
      ["slot:10", ""],
      ["device:", ""],
      ["device", ""],
    ] as const) {
      const { unmount } = await openSelecting(select);
      expect(inspector()).toHaveTextContent("Select a label, a row, a panel or a free module");
      // Nothing selected, so nothing hands the inspector the focus.
      expect(document.activeElement).toBe(document.body);
      expect(screen.getByRole("status").textContent).toBe(said);
      unmount();
    }
  });

  it("lets go of what an earlier address selected when the next names something not there", async () => {
    const { rerender } = await openSelecting("device:21");
    await within(inspector()).findByRole("heading", { name: "1 Kitchen" });
    await rerender({ select: "device:99" });
    await waitFor(() => expect(inspector()).toHaveTextContent("Select a label"));
  });

  it("keeps the address naming what is selected", async () => {
    location.hash = "#/sites/3?select=device:21";
    await openSelecting("device:21");
    await within(inspector()).findByRole("heading", { name: "1 Kitchen" });
    await fireEvent.click(screen.getByRole("button", { name: "Hob" }));
    await waitFor(() => expect(location.hash).toBe("#/sites/3?select=device:22"));
    await fireEvent.click(screen.getByRole("button", { name: "Row 2 of Hall" }));
    await waitFor(() => expect(location.hash).toBe("#/sites/3?select=row:11"));
    await fireEvent.click(screen.getAllByRole("button", { name: /^Free module/ })[0]!);
    await waitFor(() => expect(location.hash).toBe("#/sites/3"));
    location.hash = "";
  });

  it("keeps a later selection when the site is fetched again", async () => {
    const { calls } = await openSelecting("device:21");
    await within(inspector()).findByRole("heading", { name: "1 Kitchen" });

    await fireEvent.click(screen.getByRole("button", { name: "Hob" }));
    await fireEvent.click(screen.getByRole("button", { name: /^Undo/ }));
    await settle();
    expect(calls.filter((call) => call.path === "/sites/3")).toHaveLength(2);
    expect(within(inspector()).getByRole("heading", { name: "Hob" })).toBeInTheDocument();
  });
});
