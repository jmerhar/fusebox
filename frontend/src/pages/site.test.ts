import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { SITE_DETAIL, fakeApi, refuse } from "../testing";
import Site from "./Site.svelte";

/** The Site page over a fake API answering with `site`. */
async function open(site = SITE_DETAIL) {
  const fake = fakeApi({ "GET /sites/3": site });
  render(Site, { api: fake.api, id: 3 });
  await screen.findByRole("heading", { name: site.name });
  return fake;
}

const inspector = () => screen.getByRole("complementary", { name: "Selected" });

describe("Site drawing", () => {
  it("draws each panel's rows to scale, with every device's label from the API's values", async () => {
    const { calls } = await open();
    expect(calls[0]!.path).toBe("/sites/3");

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
    expect(screen.getByText(/^Hall: a second power source is behind this panel/)).toBeInTheDocument();
    expect(screen.queryByText(/^Shed: a second power source/)).not.toBeInTheDocument();
    expect(screen.getByText("Box")).toBeInTheDocument();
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
    expect(within(inspector()).getByText("3-phase")).toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "RCD 1" }));
    expect(within(inspector()).getByText("No RCD")).toBeInTheDocument();
    expect(within(inspector()).getByText("1, Hob")).toBeInTheDocument();
    expect(within(inspector()).getByText("Backed up")).toBeInTheDocument();
    expect(within(inspector()).getByText("Second power source behind it")).toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "3 Garden" }));
    expect(within(inspector()).getByText("Itself")).toBeInTheDocument();
    expect(within(inspector()).queryByText("Backed up")).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "Main switch" }));
    expect(within(inspector()).getByText("Not known")).toBeInTheDocument();

    const row = screen.getByRole("button", { name: "Row 2 of Hall" });
    await fireEvent.click(row);
    expect(row).toHaveAttribute("aria-pressed", "true");
    expect(within(inspector()).getByRole("heading", { name: "Row 2 of Hall" })).toBeInTheDocument();
    expect(inspector()).toHaveTextContent("8 modules, labels 40 mm high.");

    const panel = screen.getByRole("button", { name: "Panel Shed" });
    await fireEvent.click(panel);
    expect(panel).toHaveAttribute("aria-pressed", "true");
    expect(row).toHaveAttribute("aria-pressed", "false");
    expect(inspector()).toHaveTextContent("0 rows, modules 17.5 mm wide.");
    await fireEvent.click(screen.getByRole("button", { name: "Panel Hall" }));
    expect(inspector()).toHaveTextContent("2 rows");

    const slot = screen.getByRole("button", { name: "Free module 6 on row 1 of Hall" });
    await fireEvent.click(slot);
    expect(slot).toHaveAttribute("aria-pressed", "true");
    expect(within(inspector()).getByRole("heading", { name: "Free module 6" })).toBeInTheDocument();
    expect(inspector()).toHaveTextContent("On row 1 of Hall.");
  });

  it("says a panel of one row has one row", async () => {
    const [hall] = SITE_DETAIL.panels;
    await open({ ...SITE_DETAIL, panels: [{ ...hall!, rows: hall!.rows.slice(0, 1) }], devices: SITE_DETAIL.devices.slice(0, 3) });
    await fireEvent.click(screen.getByRole("button", { name: "Panel Hall" }));
    expect(inspector()).toHaveTextContent("1 row, modules");
  });

  it("says when a site is empty", async () => {
    await open({ ...SITE_DETAIL, panels: [], devices: [], nodes: [] });
    expect(screen.getByText("No panels yet.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Supply" })).not.toBeInTheDocument();
  });

  it("says when the site is not there", async () => {
    render(Site, { api: fakeApi({ "GET /sites/9": refuse(404, "not_found") }).api, id: 9 });

    expect(await screen.findByRole("alert")).toHaveTextContent("That is no longer here.");
    expect(screen.getByRole("link", { name: "All sites" })).toHaveAttribute("href", "#/");
  });
});
