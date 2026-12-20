import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import type { Device, SiteDetail } from "../lib/api";
import Site from "../pages/Site.svelte";
import { TWO_PANELS } from "../lib/print/testing";
import { SITE_DETAIL, fakeApi, refuse, settle } from "../testing";

/** The Site page's devices tab over a fake API whose site a write can change. */
async function open(site: SiteDetail = SITE_DETAIL) {
  const state = { site };
  const fake = fakeApi({
    "GET /sites/3": () => state.site,
    "PUT /devices/21": (body: unknown) => {
      const fields = body as Partial<Device>;
      if (fields.rating === "X") return refuse(422, "invalid");
      state.site = { ...state.site, devices: state.site.devices.map((d) => (d.id === 21 ? { ...d, ...fields } : d)) };
      return state.site.devices[1];
    },
    "PUT /devices/22": (body: unknown) => body,
  });
  const page = render(Site, { api: fake.api, id: 3, tab: "devices" });
  await screen.findByRole("heading", { name: "Farmhouse" });
  const writes = () => fake.calls.filter((call) => call.method !== "GET");
  return { ...fake, writes, page };
}

const table = () => screen.getByRole("table");
/** The table's rows of devices, without its head and the cupboards' names. */
const deviceRows = () => within(table()).getAllByRole("row").filter((row) => within(row).queryAllByRole("cell").length > 0);
const rowOf = (name: string) => screen.getByRole("link", { name: `Edit ${name} in the drawing` }).closest("tr")!;

describe("Circuit table", () => {
  it("lists every device in rail order with the API's protection, colours and phases", async () => {
    await open();
    // The cells holding a control: their text is the control's options.
    const any = expect.any(String);
    const rows = deviceRows();
    expect(table().querySelector("tr.group")).toBeNull();
    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent?.replace(/\s+/g, " ").trim()))).toEqual([
      ["RCD 1", "Hall, row 1", "", "", any, "", any, "Heads its group", any, "3-phase"],
      ["1", "Hall, row 1", "", "", any, "", any, "RCD 1", any, "L3"],
      ["Hob", "Hall, row 1", "", "", any, "", any, "RCD 1", any, "3-phase"],
      ["3", "Hall, row 2", "", "", any, "", any, "Itself", any, "L2"],
      ["Main switch", "Hall, row 2", "", "", any, "", any, "No RCD", any, "–"],
    ]);
    expect(screen.getByLabelText("Name of 1 Kitchen")).toHaveValue("Kitchen");
    expect(screen.getByLabelText("Details of Hob")).toHaveValue("Induction");
    expect(screen.getByLabelText("Kind of 3 Garden")).toHaveValue("rcbo");
    expect(screen.getByLabelText("Rating of 1 Kitchen")).toHaveValue("B16");
    expect(screen.getByLabelText("Phase of 1 Kitchen")).toHaveValue("L1");
    // A device without a phase of its own says what it takes from its supply.
    expect(within(screen.getByLabelText("Phase of 3 Garden")).getAllByRole("option")[0]).toHaveTextContent("L2 (supply)");
    expect(within(screen.getByLabelText("Phase of Main switch")).getAllByRole("option")[0]).toHaveTextContent(/^From its supply$/);
    expect((rowOf("1 Kitchen").querySelector(".swatch") as HTMLElement).style.background).toBe("rgb(232, 163, 61)");
    expect((rowOf("Main switch").querySelector(".swatch") as HTMLElement).style.background).toBe("transparent");
    expect(within(rowOf("1 Kitchen")).getAllByRole("cell")[2]).toHaveAttribute("data-label", "Name");
  });

  it("groups devices under their cupboards, naming only a supply or protector in another cupboard", async () => {
    await open(TWO_PANELS);
    expect([...table().querySelectorAll("tr.group th")].map((cell) => cell.textContent)).toEqual(["Hall", "Shed"]);
    expect(deviceRows().map((row) => within(row).getAllByRole("cell")[0]!.textContent?.trim())).toEqual([
      "RCD 1",
      "1",
      "Hob",
      "3",
      "Main switch",
      "RCD 1",
      "1",
      "2",
      "3",
    ]);
    // The Shed's 2 Lights is behind the Hall's RCD 1, its 1 Bench behind its own.
    const lights = rowOf("Shed · 2 Lights");
    expect(within(lights).getAllByRole("cell")[7]).toHaveTextContent("Hall · RCD 1");
    expect(within(lights).getByRole("button", { name: /^Supply of Shed · 2 Lights/ })).toHaveTextContent("Nothing");
    const bench = rowOf("Shed · 1 Bench");
    expect(within(bench).getAllByRole("cell")[7]).toHaveTextContent(/^RCD 1$/);
    const fed = { ...TWO_PANELS, devices: TWO_PANELS.devices.map((d) => (d.id === 52 ? { ...d, supply_device_id: 20 } : d)) };
    cleanup();
    await open(fed);
    expect(within(rowOf("Shed · 2 Lights")).getByRole("button", { name: /^Supply of Shed · 2 Lights/ })).toHaveTextContent("Hall · RCD 1");
  });

  it("saves a cell the moment it changes, and puts a refused one back", async () => {
    const { writes } = await open();
    const name = screen.getByLabelText("Name of 1 Kitchen");
    await fireEvent.input(name, { target: { value: "Cooker" } });
    await fireEvent.change(name);
    await settle();
    expect(writes()[0]).toMatchObject({ method: "PUT", path: "/devices/21", body: { name: "Cooker", rating: "B16", supply_device_id: 20 } });
    expect(await screen.findByLabelText("Name of 1 Cooker")).toHaveValue("Cooker");
    expect(screen.getByRole("link", { name: "Edit 1 Cooker in the drawing" })).toBeInTheDocument();

    const details = screen.getByLabelText("Details of 1 Cooker");
    await fireEvent.input(details, { target: { value: "Oven" } });
    await fireEvent.change(details);
    await settle();
    await fireEvent.change(screen.getByLabelText("Kind of 1 Cooker"), { target: { value: "rcbo" } });
    await settle();
    await fireEvent.change(screen.getByLabelText("Phase of 1 Cooker"), { target: { value: "" } });
    await settle();
    await fireEvent.change(screen.getByLabelText("Phase of Hob"), { target: { value: "L2" } });
    await settle();
    expect(writes().slice(1).map((write) => [write.path, write.body])).toEqual([
      ["/devices/21", expect.objectContaining({ details: "Oven" })],
      ["/devices/21", expect.objectContaining({ kind: "rcbo" })],
      ["/devices/21", expect.objectContaining({ phase: null })],
      ["/devices/22", expect.objectContaining({ phase: "L2", label: "Hob" })],
    ]);

    const rating = screen.getByLabelText("Rating of 1 Cooker");
    await fireEvent.input(rating, { target: { value: "X" } });
    await fireEvent.change(rating);
    await settle();
    expect(await screen.findByRole("alert")).toHaveTextContent("Some of that is not valid.");
    await waitFor(() => expect(rating).toHaveValue("B16"));
  });

  it("puts a refused cell back to what the change before it saved", async () => {
    await open();
    const rating = screen.getByLabelText("Rating of 1 Kitchen");
    void fireEvent.input(rating, { target: { value: "B20" } });
    void fireEvent.change(rating);
    void fireEvent.input(rating, { target: { value: "X" } });
    void fireEvent.change(rating);
    await settle();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Some of that is not valid."));
    await waitFor(() => expect(rating).toHaveValue("B20"));
  });

  it("opens a device in the drawing from its number, and marks the row of the one selected there", async () => {
    const { page } = await open();
    expect(screen.queryByRole("complementary", { name: "Selected" })).toBeNull();
    const edit = screen.getByRole("link", { name: "Edit 1 Kitchen in the drawing" });
    expect(edit).toHaveAttribute("href", "#/sites/3");
    await fireEvent.click(edit);
    await settle();
    expect(rowOf("1 Kitchen")).toHaveAttribute("aria-current", "true");
    expect(rowOf("1 Kitchen")).toHaveClass("selected");

    // The panels tab, which App shows at that address, has it selected, and its inspector takes
    // the focus; selecting there marks the table's row and lets go of the other.
    await page.rerender({ tab: "panels" });
    expect(screen.getByRole("button", { name: "1 Kitchen" })).toHaveAttribute("aria-pressed", "true");
    const inspector = screen.getByRole("complementary", { name: "Selected" });
    await waitFor(() => expect(document.activeElement).toBe(within(inspector).getByRole("heading", { name: "1 Kitchen" })));
    await fireEvent.click(screen.getByRole("button", { name: "Hob" }));
    await settle();
    await page.rerender({ tab: "devices" });
    expect(rowOf("Hob")).toHaveAttribute("aria-current", "true");
    expect(rowOf("1 Kitchen")).not.toHaveAttribute("aria-current");
  });

  it("numbers a device without a label with a dash", async () => {
    const unnamed = { ...SITE_DETAIL.devices[4]!, name: "", display_label: "" };
    await open({ ...SITE_DETAIL, devices: [unnamed] });
    expect(screen.getByRole("link", { name: "Edit Isolator in the drawing" })).toHaveTextContent("–");
  });

  it("says when there are no devices", async () => {
    await open({ ...SITE_DETAIL, devices: [] });
    expect(screen.getByText("No devices yet: add one on the Panels tab, at a free module in the drawing.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
