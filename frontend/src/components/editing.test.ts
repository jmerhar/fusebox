import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { Device, SiteDetail } from "../lib/api";
import Site from "../pages/Site.svelte";
import { type Answer, SITE_DETAIL, change, cupboard, device, fakeApi, inCupboards, refuse, settle } from "../testing";

/** An answer saying there is a change to undo, so Undo shows. */
const UNDOABLE = [change({ id: 1, batch: "b1", entity: "panel", action: "create", after: { name: "Loft" } })];

/**
 * The Site page, on its panels tab, over a fake API whose site is `state.site`: a write's answer can change it, and
 * the page fetches it again after every change, as it does from the real API.
 */
async function open(
  answers: (state: { site: SiteDetail }) => Record<string, Answer>,
  confirmDelete = vi.fn(() => true),
  initial = SITE_DETAIL,
) {
  const state = { site: initial };
  const fake = fakeApi({ "GET /sites/3": () => state.site, ...answers(state) });
  const page = render(Site, { api: fake.api, id: 3, confirmDelete });
  await screen.findByRole("heading", { name: "Farmhouse" });
  const writes = () => fake.calls.filter((call) => call.method !== "GET");
  const fetches = () => fake.calls.filter((call) => call.method === "GET" && call.path === "/sites/3").length;
  /** Show another of the editor's tabs, keeping the editor. */
  const show = (tab: "panels" | "devices" | "equipment" | "settings") => page.rerender({ tab });
  return { ...fake, state, writes, fetches, confirmDelete, show };
}

/** `site` with the device `id` changed by `fields`. */
const changed = (site: SiteDetail, id: number, fields: Partial<Device>): SiteDetail => ({
  ...site,
  devices: site.devices.map((each) => (each.id === id ? { ...each, ...fields } : each)),
});

const inspector = () => screen.getByRole("complementary", { name: "Selected" });
const field = (name: string) => within(inspector()).getByLabelText(name) as HTMLInputElement;

/** Type `value` into a field and leave it, which saves it. */
async function enter(name: string, value: string): Promise<void> {
  const input = field(name);
  await fireEvent.input(input, { target: { value } });
  await fireEvent.change(input);
  await settle();
}

describe("Editing a device", () => {
  it("saves each field the moment it changes, as the whole record, and shows the API's answer", async () => {
    const { writes, fetches } = await open((state) => ({
      "PUT /devices/21": (body: unknown) => {
        state.site = changed(state.site, 21, body as Partial<Device>);
        return state.site.devices[1];
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();

    await enter("Name", "Cooker");
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: "PUT", path: "/devices/21" });
    expect(writes()[0]!.body).toEqual({
      row_id: 10, position: 2, span: 1, kind: "breaker", poles: 1, rating: "B16", sensitivity_ma: null, rcd_type: null,
      make_model: "", label: null, name: "Cooker", details: "", phase: "L1", colour: null, spd_type: null, spd_config: null,
      spd_signalling: false, supply_device_id: 20, supply_node_id: null, supply_phase_map: null,
    });
    expect(fetches()).toBe(2);
    expect(await screen.findByRole("button", { name: "1 Cooker" })).toHaveAttribute("aria-pressed", "true");

    await enter("Label", "K1");
    expect(writes()[1]!.body).toMatchObject({ label: "K1" });
    await enter("Label", "");
    expect(writes()[2]!.body).toMatchObject({ label: null });
    await enter("Rating", "B20");
    await enter("Details", "Hob and oven");
    await enter("Make and model", "Hager MBN116");
    await fireEvent.change(field("Poles"), { target: { value: "2" } });
    await settle();
    await fireEvent.change(field("Phase"), { target: { value: "" } });
    await settle();
    expect(writes().slice(3).map((write) => write.body)).toEqual([
      expect.objectContaining({ rating: "B20" }),
      expect.objectContaining({ details: "Hob and oven" }),
      expect.objectContaining({ make_model: "Hager MBN116" }),
      expect.objectContaining({ poles: 2 }),
      expect.objectContaining({ phase: null }),
    ]);
    expect(within(inspector()).getByText("Left blank, the label shows the number its cupboard gives it.")).toBeInTheDocument();
  });

  it("shows what the API stored, when it tidied what was typed", async () => {
    const { show } = await open((state) => ({
      "PUT /devices/21": (body: unknown) => {
        const fields = body as Device;
        const tidied = { ...fields, name: fields.name.trim(), label: fields.label?.trim() || null };
        state.site = changed(state.site, 21, tidied);
        return state.site.devices[1];
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    // Stored as the site already holds them, so nothing else would put the fields right.
    await enter("Name", "Kitchen  ");
    await waitFor(() => expect(field("Name").value).toBe("Kitchen"));
    await enter("Label", "   ");
    await waitFor(() => expect(field("Label").value).toBe(""));
    await show("devices");
    expect(screen.getByLabelText("Name of 1 Kitchen")).toHaveValue("Kitchen");
  });

  it("drops the fields a new kind does not take, and shows the ones it does", async () => {
    const { writes } = await open((state) => ({
      "PUT /devices/20": (body: unknown) => {
        state.site = changed(state.site, 20, body as Partial<Device>);
        return state.site.devices[0];
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "RCD 1" }));
    await settle();
    expect(field("Sensitivity (mA)").value).toBe("30");
    expect(field("RCD type").value).toBe("A");
    expect(field("The palette's colour").checked).toBe(true);
    expect(field("Colour")).toBeDisabled();
    expect(field("Colour").value).toBe("#e8a33d");

    await enter("Sensitivity (mA)", "");
    expect(writes()[0]!.body).toMatchObject({ sensitivity_ma: null });
    await enter("Sensitivity (mA)", "100");
    expect(writes()[1]!.body).toMatchObject({ sensitivity_ma: 100 });
    await fireEvent.change(field("RCD type"), { target: { value: "" } });
    await settle();
    expect(writes()[2]!.body).toMatchObject({ rcd_type: null });
    await fireEvent.click(field("The palette's colour"));
    await settle();
    expect(writes()[3]!.body).toMatchObject({ colour: "#e8a33d" });
    await waitFor(() => expect(field("Colour")).toBeEnabled());
    await fireEvent.change(field("Colour"), { target: { value: "#123456" } });
    await settle();
    expect(writes()[4]!.body).toMatchObject({ colour: "#123456" });
    await fireEvent.click(field("The palette's colour"));
    await settle();
    expect(writes()[5]!.body).toMatchObject({ colour: null });

    await fireEvent.change(field("Kind"), { target: { value: "spd" } });
    await settle();
    expect(writes()[6]!.body).toMatchObject({ kind: "spd", sensitivity_ma: null, rcd_type: null, colour: null });
    expect(await within(inspector()).findByLabelText("Configuration")).toBeInTheDocument();
    expect(within(inspector()).queryByLabelText("Sensitivity (mA)")).not.toBeInTheDocument();
    await fireEvent.change(field("Type"), { target: { value: "1+2" } });
    await settle();
    await fireEvent.change(field("Configuration"), { target: { value: "3+1" } });
    await settle();
    await fireEvent.click(field("A remote signalling contact"));
    await settle();
    expect(writes().slice(7).map((write) => write.body)).toEqual([
      expect.objectContaining({ spd_type: "1+2" }),
      expect.objectContaining({ spd_config: "3+1" }),
      expect.objectContaining({ spd_signalling: true }),
    ]);
  });

  it("starts a group's own colour from the one it shows", async () => {
    const rcbo = SITE_DETAIL.devices[3]!;
    const { writes } = await open(() => ({ "PUT /devices/23": rcbo }));
    await fireEvent.click(screen.getByRole("button", { name: "3 Garden" }));
    await settle();
    await fireEvent.click(field("The palette's colour"));
    await settle();
    expect(writes()[0]!.body).toMatchObject({ colour: "#5b6770" });
  });

  it("moves, resizes and re-rows a device by its stored place, and says why the API refused", async () => {
    const { writes } = await open((state) => ({
      "PUT /devices/22": (body: unknown) => {
        const fields = body as Partial<Device>;
        if (fields.position === 1) return refuse(422, "device_overlap");
        state.site = changed(state.site, 22, fields);
        return state.site.devices[2];
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "Hob" }));
    await settle();
    const button = (name: string) => within(inspector()).getByRole("button", { name });

    await fireEvent.click(button("Move right"));
    await settle();
    expect(writes()[0]!.body).toMatchObject({ position: 4, span: 2, row_id: 10 });
    await waitFor(() => expect(field("First module").value).toBe("5"));
    await fireEvent.click(button("Move left"));
    await settle();
    expect(writes()[1]!.body).toMatchObject({ position: 3 });
    await waitFor(() => expect(field("First module").value).toBe("4"));
    await fireEvent.click(button("Narrower"));
    await settle();
    expect(writes()[2]!.body).toMatchObject({ span: 1 });
    await waitFor(() => expect(field("Modules wide").value).toBe("1"));
    expect(button("Narrower")).toHaveAttribute("aria-disabled", "true");
    await fireEvent.click(button("Wider"));
    await settle();
    expect(writes()[3]!.body).toMatchObject({ span: 2 });
    await fireEvent.change(field("Row"), { target: { value: "11" } });
    await settle();
    expect(writes()[4]!.body).toMatchObject({ row_id: 11 });
    await fireEvent.change(field("Row"), { target: { value: "10" } });
    await settle();
    await enter("Modules wide", "3");
    expect(writes()[6]!.body).toMatchObject({ span: 3 });

    // Refused: the page says why, and the field goes back to where the device is.
    await enter("First module", "2");
    expect(writes()[7]!.body).toMatchObject({ position: 1 });
    expect(await screen.findByRole("alert")).toHaveTextContent("That would overlap another device on the row.");
    await waitFor(() => expect(field("First module").value).toBe("4"));
    expect(screen.getByRole("button", { name: "Hob" })).toHaveAttribute("aria-pressed", "true");

    // The next change clears the message.
    await fireEvent.click(button("Move right"));
    await settle();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("cannot move a device past either end of its rail", async () => {
    await open(() => ({}), undefined, changed(SITE_DETAIL, 24, { position: 6 }));
    await fireEvent.click(screen.getByRole("button", { name: "RCD 1" }));
    await settle();
    expect(within(inspector()).getByRole("button", { name: "Move left" })).toHaveAttribute("aria-disabled", "true");
    expect(within(inspector()).getByRole("button", { name: "Narrower" })).toHaveAttribute("aria-disabled", "false");
    await fireEvent.click(screen.getByRole("button", { name: "Main switch" }));
    await settle();
    expect(within(inspector()).getByRole("button", { name: "Move right" })).toHaveAttribute("aria-disabled", "true");
    expect(within(inspector()).getByRole("button", { name: "Wider" })).toHaveAttribute("aria-disabled", "true");
    expect(within(inspector()).getByRole("button", { name: "Move left" })).toHaveAttribute("aria-disabled", "false");
  });

  it("puts a refused checkbox back as it was", async () => {
    const { writes } = await open(() => ({ "PUT /devices/20": refuse(422, "field_not_for_kind") }));
    await fireEvent.click(screen.getByRole("button", { name: "RCD 1" }));
    await settle();
    await fireEvent.click(field("The palette's colour"));
    await settle();
    expect(writes()).toHaveLength(1);
    expect(await screen.findByRole("alert")).toHaveTextContent("That kind of device does not take some of those details.");
    await waitFor(() => expect(field("The palette's colour").checked).toBe(true));
  });

  it("removes a device, and lets go of the selection", async () => {
    const { writes } = await open((state) => ({
      "DELETE /devices/21": () => {
        state.site = { ...state.site, devices: state.site.devices.filter((each) => each.id !== 21) };
        return undefined;
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the device" }));
    await settle();
    expect(writes()).toEqual([{ method: "DELETE", path: "/devices/21", body: undefined }]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "1 Kitchen" })).not.toBeInTheDocument());
    expect(inspector()).toHaveTextContent("Select a label");
    expect(document.activeElement).toBe(inspector());
  });

  it("asks before removing a device that feeds others, and says what was left without a supply", async () => {
    const confirmDelete = vi.fn(() => false);
    const { writes } = await open(
      (state) => ({
        "DELETE /devices/20": () => {
          state.site = {
            ...state.site,
            devices: state.site.devices.filter((each) => each.id !== 20).map((each) => (each.supply_device_id === 20 ? { ...each, supply_device_id: null, protecting_device_id: null, group: null, group_colour: null } : each)),
          };
          return undefined;
        },
      }),
      confirmDelete,
    );
    await fireEvent.click(screen.getByRole("button", { name: "RCD 1" }));
    await settle();
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the device" }));
    expect(confirmDelete).toHaveBeenCalledWith("Delete RCD 1? 1 Kitchen and Hob will be left without a supply.");
    expect(writes()).toEqual([]);

    confirmDelete.mockReturnValue(true);
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the device" }));
    await settle();
    expect(writes()).toEqual([{ method: "DELETE", path: "/devices/20", body: undefined }]);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Deleted RCD 1. 1 Kitchen and Hob have no supply now."));
  });

  it("says which labels a change renumbered, so their stickers can be printed again", async () => {
    await open((state) => ({
      "DELETE /devices/21": () => {
        state.site = {
          ...state.site,
          devices: state.site.devices
            .filter((each) => each.id !== 21)
            .map((each) => (each.id === 22 ? { ...each, number: "1" } : each.id === 23 ? { ...each, number: "2", display_label: "2" } : each)),
        };
        return undefined;
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the device" }));
    await settle();
    // The hob shows a label of its own, so only the garden's sticker changed.
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Deleted 1 Kitchen. 1 label was renumbered (3 → 2); print them again for the board."),
    );
  });

  it("stops saying why a change was refused once something else is selected", async () => {
    await open(() => ({ "PUT /devices/21": refuse(422, "device_overlap") }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    await enter("Name", "Cooker");
    expect(await screen.findByRole("alert")).toHaveTextContent("That would overlap another device");
    await fireEvent.click(screen.getByRole("button", { name: "Hob" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("sends each write from the revision the site was last fetched at", async () => {
    const { urls } = await open((state) => ({
      "PUT /devices/21": (body: unknown) => {
        state.site = { ...changed(state.site, 21, body as Partial<Device>), revision: state.site.revision + 1 };
        return state.site.devices[1];
      },
      "DELETE /devices/21": () => {
        state.site = { ...state.site, devices: state.site.devices.filter((each) => each.id !== 21), revision: state.site.revision + 1 };
        return undefined;
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    // Both changes are asked for before the first is answered; the second goes from the revision
    // the first left.
    void fireEvent.input(field("Name"), { target: { value: "Cooker" } });
    void fireEvent.change(field("Name"));
    void fireEvent.input(field("Rating"), { target: { value: "B20" } });
    void fireEvent.change(field("Rating"));
    await settle();
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the device" }));
    await settle();
    expect(urls.filter((url) => url.includes("/devices/"))).toEqual([
      "/api/devices/21?revision=4",
      "/api/devices/21?revision=5",
      "/api/devices/21?revision=6",
    ]);
  });

  it("leaves the focus on the button of a removal that was refused", async () => {
    await open(() => ({ "DELETE /devices/21": refuse(409, "site_changed") }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    const remove = within(inspector()).getByRole("button", { name: "Delete the device" });
    remove.focus();
    await fireEvent.click(remove);
    await settle();
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed this site meanwhile");
    expect(document.activeElement).toBe(remove);
  });

  it("fetches the site again when what it changes is gone, or the site moved on", async () => {
    const { writes, fetches } = await open(() => ({ "PUT /devices/21": refuse(404, "not_found") }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    await enter("Name", "Cooker");
    expect(await screen.findByRole("alert")).toHaveTextContent("That is no longer here.");
    expect(writes()).toHaveLength(1);
    expect(fetches()).toBe(2);
  });

  it("says a device deleted elsewhere is gone when a field of it is changed, and shows nothing for it", async () => {
    for (const [kind, name, path, field] of [
      ["device", "1 Kitchen", "/devices/21", "Name"],
      ["row", "Row 1 of Hall", "/rows/10", "Modules"],
      ["panel", "Panel Hall", "/panels/1", "Module width (mm)"],
      ["node", "Box", "/nodes/31", "Name"],
    ] as const) {
      const { show } = await open((state) => ({
        [`PUT ${path}`]: () => {
          state.site = {
            ...state.site,
            devices: state.site.devices.map((each) => (kind === "node" ? { ...each, supply_node_id: null } : each)).filter(
              (each) => !(kind === "device" && each.id === 21) && !(kind === "row" && each.row_id === 10) && !(kind === "panel" && each.row_id <= 11),
            ),
            // What it fed loses its supply, as the API cuts it.
            nodes: kind === "node" ? state.site.nodes.filter((each) => each.id !== 31).map((each) => ({ ...each, supply_node_id: null })) : state.site.nodes,
            panels: state.site.panels
              .filter((panel) => kind !== "panel" || panel.id !== 1)
              .map((panel) => ({ ...panel, rows: panel.rows.filter((row) => kind !== "row" || row.id !== 10) })),
          };
          return refuse(404, "not_found");
        },
      }));
      if (kind === "node") await show("equipment");
      await fireEvent.click(screen.getAllByRole("button", { name }).at(-1)!);
      await settle();
      await enter(field, kind === "device" || kind === "node" ? "Elsewhere" : "13");
      expect(await screen.findByRole("alert")).toHaveTextContent("That is no longer here.");
      await waitFor(() => expect(inspector()).toHaveTextContent("Select a label"));
      cleanup();
    }
  });

  it("keeps the message when fetching the site again fails too", async () => {
    let gone = false;
    const fake = fakeApi({
      "GET /sites/3": () => (gone ? refuse(500, "boom") : SITE_DETAIL),
      "PUT /devices/21": () => {
        gone = true;
        return refuse(409, "site_changed");
      },
    });
    render(Site, { api: fake.api, id: 3 });
    await fireEvent.click(await screen.findByRole("button", { name: "1 Kitchen" }));
    await settle();
    await enter("Name", "Cooker");
    const alerts = await screen.findAllByRole("alert");
    expect(alerts.map((alert) => alert.textContent)).toEqual([
      expect.stringContaining("Someone else changed this site meanwhile"),
      expect.stringContaining("The site could not be fetched again"),
    ]);
  });

  it("keeps a change made when fetching the site after it fails, and holds back the next until a fetch succeeds", async () => {
    let failing = false;
    const state = { site: SITE_DETAIL };
    const fake = fakeApi({
      "GET /sites/3": () => (failing ? refuse(500, "boom") : state.site),
      "PUT /devices/21": (body: unknown) => {
        state.site = changed(state.site, 21, body as Partial<Device>);
        failing = true;
        return state.site.devices[1];
      },
    });
    const writes = () => fake.calls.filter((call) => call.method !== "GET");
    render(Site, { api: fake.api, id: 3 });
    await fireEvent.click(await screen.findByRole("button", { name: "1 Kitchen" }));
    await settle();
    await enter("Name", "Cooker");

    // Made, so not refused: only the failed fetch is said, and the field keeps what was saved.
    const [alert] = await screen.findAllByRole("alert");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(alert).toHaveTextContent("The site could not be fetched again, so what is shown may be out of date");
    expect(alert).toHaveTextContent("Something went wrong (boom).");
    expect(field("Name").value).toBe("Cooker");
    const held = document.querySelector(".held") as HTMLElement;
    expect(held.inert).toBe(true);
    expect(document.activeElement).toBe(within(alert!).getByRole("button", { name: "Fetch it again" }));

    // The copy may be out of date, so the next change is not sent, and its field goes back.
    await enter("Rating", "B20");
    expect(writes()).toHaveLength(1);
    await waitFor(() => expect(field("Rating").value).toBe("B16"));

    // A fetch that fails again keeps it held; one that succeeds lets editing go on.
    await fireEvent.click(within(alert!).getByRole("button", { name: "Fetch it again" }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("The site could not be fetched again");
    failing = false;
    await fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Fetch it again" }));
    await settle();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(held.inert).toBe(false);
    expect(await screen.findByRole("button", { name: "1 Cooker" })).toBeInTheDocument();
    // The button that asked has gone: the focus goes on to what is selected.
    expect(document.activeElement).toBe(within(inspector()).getByRole("heading", { name: "1 Cooker" }));
    await enter("Rating", "B20");
    expect(writes()[1]!.body).toMatchObject({ name: "Cooker", rating: "B20" });
    expect(state.site.devices[1]).toMatchObject({ name: "Cooker", rating: "B20" });
  });
});

describe("Adding a device at a free module", () => {
  it("puts a device of the chosen kind and size there, and selects it", async () => {
    const made = device({ id: 25, row_id: 10, position: 5, kind: "rcbo", span: 2, name: "Sauna", display_label: "4" });
    const { writes } = await open((state) => ({
      "POST /sites/3/devices": () => {
        state.site = { ...state.site, devices: [...state.site.devices, made] };
        return { status: 201, body: made };
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "Free module 6 on row 1 of Hall" }));
    await settle();
    expect(field("Modules wide")).toHaveAttribute("max", "7");
    await fireEvent.change(field("Kind"), { target: { value: "rcbo" } });
    await settle();
    await fireEvent.input(field("Modules wide"), { target: { value: "2" } });
    await fireEvent.change(field("Poles"), { target: { value: "2" } });
    await settle();
    await fireEvent.input(field("Rating"), { target: { value: "B16" } });
    await fireEvent.input(field("Name"), { target: { value: "Sauna" } });
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Add the device" }));
    await settle();

    expect(writes()[0]).toMatchObject({ method: "POST", path: "/sites/3/devices" });
    expect(writes()[0]!.body).toMatchObject({ row_id: 10, position: 5, kind: "rcbo", span: 2, poles: 2, rating: "B16", name: "Sauna", label: null });
    expect(await screen.findByRole("button", { name: "4 Sauna" })).toHaveAttribute("aria-pressed", "true");
    expect(within(inspector()).getByRole("heading", { name: "4 Sauna" })).toBeInTheDocument();
    // The form it was added from has gone, and the focus with it: it comes to the new device's heading.
    expect(document.activeElement).toBe(within(inspector()).getByRole("heading", { name: "4 Sauna" }));
  });

  it("stays on the free module when the device is refused", async () => {
    await open(() => ({ "POST /sites/3/devices": refuse(422, "device_outside_row") }));
    await fireEvent.click(screen.getByRole("button", { name: "Free module 12 on row 1 of Hall" }));
    await settle();
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Add the device" }));
    await settle();
    expect(await screen.findByRole("alert")).toHaveTextContent("That would put a device past the end of its row.");
    expect(within(inspector()).getByRole("heading", { name: "Free module 12" })).toBeInTheDocument();
  });
});

describe("Editing a row", () => {
  it("saves its settings, moves it, and adds a device at its first free module", async () => {
    const { writes } = await open((state) => ({
      "PUT /rows/10": (body: unknown) => {
        const row = { ...state.site.panels[0]!.rows[0]!, ...(body as object), position: 0 };
        state.site = { ...state.site, panels: [{ ...state.site.panels[0]!, rows: [row, state.site.panels[0]!.rows[1]!] }, state.site.panels[1]!] };
        return row;
      },
      "PUT /rows/11": refuse(422, "device_outside_row"),
      "PUT /panels/1/rows/order": [],
    }));
    await fireEvent.click(screen.getByRole("button", { name: "Row 1 of Hall" }));
    await settle();
    expect(within(inspector()).getByRole("button", { name: "Move up" })).toHaveAttribute("aria-disabled", "true");

    await enter("Modules", "14");
    expect(writes()[0]).toEqual({ method: "PUT", path: "/rows/10", body: { position: null, modules: 14, label_height_mm: 57, print: true } });
    await waitFor(() => expect(screen.getAllByRole("button", { name: /on row 1 of Hall$/ })).toHaveLength(9));
    await enter("Label height (mm)", "40");
    expect(writes()[1]!.body).toMatchObject({ label_height_mm: 40 });
    await fireEvent.click(field("Print its labels"));
    await settle();
    expect(writes()[2]!.body).toMatchObject({ print: false });
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Move down" }));
    await settle();
    expect(writes()[3]).toEqual({ method: "PUT", path: "/panels/1/rows/order", body: { ids: [11, 10] } });

    await fireEvent.click(within(inspector()).getByRole("button", { name: "Add a device" }));
    await settle();
    expect(within(inspector()).getByRole("heading", { name: "Free module 6" })).toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "Row 2 of Hall" }));
    await settle();
    expect(within(inspector()).getByRole("button", { name: "Move down" })).toHaveAttribute("aria-disabled", "true");
    await enter("Modules", "3");
    expect(await screen.findByRole("alert")).toHaveTextContent("That would put a device past the end of its row.");
    await waitFor(() => expect(field("Modules").value).toBe("8"));
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Move up" }));
    await settle();
    expect(writes().at(-1)).toEqual({ method: "PUT", path: "/panels/1/rows/order", body: { ids: [11, 10] } });
  });

  it("puts a refused print choice back", async () => {
    await open(() => ({ "PUT /rows/11": refuse(404, "not_found") }));
    await fireEvent.click(screen.getByRole("button", { name: "Row 2 of Hall" }));
    await settle();
    await fireEvent.click(field("Print its labels"));
    await settle();
    await screen.findByRole("alert");
    await waitFor(() => expect(field("Print its labels").checked).toBe(false));
  });

  it("offers no free module on a full row", async () => {
    const full = { ...SITE_DETAIL, devices: [
        ...SITE_DETAIL.devices,
        device({ id: 26, row_id: 11, position: 1, kind: "terminal" }),
        device({ id: 27, row_id: 11, position: 4, span: 4, kind: "meter" }),
      ],
    };
    await open(() => ({}), undefined, full);
    await fireEvent.click(screen.getByRole("button", { name: "Row 2 of Hall" }));
    await settle();
    expect(within(inspector()).getByRole("button", { name: "Add a device" })).toHaveAttribute("aria-disabled", "true");
  });

  it("deletes a row with its devices once confirmed", async () => {
    const confirmDelete = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const { writes } = await open(
      (state) => ({
        "DELETE /rows/11": () => {
          const hall = state.site.panels[0]!;
          const devices = state.site.devices.filter((each) => each.row_id !== 11);
          state.site = { ...state.site, panels: [{ ...hall, rows: hall.rows.slice(0, 1) }, state.site.panels[1]!], devices };
          return undefined;
        },
      }),
      confirmDelete,
    );
    await fireEvent.click(screen.getByRole("button", { name: "Row 2 of Hall" }));
    await settle();
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the row" }));
    await settle();
    expect(confirmDelete).toHaveBeenCalledWith("Delete row 2 of Hall and the devices on it?");
    expect(writes()).toEqual([]);
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the row" }));
    await settle();
    expect(writes()).toEqual([{ method: "DELETE", path: "/rows/11", body: undefined }]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Row 2 of Hall" })).not.toBeInTheDocument());
    expect(inspector()).toHaveTextContent("Select a label");
  });
});

describe("Editing a panel", () => {
  it("puts it in another of the site's cupboards", async () => {
    const site = inCupboards(SITE_DETAIL, [["Hall", [1]], ["Meter cupboard", [2]]]);
    const { writes } = await open(
      (state) => ({
        "PUT /panels/1": (body: unknown) => {
          state.site = { ...state.site, panels: state.site.panels.map((panel) => (panel.id === 1 ? { ...panel, ...(body as object) } : panel)) };
          return state.site.panels[0];
        },
      }),
      undefined,
      site,
    );
    await fireEvent.click(screen.getByRole("button", { name: "Panel Hall" }));
    await settle();
    const cupboard = field("Cupboard") as unknown as HTMLSelectElement;
    expect(cupboard).toHaveValue("1");
    expect([...cupboard.options].map((option) => option.textContent)).toEqual(["Hall", "Meter cupboard"]);
    expect(document.getElementById(cupboard.getAttribute("aria-describedby")!)).toHaveTextContent(
      "A cupboard's panels are numbered together and share a door map.",
    );
    await fireEvent.change(cupboard, { target: { value: "2" } });
    await settle();
    expect(writes()[0]!.body).toMatchObject({ name: "Hall", cupboard_id: 2 });
  });

  it("saves its settings, moves it among its cupboard's panels, and adds rows like its last", async () => {
    const newRow = { id: 12, panel_id: 1, position: 2, modules: 8, label_height_mm: 40, print: true };
    const { writes } = await open((state) => ({
      "PUT /panels/1": (body: unknown) => ({ ...state.site.panels[0]!, ...(body as object) }),
      "PUT /panels/2": refuse(422, "invalid"),
      "PUT /cupboards/1/panels/order": [],
      "POST /panels/1/rows": () => {
        const hall = state.site.panels[0]!;
        state.site = { ...state.site, panels: [{ ...hall, rows: [...hall.rows, newRow] }, state.site.panels[1]!] };
        return { status: 201, body: newRow };
      },
      "POST /panels/2/rows": () => {
        const row = { ...newRow, id: 13, panel_id: 2, position: 0 };
        state.site = { ...state.site, panels: [state.site.panels[0]!, { ...state.site.panels[1]!, rows: [row] }] };
        return { status: 201, body: row };
      },
    }), undefined, inCupboards(SITE_DETAIL, [["Meter cupboard", [1, 2]]]));
    await fireEvent.click(screen.getByRole("button", { name: "Panel Hall" }));
    await settle();
    expect(within(inspector()).getByRole("button", { name: "Move earlier" })).toHaveAttribute("aria-disabled", "true");

    await enter("Name", "Hallway");
    expect(writes()[0]).toEqual({ method: "PUT", path: "/panels/1", body: { name: "Hallway", cupboard_id: null, position: null, module_width_mm: 17.5, numbering: "sequential" } });
    await enter("Module width (mm)", "18");
    expect(writes()[1]!.body).toMatchObject({ module_width_mm: 18 });
    await fireEvent.change(field("Numbering"), { target: { value: "module" } });
    await settle();
    expect(writes()[2]!.body).toMatchObject({ numbering: "module" });
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Move later" }));
    await settle();
    expect(writes()[3]).toEqual({ method: "PUT", path: "/cupboards/1/panels/order", body: { ids: [2, 1] } });
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Add a row" }));
    await settle();
    expect(writes()[4]).toEqual({ method: "POST", path: "/panels/1/rows", body: { position: null, modules: 8, label_height_mm: 40, print: true } });
    expect(await within(inspector()).findByRole("heading", { name: "Row 3 of Hall" })).toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "Panel Shed" }));
    await settle();
    expect(within(inspector()).getByRole("button", { name: "Move later" })).toHaveAttribute("aria-disabled", "true");
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Move earlier" }));
    await settle();
    expect(writes()[5]).toEqual({ method: "PUT", path: "/cupboards/1/panels/order", body: { ids: [2, 1] } });
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Add a row" }));
    await settle();
    expect(writes()[6]!.body).toEqual({ position: null, modules: 12, label_height_mm: 57, print: true });
    expect(await within(inspector()).findByRole("heading", { name: "Row 1 of Shed" })).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: "Panel Shed" }));
    await settle();
    await enter("Name", "  ");
    expect(await screen.findByRole("alert")).toHaveTextContent("Some of that is not valid.");
    await waitFor(() => expect(field("Name").value).toBe("Shed"));
  });

  it("deletes a panel once confirmed", async () => {
    const confirmDelete = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const { writes } = await open(
      (state) => ({
        "DELETE /panels/2": () => {
          state.site = { ...state.site, panels: state.site.panels.slice(0, 1) };
          return undefined;
        },
      }),
      confirmDelete,
    );
    await fireEvent.click(screen.getByRole("button", { name: "Panel Shed" }));
    await settle();
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the panel" }));
    await settle();
    expect(confirmDelete).toHaveBeenCalledWith("Delete the panel Shed with its rows and the devices on them?");
    expect(writes()).toEqual([]);
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the panel" }));
    await settle();
    await waitFor(() => expect(screen.queryByRole("region", { name: "Shed" })).not.toBeInTheDocument());
    expect(writes()).toEqual([{ method: "DELETE", path: "/panels/2", body: undefined }]);
  });

  it("adds a panel by name and selects it", async () => {
    const loft = { id: 5, site_id: 3, name: "Loft", cupboard_id: 3, position: 0, module_width_mm: 17.5, numbering: "sequential" as const, needs_warning: false, warning_sources: [], backed_up: false, backup_sourced: false, rows: [] };
    let refused = true;
    const { writes } = await open((state) => ({
      "POST /sites/3/panels": () => {
        if (refused) {
          refused = false;
          return refuse(422, "invalid");
        }
        const own = { ...state.site.cupboards[0]!, id: 3, position: 2, name: "Loft", panel_ids: [5] };
        state.site = { ...state.site, panels: [...state.site.panels, loft], cupboards: [...state.site.cupboards, own] };
        return { status: 201, body: loft };
      },
    }));
    const name = screen.getByLabelText("New panel") as HTMLInputElement;
    await fireEvent.input(name, { target: { value: "Loft" } });
    await fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await settle();
    expect(await screen.findByRole("alert")).toHaveTextContent("Some of that is not valid.");
    expect(name.value).toBe("Loft");

    await fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await settle();
    expect(writes()[1]).toEqual({ method: "POST", path: "/sites/3/panels", body: { name: "Loft", cupboard_id: null, position: null, module_width_mm: 17.5, numbering: "sequential" } });
    expect(await screen.findByRole("region", { name: "Loft" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Panel Loft" })).toHaveAttribute("aria-pressed", "true"));
    expect(name.value).toBe("");
  });
});

describe("Editing a cupboard", () => {
  it("renames it and adds a panel to it, and keeps it while it holds one", async () => {
    const spare = { ...SITE_DETAIL.panels[0]!, id: 5, name: "Spare", position: 1, rows: [] };
    const { writes } = await open((state) => ({
      "PUT /cupboards/1": (body: unknown) => {
        state.site = { ...state.site, cupboards: state.site.cupboards.map((each) => (each.id === 1 ? { ...each, ...(body as { name: string }) } : each)) };
        return state.site.cupboards[0];
      },
      "POST /sites/3/panels": () => {
        state.site = {
          ...state.site,
          panels: [...state.site.panels, spare],
          cupboards: state.site.cupboards.map((each) => (each.id === 1 ? { ...each, panel_ids: [1, 5] } : each)),
        };
        return { status: 201, body: spare };
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "Hall" }));
    await settle();
    expect(within(inspector()).getByRole("heading", { name: "Cupboard Hall" })).toBeInTheDocument();
    expect(within(inspector()).getByRole("button", { name: "Move earlier" })).toHaveAttribute("aria-disabled", "true");
    expect(within(inspector()).queryByRole("button", { name: "Delete the cupboard" })).not.toBeInTheDocument();
    expect(inspector()).toHaveTextContent("A cupboard can be deleted once it holds no panel");

    await enter("Name", "Hallway");
    expect(writes()[0]).toEqual({ method: "PUT", path: "/cupboards/1", body: { name: "Hallway", position: null } });
    expect(await within(inspector()).findByRole("heading", { name: "Cupboard Hallway" })).toBeInTheDocument();

    const name = field("New panel in it");
    await fireEvent.input(name, { target: { value: "  " } });
    await fireEvent.submit(name.form!);
    await settle();
    expect(writes()).toHaveLength(1);
    await fireEvent.input(name, { target: { value: "Spare" } });
    await fireEvent.submit(name.form!);
    await settle();
    expect(writes()[1]).toEqual({ method: "POST", path: "/sites/3/panels", body: { name: "Spare", cupboard_id: 1, position: null, module_width_mm: 17.5, numbering: "sequential" } });
    expect(await screen.findByRole("region", { name: "Spare" })).toBeInTheDocument();
  });

  it("moves a cupboard among the site's, and deletes an empty one once confirmed", async () => {
    const loft = cupboard({ id: 3, name: "Loft", panel_ids: [] });
    const confirmDelete = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const { writes } = await open(
      (state) => ({
        "PUT /sites/3/cupboards/order": [],
        "DELETE /cupboards/3": () => {
          state.site = { ...state.site, cupboards: state.site.cupboards.slice(0, 2) };
          return undefined;
        },
      }),
      confirmDelete,
      { ...SITE_DETAIL, cupboards: [...SITE_DETAIL.cupboards, loft] },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Hall" }));
    await settle();
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Move later" }));
    await settle();
    expect(writes()[0]).toEqual({ method: "PUT", path: "/sites/3/cupboards/order", body: { ids: [2, 1, 3] } });

    await fireEvent.click(screen.getByRole("button", { name: "Loft" }));
    await settle();
    expect(within(inspector()).getByRole("button", { name: "Move later" })).toHaveAttribute("aria-disabled", "true");
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Move earlier" }));
    await settle();
    expect(writes()[1]).toEqual({ method: "PUT", path: "/sites/3/cupboards/order", body: { ids: [1, 3, 2] } });
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the cupboard" }));
    await settle();
    expect(confirmDelete).toHaveBeenCalledWith("Delete the cupboard Loft with its warning stickers?");
    expect(writes()).toHaveLength(2);
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the cupboard" }));
    await settle();
    expect(writes()[2]).toEqual({ method: "DELETE", path: "/cupboards/3", body: undefined });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Loft" })).not.toBeInTheDocument());
  });
});

describe("Changes in quick succession", () => {
  it("makes each change once the one before is done, from the record as that one left it", async () => {
    const { writes, show } = await open((state) => ({
      "PUT /devices/21": (body: unknown) => {
        state.site = changed(state.site, 21, body as Partial<Device>);
        return state.site.devices[1];
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    const name = field("Name");
    const rating = field("Rating");
    // Both fields change before the first change has been answered.
    void fireEvent.input(name, { target: { value: "Cooker" } });
    void fireEvent.change(name);
    void fireEvent.input(rating, { target: { value: "B20" } });
    void fireEvent.change(rating);
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]!.body).toMatchObject({ name: "Cooker", rating: "B20" });
    expect(await screen.findByRole("button", { name: "1 Cooker" })).toBeInTheDocument();
    await show("devices");
    expect(screen.getByLabelText("Rating of 1 Cooker")).toHaveValue("B20");
  });

  it("puts a refused field back to what the change before it saved", async () => {
    const { state } = await open((state) => ({
      "PUT /devices/21": (body: unknown) => {
        if ((body as Device).name === "X") return refuse(422, "invalid");
        state.site = changed(state.site, 21, body as Partial<Device>);
        return state.site.devices[1];
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    const name = field("Name");
    // The second value is typed before the first has been answered, and is refused.
    void fireEvent.input(name, { target: { value: "Cooker" } });
    void fireEvent.change(name);
    void fireEvent.input(name, { target: { value: "X" } });
    void fireEvent.change(name);
    await settle();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Some of that is not valid."));
    expect(state.site.devices[1]!.name).toBe("Cooker");
    await waitFor(() => expect(field("Name").value).toBe("Cooker"));
  });

  it("builds each change to a panel or a row from it as the change before left it", async () => {
    const { writes } = await open((state) => ({
      "PUT /panels/1": (body: unknown) => {
        const hall = { ...state.site.panels[0]!, ...(body as object), position: 0 };
        state.site = { ...state.site, panels: [hall, state.site.panels[1]!] };
        return hall;
      },
      "PUT /rows/10": (body: unknown) => {
        const hall = state.site.panels[0]!;
        const row = { ...hall.rows[0]!, ...(body as object), position: 0 };
        state.site = { ...state.site, panels: [{ ...hall, rows: [row, hall.rows[1]!] }, state.site.panels[1]!] };
        return row;
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "Panel Hall" }));
    await settle();
    void fireEvent.input(field("Name"), { target: { value: "Hallway" } });
    void fireEvent.change(field("Name"));
    void fireEvent.input(field("Module width (mm)"), { target: { value: "18" } });
    void fireEvent.change(field("Module width (mm)"));
    await waitFor(() => expect(writes()).toHaveLength(2));
    await settle();
    expect(writes()[1]!.body).toEqual({ name: "Hallway", cupboard_id: null, position: null, module_width_mm: 18, numbering: "sequential" });

    await fireEvent.click(screen.getByRole("button", { name: "Row 1 of Hallway" }));
    await settle();
    void fireEvent.input(field("Modules"), { target: { value: "14" } });
    void fireEvent.change(field("Modules"));
    void fireEvent.input(field("Label height (mm)"), { target: { value: "40" } });
    void fireEvent.change(field("Label height (mm)"));
    await waitFor(() => expect(writes()).toHaveLength(4));
    await settle();
    expect(writes()[3]!.body).toEqual({ position: null, modules: 14, label_height_mm: 40, print: true });
  });

  it("still says why a change was refused when the next was made before its answer", async () => {
    const { show } = await open((state) => ({
      "PUT /devices/21": (body: unknown) => {
        if ((body as Device).position === 9) return refuse(422, "device_overlap");
        state.site = changed(state.site, 21, body as Partial<Device>);
        return state.site.devices[1];
      },
    }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    void fireEvent.input(field("First module"), { target: { value: "10" } });
    void fireEvent.change(field("First module"));
    void fireEvent.input(field("Rating"), { target: { value: "B20" } });
    void fireEvent.change(field("Rating"));
    await settle();
    expect(await screen.findByRole("alert")).toHaveTextContent("That would overlap another device on the row.");
    await show("devices");
    expect(screen.getByLabelText("Rating of 1 Kitchen")).toHaveValue("B20");
  });

  it("adds up moves pressed in quick succession, and leaves out one past the end by its turn", async () => {
    const loft = { ...SITE_DETAIL.panels[1]!, id: 5, name: "Loft", position: 2 };
    const third = { id: 12, panel_id: 1, position: 2, modules: 6, label_height_mm: 40, print: true };
    const hall = { ...SITE_DETAIL.panels[0]!, rows: [...SITE_DETAIL.panels[0]!.rows, third] };
    const { writes } = await open(
      (state) => ({
        "PUT /cupboards/1/panels/order": (body: unknown) => {
          const ids = (body as { ids: number[] }).ids;
          state.site = {
            ...state.site,
            panels: ids.map((id) => state.site.panels.find((panel) => panel.id === id)!),
            cupboards: state.site.cupboards.map((each) => (each.id === 1 ? { ...each, panel_ids: ids } : each)),
          };
          return [];
        },
        "PUT /panels/1/rows/order": (body: unknown) => {
          const ids = (body as { ids: number[] }).ids;
          const panel = state.site.panels.find((each) => each.id === 1)!;
          const rows = ids.map((id) => panel.rows.find((row) => row.id === id)!);
          state.site = { ...state.site, panels: state.site.panels.map((each) => (each.id === 1 ? { ...each, rows } : each)) };
          return [];
        },
      }),
      undefined,
      inCupboards({ ...SITE_DETAIL, panels: [hall, SITE_DETAIL.panels[1]!, loft] }, [["Meter cupboard", [1, 2, 5]]]),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Panel Hall" }));
    await settle();
    // Three presses before the first is answered: the third would take it past the end.
    for (let press = 0; press < 3; press++) void fireEvent.click(within(inspector()).getByRole("button", { name: "Move later" }));
    await settle();
    expect(writes().map((write) => write.body)).toEqual([{ ids: [2, 1, 5] }, { ids: [2, 5, 1] }]);

    await fireEvent.click(screen.getByRole("button", { name: "Row 1 of Hall" }));
    await settle();
    for (let press = 0; press < 3; press++) void fireEvent.click(within(inspector()).getByRole("button", { name: "Move down" }));
    await settle();
    expect(writes().slice(2).map((write) => write.body)).toEqual([{ ids: [11, 10, 12] }, { ids: [11, 12, 10] }]);
  });

  it("moves panels and rows from the order as the change before left it", async () => {
    const { writes, fetches } = await open(
      (state) => ({
        "PUT /cupboards/1/panels/order": (body: unknown) => {
          const ids = (body as { ids: number[] }).ids;
          state.site = {
            ...state.site,
            panels: ids.map((id) => state.site.panels.find((panel) => panel.id === id)!),
            cupboards: state.site.cupboards.map((each) => (each.id === 1 ? { ...each, panel_ids: ids } : each)),
          };
          return [];
        },
        "PUT /panels/1/rows/order": refuse(422, "bad_order"),
      }),
      undefined,
      inCupboards(SITE_DETAIL, [["Meter cupboard", [1, 2]]]),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Panel Hall" }));
    await settle();
    const later = within(inspector()).getByRole("button", { name: "Move later" });
    void fireEvent.click(later);
    await waitFor(() => expect(writes()).toHaveLength(1));
    await waitFor(() => expect(within(inspector()).getByRole("button", { name: "Move earlier" })).toHaveAttribute("aria-disabled", "false"));
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Move earlier" }));
    await settle();
    expect(writes().map((write) => write.body)).toEqual([{ ids: [2, 1] }, { ids: [1, 2] }]);

    // An order that does not match the rows there fetches the site again.
    await fireEvent.click(screen.getByRole("button", { name: "Row 1 of Hall" }));
    await settle();
    const fetched = fetches();
    await fireEvent.click(within(inspector()).getByRole("button", { name: "Move down" }));
    await settle();
    expect(await screen.findByRole("alert")).toHaveTextContent("The panels or rows changed meanwhile; they have been reloaded, so try again.");
    expect(fetches()).toBe(fetched + 1);
  });
});

describe("The keyboard's focus", () => {
  it("stays on a button while its change runs, which a second press does not repeat", async () => {
    const { writes } = await open((state) => ({
      "PUT /devices/22": (body: unknown) => {
        state.site = changed(state.site, 22, body as Partial<Device>);
        return state.site.devices[2];
      },
      "PUT /panels/1/rows/order": [],
      "POST /sites/3/undo": [],
      "GET /sites/3/undo": UNDOABLE,
    }));
    await fireEvent.click(screen.getByRole("button", { name: "Hob" }));
    await settle();
    for (const name of ["Move right", "Wider"]) {
      const button = within(inspector()).getByRole("button", { name });
      button.focus();
      void fireEvent.click(button);
      expect(button).not.toBeDisabled();
      expect(button).toHaveAttribute("aria-disabled", "true");
      void fireEvent.click(button);
      await settle();
      expect(document.activeElement).toBe(button);
    }
    expect(writes().map((write) => write.body)).toEqual([
      expect.objectContaining({ position: 4, span: 2 }),
      expect.objectContaining({ position: 4, span: 3 }),
    ]);

    await fireEvent.click(screen.getByRole("button", { name: "Row 1 of Hall" }));
    await settle();
    const down = within(inspector()).getByRole("button", { name: "Move down" });
    down.focus();
    await fireEvent.click(down);
    expect(down).not.toBeDisabled();
    await settle();
    expect(document.activeElement).toBe(down);

    const undo = await screen.findByRole("button", { name: /^Undo/ });
    undo.focus();
    void fireEvent.click(undo);
    expect(undo).toHaveAttribute("aria-disabled", "true");
    void fireEvent.click(undo);
    await settle();
    expect(document.activeElement).toBe(undo);
    expect(writes().map((write) => write.path)).toEqual(["/devices/22", "/devices/22", "/panels/1/rows/order", "/sites/3/undo"]);
  });

  it("goes to the heading of what is selected, from the drawing or the table, and brings it into view", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    const { show } = await open(() => ({}));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    expect(document.activeElement).toBe(within(inspector()).getByRole("heading", { name: "1 Kitchen" }));
    expect(scrolled.mock.contexts.at(-1)).toBe(inspector());
    expect(scrolled).toHaveBeenLastCalledWith({ block: "nearest" });

    // A device opened from the table, which has no inspector beside it, is handed the focus by
    // the drawing's inspector once the panels tab shows.
    await show("devices");
    await fireEvent.click(screen.getByRole("link", { name: "Edit Hob in the drawing" }));
    expect(scrolled).toHaveBeenCalledOnce();
    await show("panels");
    await waitFor(() => expect(document.activeElement).toBe(within(inspector()).getByRole("heading", { name: "Hob" })));
    await fireEvent.click(screen.getByRole("button", { name: "Row 2 of Hall" }));
    expect(document.activeElement).toBe(within(inspector()).getByRole("heading", { name: "Row 2 of Hall" }));
    // Another tab with the inspector shows what is selected without taking the focus or scrolling.
    await show("equipment");
    expect(within(inspector()).getByRole("heading", { name: "Row 2 of Hall" })).toBeInTheDocument();
    expect(scrolled).toHaveBeenCalledTimes(3);
    await fireEvent.click(screen.getByRole("button", { name: "Box" }));
    expect(document.activeElement).toBe(within(inspector()).getByRole("heading", { name: "Box" }));
    expect(scrolled).toHaveBeenCalledTimes(4);
    // Back from the settings, which have no inspector, a new one takes neither.
    await show("settings");
    await show("equipment");
    expect(within(inspector()).getByRole("heading", { name: "Box" })).toBeInTheDocument();
    expect(document.activeElement).not.toBe(within(inspector()).getByRole("heading", { name: "Box" }));
    expect(scrolled).toHaveBeenCalledTimes(4);
    scrolled.mockRestore();
  });

  it("goes to the first field of the form a device is added with", async () => {
    await open(() => ({}));
    await fireEvent.click(screen.getByRole("button", { name: "Row 1 of Hall" }));
    const add = within(inspector()).getByRole("button", { name: "Add a device" });
    add.focus();
    await fireEvent.click(add);
    expect(within(inspector()).getByRole("heading", { name: "Free module 6" })).toBeInTheDocument();
    expect(document.activeElement).toBe(field("Kind"));
  });
});

describe("Escape and an empty site", () => {
  it("hands the focus back to what is selected in the drawing on Escape", async () => {
    await open(() => ({ "GET /sites/3/undo": UNDOABLE }));
    await fireEvent.click(screen.getByRole("button", { name: "Hob" }));
    await settle();
    const name = field("Name");
    name.focus();
    await fireEvent.keyDown(name, { key: "Escape" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Hob" }));
    // Escape elsewhere on the page is left alone.
    const undo = await screen.findByRole("button", { name: /^Undo/ });
    undo.focus();
    await fireEvent.keyDown(undo, { key: "Escape" });
    expect(document.activeElement).toBe(undo);
  });

  it("points a site without panels to adding one, and skips past the drawing to it", async () => {
    await open(() => ({}), undefined, { ...SITE_DETAIL, panels: [], devices: [] });
    expect(inspector()).toHaveTextContent("Start with a panel: on the Panels tab, name it under New panel and add it.");
    await fireEvent.click(screen.getByRole("button", { name: "Skip past the drawing" }));
    expect(document.activeElement).toBe(screen.getByLabelText("New panel"));
  });
});

describe("A change waiting its turn", () => {
  /** A promise and the function that settles it. */
  function deferred() {
    let settle!: () => void;
    const promise = new Promise<void>((resolve) => (settle = resolve));
    return { promise, settle };
  }

  it("is built from the record as last fetched when the change before it deleted the record", async () => {
    const deletion = deferred();
    const { writes, show } = await open((state) => ({
      "DELETE /devices/21": async () => {
        await deletion.promise;
        state.site = { ...state.site, devices: state.site.devices.filter((each) => each.id !== 21) };
        return undefined;
      },
      "PUT /devices/21": refuse(404, "not_found"),
      "DELETE /nodes/35": async () => {
        await deletion.promise;
        state.site = { ...state.site, nodes: state.site.nodes.filter((each) => each.id !== 35) };
        return undefined;
      },
      "PUT /nodes/35": refuse(404, "not_found"),
    }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    void fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the device" }));
    await fireEvent.change(field("Name"), { target: { value: "Cooker" } });
    deletion.settle();
    await settle();
    expect(writes().map((write) => `${write.method} ${write.path}`)).toEqual(["DELETE /devices/21", "PUT /devices/21"]);
    expect(writes()[1]!.body).toMatchObject({ name: "Cooker", rating: "B16", supply_device_id: 20 });
    expect(await screen.findByRole("alert")).toHaveTextContent("That is no longer here.");

    await show("equipment");
    await fireEvent.click(within(screen.getByRole("region", { name: "Supply equipment" })).getByRole("button", { name: "Battery" }));
    await settle();
    void fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the equipment" }));
    await fireEvent.change(field("Name"), { target: { value: "Cells" } });
    await settle();
    expect(writes().at(-1)).toMatchObject({ method: "PUT", path: "/nodes/35", body: { name: "Cells", kind: "battery", supply_node_id: 31 } });
  });
});
