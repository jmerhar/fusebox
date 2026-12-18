import { render, screen, within } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { SITE_DETAIL, fakeApi, refuse } from "../testing";
import Site from "./Site.svelte";

describe("Site", () => {
  it("outlines the site's panels, rows and devices with their derived labels, colours and phases", async () => {
    const { calls, api } = fakeApi({ "GET /sites/3": SITE_DETAIL });
    render(Site, { api, id: 3 });

    expect(await screen.findByRole("heading", { name: "Farmhouse" })).toBeInTheDocument();
    expect(calls[0]!.path).toBe("/sites/3");
    expect(screen.getByText("Phases L1, L2, L3")).toBeInTheDocument();

    const hall = screen.getByRole("region", { name: "Hall" });
    expect(within(hall).getByText(/A second power source is behind this panel/)).toBeInTheDocument();
    expect(within(hall).getByRole("heading", { name: "Row 1 12 modules" })).toBeInTheDocument();
    const items = within(hall).getAllByRole("listitem");
    expect(items.map((item) => item.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "RCD 1 RCD · 40 A 3-phase",
      "1 Kitchen · Breaker · B16 L3",
      "Hob Breaker",
      "Nothing on this row yet.",
    ]);
    const band = items[1]!.querySelector(".band") as HTMLElement;
    expect(band.style.background).toBe("rgb(232, 163, 61)");
    expect((items[2]!.querySelector(".band") as HTMLElement).style.background).toBe("rgb(232, 163, 61)");

    const shed = screen.getByRole("region", { name: "Shed" });
    expect(within(shed).getByText("No rows yet.")).toBeInTheDocument();
    expect(within(shed).queryByText(/second power source/)).not.toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "Supply" })).toBeInTheDocument();
    expect(screen.getByText("Grid connection")).toBeInTheDocument();
    expect(screen.getByText("Box")).toBeInTheDocument();
    expect(screen.getByText("Backup unit")).toBeInTheDocument();
  });

  it("shows a device outside any group without a colour", async () => {
    const lone = { ...SITE_DETAIL.devices[1]!, group: "none" as const, group_colour: null };
    render(Site, { api: fakeApi({ "GET /sites/3": { ...SITE_DETAIL, devices: [lone] } }).api, id: 3 });

    await screen.findByRole("heading", { name: "Farmhouse" });
    expect((document.querySelector(".band") as HTMLElement).style.background).toBe("transparent");
  });

  it("says when a site is empty", async () => {
    render(Site, { api: fakeApi({ "GET /sites/3": { ...SITE_DETAIL, panels: [], devices: [], nodes: [] } }).api, id: 3 });

    expect(await screen.findByText("No panels yet.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Supply" })).not.toBeInTheDocument();
  });

  it("says when the site is not there", async () => {
    render(Site, { api: fakeApi({ "GET /sites/9": refuse(404, "not_found") }).api, id: 9 });

    expect(await screen.findByRole("alert")).toHaveTextContent("That is no longer here.");
    expect(screen.getByRole("link", { name: "All sites" })).toHaveAttribute("href", "#/");
  });
});
