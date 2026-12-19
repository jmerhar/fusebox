import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import type { Device, SiteDetail, SupplyNode } from "../lib/api";
import Site from "../pages/Site.svelte";
import { type Answer, SITE_DETAIL, fakeApi, inCupboards, refuse, settle } from "../testing";

/** The Site page, at `tab`, over a fake API whose site a write's answer can change. */
async function open(
  answers: (state: { site: SiteDetail }) => Record<string, Answer> = () => ({}),
  site = SITE_DETAIL,
  tab: "panels" | "devices" | "equipment" = "panels",
) {
  const state = { site };
  const fake = fakeApi({ "GET /sites/3": () => state.site, ...answers(state) });
  render(Site, { api: fake.api, id: 3, tab });
  await screen.findByRole("heading", { name: "Farmhouse" });
  const writes = () => fake.calls.filter((call) => call.method !== "GET");
  return { ...fake, state, writes };
}

/** A device PUT that stores what it is sent, unless `refusing` says to refuse it with a code. */
const storeDevice =
  (state: { site: SiteDetail }, id: number, refusing: (body: Partial<Device>) => string | null = () => null) =>
  (body: unknown) => {
    const fields = body as Partial<Device>;
    const code = refusing(fields);
    if (code) return refuse(422, code);
    state.site = { ...state.site, devices: state.site.devices.map((d) => (d.id === id ? { ...d, ...fields } : d)) };
    return state.site.devices.find((d) => d.id === id);
  };

/** The same for a node. */
const storeNode = (state: { site: SiteDetail }, id: number) => (body: unknown) => {
  state.site = { ...state.site, nodes: state.site.nodes.map((n) => (n.id === id ? { ...n, ...(body as Partial<SupplyNode>) } : n)) };
  return state.site.nodes.find((n) => n.id === id);
};

const inspector = () => screen.getByRole("complementary", { name: "Selected" });
const field = (name: string) => within(inspector()).getByLabelText(name) as HTMLSelectElement;
const options = (select: HTMLSelectElement) =>
  [...select.querySelectorAll("optgroup")].map((group) => [group.label, [...group.querySelectorAll("option")].map((option) => option.textContent)]);

describe("Supply", () => {
  it("offers every device by panel and every node, but itself, edged in its label's colour", async () => {
    await open();
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    const fedFrom = field("Fed from");
    expect(fedFrom.value).toBe("d:20");
    expect(fedFrom.querySelector("option")).toHaveTextContent("Nothing");
    expect(options(fedFrom)).toEqual([
      ["Hall", ["RCD 1", "Hob", "3 Garden", "Main switch"]],
      ["Supply equipment", ["Grid connection", "Box", "Battery"]],
    ]);
    expect(fedFrom.style.borderLeft).toBe("6px solid rgb(232, 163, 61)");
    expect(fedFrom).toHaveAttribute("title", "Protected by RCD 1");

    await fireEvent.click(screen.getByRole("button", { name: "Main switch" }));
    await settle();
    expect(field("Fed from").value).toBe("");
    // In no group, its label is banded grey, as the drawing bands it.
    expect(field("Fed from").style.borderLeft).toBe("6px solid rgb(75, 85, 99)");
    expect(field("Fed from")).toHaveAttribute("title", "Protected by no RCD");
    expect(within(inspector()).queryByRole("group", { name: /Phases from the supply/ })).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "RCD 1" }));
    await settle();
    expect(field("Fed from").value).toBe("n:31");
  });

  it("saves a new supply, keeping a phase map, and takes the map away with the supply", async () => {
    const mapped = { ...SITE_DETAIL, devices: SITE_DETAIL.devices.map((d) => (d.id === 21 ? { ...d, supply_phase_map: { L1: "L2", L2: "L1", L3: "L3" } } : d)) };
    const { writes } = await open((state) => ({ "PUT /devices/21": storeDevice(state, 21) }), mapped);
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    await fireEvent.change(field("Fed from"), { target: { value: "n:31" } });
    await settle();
    expect(writes()[0]!.body).toMatchObject({ supply_device_id: null, supply_node_id: 31, supply_phase_map: { L1: "L2", L2: "L1", L3: "L3" } });
    await waitFor(() => expect(field("Fed from").value).toBe("n:31"));
    await fireEvent.change(field("Fed from"), { target: { value: "d:24" } });
    await settle();
    expect(writes()[1]!.body).toMatchObject({ supply_device_id: 24, supply_node_id: null });
    await waitFor(() => expect(field("Fed from").value).toBe("d:24"));
    await fireEvent.change(field("Fed from"), { target: { value: "" } });
    await settle();
    expect(writes()[2]!.body).toMatchObject({ supply_device_id: null, supply_node_id: null, supply_phase_map: null });
    await waitFor(() => expect(within(inspector()).queryByRole("group", { name: /Phases from the supply/ })).not.toBeInTheDocument());
  });

  it("says why a supply was refused and puts the select back", async () => {
    await open((state) => ({ "PUT /devices/20": storeDevice(state, 20, () => "supply_cycle") }));
    await fireEvent.click(screen.getByRole("button", { name: "RCD 1" }));
    await settle();
    await fireEvent.change(field("Fed from"), { target: { value: "d:21" } });
    await settle();
    expect(await screen.findByRole("alert")).toHaveTextContent("That supply would end up feeding itself.");
    await waitFor(() => expect(field("Fed from").value).toBe("n:31"));
  });

  it("edits the supply from the circuit table too, one select at a time in place of the supply's name", async () => {
    const { writes } = await open((state) => ({ "PUT /devices/23": storeDevice(state, 23) }), SITE_DETAIL, "devices");
    const table = screen.getByRole("region", { name: "All devices" });
    expect(within(table).queryAllByRole("combobox", { name: /^Supply of/ })).toHaveLength(0);
    expect(within(table).getByRole("button", { name: "Supply of 1 Kitchen: RCD 1. Change it" })).toHaveTextContent("RCD 1");
    const name = within(table).getByRole("button", { name: "Supply of 3 Garden: Nothing. Change it" });
    expect(name.style.borderLeftColor).toBe("rgb(91, 103, 112)");
    await fireEvent.click(name);
    const supply = within(table).getByLabelText("Supply of 3 Garden") as HTMLSelectElement;
    expect(document.activeElement).toBe(supply);
    expect(supply.value).toBe("");
    expect(supply.style.borderLeft).toBe("6px solid rgb(91, 103, 112)");
    await fireEvent.change(supply, { target: { value: "d:24" } });
    await settle();
    expect(writes()[0]).toMatchObject({ path: "/devices/23", body: { supply_device_id: 24, supply_node_id: null, supply_phase_map: null } });
    await waitFor(() => expect(supply.value).toBe("d:24"));

    // Escape puts the name back and hands it the focus; leaving the select puts it back too.
    await fireEvent.keyDown(supply, { key: "Escape" });
    const back = await within(table).findByRole("button", { name: "Supply of 3 Garden: Main switch. Change it" });
    await waitFor(() => expect(document.activeElement).toBe(back));
    await fireEvent.click(within(table).getByRole("button", { name: /^Supply of Hob:/ }));
    await fireEvent.blur(within(table).getByLabelText("Supply of Hob"));
    expect(within(table).queryAllByRole("combobox", { name: /^Supply of/ })).toHaveLength(0);
  });

  it("offers no surge protector as a supply, unless it is one already, and tells same-named devices apart", async () => {
    const shed = SITE_DETAIL.panels[1]!;
    const site: SiteDetail = {
      ...SITE_DETAIL,
      panels: [SITE_DETAIL.panels[0]!, { ...shed, rows: [{ id: 12, panel_id: 2, position: 0, modules: 12, label_height_mm: 57, print: true }] }],
      devices: [
        ...SITE_DETAIL.devices,
        { ...SITE_DETAIL.devices[0]!, id: 25, row_id: 12, position: 0, supply_node_id: null, protects: [] },
        { ...SITE_DETAIL.devices[1]!, id: 26, row_id: 12, position: 3, kind: "spd", name: "Surge", number: null, display_label: "Surge", supply_device_id: null, protecting_device_id: null },
      ],
    };
    await open(() => ({}), site);
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    // Two cupboards each with an RCD 1: the one in another cupboard than the Kitchen's named with it.
    expect(options(field("Fed from"))).toEqual([
      ["Hall", ["RCD 1", "Hob", "3 Garden", "Main switch"]],
      ["Shed", ["Shed · RCD 1"]],
      ["Supply equipment", ["Grid connection", "Box", "Battery"]],
    ]);
    expect(field("Fed from")).toHaveAttribute("title", "Protected by RCD 1");

    const fedFromSurge = { ...site, devices: site.devices.map((d) => (d.id === 21 ? { ...d, supply_device_id: 26 } : d)) };
    cleanup();
    await open(() => ({}), fedFromSurge);
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    expect(field("Fed from").value).toBe("d:26");
    expect(options(field("Fed from"))[1]).toEqual(["Shed", ["Shed · RCD 1", "Shed · Surge"]]);

    // Two panels of one cupboard showing the same label by hand: each named with its panel.
    const together = inCupboards(site, [["Meter cupboard", [1, 2]]]);
    cleanup();
    await open(() => ({}), together);
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    expect(options(field("Fed from")).map(([group, names]) => [group, names![0]])).toEqual([
      ["Meter cupboard · Hall", "RCD 1 (Hall)"],
      ["Meter cupboard · Shed", "RCD 1 (Shed)"],
      ["Supply equipment", "Grid connection"],
    ]);
  });
});

describe("Phase map", () => {
  it("crosses phases a swap at a time, keeping each phase once, and drops the map when it is undone", async () => {
    let calls = 0;
    const { writes } = await open((state) => ({
      "PUT /devices/21": storeDevice(state, 21, () => (++calls === 3 ? "bad_phase_map" : null)),
    }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    // Closed while the feed's phases do not cross; opening it moves the focus nowhere.
    const disclosure = within(inspector()).getByText("Phases cross on this feed").closest("details")!;
    expect(disclosure.open).toBe(false);
    const focused = document.activeElement;
    await fireEvent.click(within(disclosure).getByText("Phases cross on this feed"));
    disclosure.open = true;
    await fireEvent(disclosure, new Event("toggle"));
    expect(document.activeElement).toBe(focused);
    const map = within(inspector()).getByRole("group", { name: "Phases from the supply" });
    const select = (own: string) => within(map).getByLabelText(`${own} from`) as HTMLSelectElement;
    expect([select("L1").value, select("L2").value, select("L3").value]).toEqual(["L1", "L2", "L3"]);

    select("L1").focus();
    await fireEvent.change(select("L1"), { target: { value: "L2" } });
    await settle();
    expect(writes()[0]!.body).toMatchObject({ supply_phase_map: { L1: "L2", L2: "L1", L3: "L3" }, supply_device_id: 20 });
    await waitFor(() => expect(select("L2").value).toBe("L1"));
    expect(within(disclosure).getByText("Crossed")).toBeInTheDocument();
    // The save kept the disclosure, and the focus in it.
    expect(within(inspector()).getByText("Phases cross on this feed").closest("details")).toBe(disclosure);
    expect(document.activeElement).toBe(select("L1"));

    // A rotation, which is not its own inverse.
    await fireEvent.change(select("L2"), { target: { value: "L3" } });
    await settle();
    expect(writes()[1]!.body).toMatchObject({ supply_phase_map: { L1: "L2", L2: "L3", L3: "L1" } });
    await waitFor(() => expect([select("L1").value, select("L2").value, select("L3").value]).toEqual(["L2", "L3", "L1"]));

    // Refused: the message, and the select back where the map has it.
    await fireEvent.change(select("L2"), { target: { value: "L1" } });
    await settle();
    expect(writes()[2]!.body).toMatchObject({ supply_phase_map: { L1: "L2", L2: "L1", L3: "L3" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("A phase map needs a supply");
    await waitFor(() => expect(select("L2").value).toBe("L3"));

    // Back to each phase as itself: no map.
    await fireEvent.change(select("L1"), { target: { value: "L1" } });
    await settle();
    expect(writes()[3]!.body).toMatchObject({ supply_phase_map: { L1: "L1", L2: "L3", L3: "L2" } });
    await waitFor(() => expect(select("L3").value).toBe("L2"));
    await fireEvent.change(select("L2"), { target: { value: "L2" } });
    await settle();
    expect(writes()[4]!.body).toMatchObject({ supply_phase_map: null });
    // Uncrossed again, it says so and stays open while it is in use.
    await waitFor(() => expect(within(disclosure).queryByText("Crossed")).not.toBeInTheDocument());
    expect(disclosure.open).toBe(true);
  });

  it("is open from the start on a feed whose phases cross, its summary saying so", async () => {
    const crossed = { ...SITE_DETAIL, devices: SITE_DETAIL.devices.map((d) => (d.id === 21 ? { ...d, supply_phase_map: { L1: "L3", L2: "L2", L3: "L1" } } : d)) };
    await open(() => ({}), crossed);
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    const disclosure = within(inspector()).getByText("Phases cross on this feed").closest("details")!;
    expect(disclosure.open).toBe(true);
    expect(within(disclosure.querySelector("summary")!).getByText("Crossed")).toBeInTheDocument();
    expect((within(disclosure).getByLabelText("L1 from") as HTMLSelectElement).value).toBe("L3");
  });

  it("builds each change from the map and supply as the change before left them", async () => {
    const { state, writes } = await open((state) => ({ "PUT /devices/21": storeDevice(state, 21) }));
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    const map = within(inspector()).getByRole("group", { name: "Phases from the supply" });
    // A swap, then a supply chosen and a second swap, before the first has been answered.
    void fireEvent.change(within(map).getByLabelText("L1 from"), { target: { value: "L2" } });
    void fireEvent.change(within(inspector()).getByLabelText("Fed from"), { target: { value: "n:31" } });
    void fireEvent.change(within(map).getByLabelText("L2 from"), { target: { value: "L3" } });
    await waitFor(() => expect(writes()).toHaveLength(3));
    await settle();
    expect(writes().map((write) => (write.body as Device).supply_phase_map)).toEqual([
      { L1: "L2", L2: "L1", L3: "L3" },
      { L1: "L2", L2: "L1", L3: "L3" },
      { L1: "L2", L2: "L3", L3: "L1" },
    ]);
    expect(state.site.devices[1]).toMatchObject({ supply_node_id: 31, supply_phase_map: { L1: "L2", L2: "L3", L3: "L1" } });
  });

  it("names the site's own phases", async () => {
    const site = { ...SITE_DETAIL, phase_names: ["R", "S", "T"] };
    await open(() => ({}), site);
    await fireEvent.click(screen.getByRole("button", { name: "Hob" }));
    await settle();
    const map = within(inspector()).getByRole("group", { name: "Phases from the supply" });
    expect(within(map).getAllByRole("combobox").map((s) => s.getAttribute("value") ?? (s as HTMLSelectElement).value)).toEqual(["R", "S", "T"]);
    expect(within(map).getByLabelText("T from")).toBeInTheDocument();
  });
});

describe("Supply equipment", () => {
  it("lists each node with what feeds it, and edits a selected one in the inspector", async () => {
    const { writes } = await open((state) => ({ "PUT /nodes/31": storeNode(state, 31) }), SITE_DETAIL, "equipment");
    const list = screen.getByRole("region", { name: "Supply equipment" });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "Grid connection fed from nothing",
      "Box Backup unit, fed from Grid connection Second power source",
      "Battery connected into Box Second power source Backed up",
    ]);

    const box = within(list).getByRole("button", { name: "Box" });
    await fireEvent.click(box);
    await settle();
    expect(box).toHaveAttribute("aria-pressed", "true");
    expect(box.closest("li")).toHaveClass("selected");
    expect(within(inspector()).getByRole("heading", { name: "Box" })).toBeInTheDocument();
    expect(within(inspector()).getAllByRole("definition").map((d) => d.textContent?.trim())).toEqual(["Backup unit", "No RCD"]);
    expect(within(inspector()).getByText("Second power source")).toBeInTheDocument();
    expect(field("Fed from").value).toBe("n:30");
    expect(options(field("Fed from"))).toEqual([
      ["Hall", ["RCD 1", "1 Kitchen", "Hob", "3 Garden", "Main switch"]],
      ["Supply equipment", ["Grid connection", "Battery"]],
    ]);

    const name = within(inspector()).getByLabelText("Name") as HTMLInputElement;
    await fireEvent.input(name, { target: { value: "Backup box" } });
    await fireEvent.change(name);
    await settle();
    expect(writes()[0]).toEqual({
      method: "PUT",
      path: "/nodes/31",
      body: { kind: "backup_unit", name: "Backup box", details: "", supply_device_id: null, supply_node_id: 30, supply_phase_map: null },
    });
    expect(await within(list).findByRole("button", { name: "Backup box" })).toBeInTheDocument();
    const details = within(inspector()).getByLabelText("Details") as HTMLTextAreaElement;
    await fireEvent.input(details, { target: { value: "In the garage" } });
    await fireEvent.change(details);
    await settle();
    await fireEvent.change(field("Fed from"), { target: { value: "d:24" } });
    await settle();
    await waitFor(() => expect(field("Fed from").value).toBe("d:24"));
    const map = within(inspector()).getByRole("group", { name: "Phases from the supply" });
    await fireEvent.change(within(map).getByLabelText("L3 from"), { target: { value: "L1" } });
    await settle();
    await fireEvent.change(field("Kind"), { target: { value: "inverter" } });
    await settle();
    expect(writes().slice(1).map((write) => write.body)).toEqual([
      expect.objectContaining({ details: "In the garage" }),
      expect.objectContaining({ supply_device_id: 24, supply_node_id: null }),
      expect.objectContaining({ supply_phase_map: { L1: "L3", L2: "L2", L3: "L1" } }),
      expect.objectContaining({ kind: "inverter" }),
    ]);
    expect(await within(inspector()).findByLabelText("Connected into")).toBeInTheDocument();
    expect(within(list).getByText("Inverter, connected into Main switch")).toBeInTheDocument();
  });

  it("builds each change to equipment from it as the change before left it", async () => {
    const { writes } = await open((state) => ({ "PUT /nodes/31": storeNode(state, 31) }), SITE_DETAIL, "equipment");
    await fireEvent.click(screen.getByRole("button", { name: "Box" }));
    await settle();
    const name = within(inspector()).getByLabelText("Name") as HTMLInputElement;
    const details = within(inspector()).getByLabelText("Details") as HTMLTextAreaElement;
    void fireEvent.input(name, { target: { value: "Backup box" } });
    void fireEvent.change(name);
    void fireEvent.input(details, { target: { value: "In the garage" } });
    void fireEvent.change(details);
    const map = within(inspector()).getByRole("group", { name: "Phases from the supply" });
    void fireEvent.change(within(map).getByLabelText("L1 from"), { target: { value: "L2" } });
    void fireEvent.change(within(map).getByLabelText("L2 from"), { target: { value: "L3" } });
    await waitFor(() => expect(writes()).toHaveLength(4));
    await settle();
    expect(writes()[1]!.body).toMatchObject({ name: "Backup box", details: "In the garage" });
    expect(writes()[3]!.body).toMatchObject({ name: "Backup box", details: "In the garage", supply_phase_map: { L1: "L2", L2: "L3", L3: "L1" } });
  });

  it("adds equipment, selects it, and removes it", async () => {
    const roof: SupplyNode = { ...SITE_DETAIL.nodes[1]!, id: 32, kind: "microinverters", name: "Roof", supply_node_id: null, second_source: false };
    const { writes } = await open((state) => ({
      "POST /sites/3/nodes": () => {
        state.site = { ...state.site, nodes: [...state.site.nodes, roof] };
        return { status: 201, body: roof };
      },
      "DELETE /nodes/32": () => {
        state.site = { ...state.site, nodes: state.site.nodes.filter((n) => n.id !== 32) };
        return undefined;
      },
    }), SITE_DETAIL, "equipment");
    const list = screen.getByRole("region", { name: "Supply equipment" });
    await fireEvent.change(within(list).getByLabelText("Kind"), { target: { value: "microinverters" } });
    await settle();
    const name = within(list).getByLabelText("Name") as HTMLInputElement;
    await fireEvent.input(name, { target: { value: "Roof" } });
    await fireEvent.click(within(list).getByRole("button", { name: "Add equipment" }));
    await settle();
    expect(writes()[0]).toEqual({
      method: "POST",
      path: "/sites/3/nodes",
      body: { kind: "microinverters", name: "Roof", details: "", supply_device_id: null, supply_node_id: null, supply_phase_map: null },
    });
    expect(await within(list).findByText("Microinverters, not connected")).toBeInTheDocument();
    await waitFor(() => expect(within(inspector()).getByRole("heading", { name: "Roof" })).toBeInTheDocument());
    expect(name.value).toBe("");
    expect(within(inspector()).getByLabelText("Connected into")).toHaveValue("");

    await fireEvent.click(within(inspector()).getByRole("button", { name: "Delete the equipment" }));
    await settle();
    expect(writes()[1]).toEqual({ method: "DELETE", path: "/nodes/32", body: undefined });
    await waitFor(() => expect(within(list).queryByText("Roof")).not.toBeInTheDocument());
  });

  it("keeps the name when the equipment is refused, and says when there is none", async () => {
    await open(() => ({ "POST /sites/3/nodes": refuse(422, "invalid") }), { ...SITE_DETAIL, nodes: [] }, "equipment");
    const list = screen.getByRole("region", { name: "Supply equipment" });
    expect(within(list).getByText(/^None yet/)).toBeInTheDocument();
    const name = within(list).getByLabelText("Name") as HTMLInputElement;
    await fireEvent.input(name, { target: { value: "Meter" } });
    await fireEvent.click(within(list).getByRole("button", { name: "Add equipment" }));
    await settle();
    expect(await screen.findByRole("alert")).toHaveTextContent("Some of that is not valid.");
    expect(name.value).toBe("Meter");
    // With no equipment, a device's supply offers devices only.
    cleanup();
    await open(() => ({}), { ...SITE_DETAIL, nodes: [] });
    await fireEvent.click(screen.getByRole("button", { name: "1 Kitchen" }));
    await settle();
    expect(options(field("Fed from")).map(([label]) => label)).toEqual(["Hall"]);
  });

  it("names a node fed from a device, or a source connected into a node, or protected by an RCD", async () => {
    const nodes: SupplyNode[] = [
      ...SITE_DETAIL.nodes.filter((n) => n.kind !== "battery"),
      { ...SITE_DETAIL.nodes[0]!, id: 33, kind: "battery", name: "", supply_node_id: 31, backed_up: true },
      { ...SITE_DETAIL.nodes[0]!, id: 34, kind: "meter", name: "Sub-meter", supply_device_id: 21, protecting_device_id: 20, group_colour: "#e8a33d" },
    ];
    await open(() => ({}), { ...SITE_DETAIL, nodes }, "equipment");
    const list = screen.getByRole("region", { name: "Supply equipment" });
    expect(within(list).getByText("connected into Box")).toBeInTheDocument();
    expect(within(list).getByText("Meter, fed from 1 Kitchen")).toBeInTheDocument();
    await fireEvent.click(within(list).getByRole("button", { name: "Battery" }));
    await settle();
    expect(within(inspector()).getByText("Backed up")).toBeInTheDocument();
    expect(within(inspector()).queryByText("Second power source")).not.toBeInTheDocument();
    await fireEvent.click(within(list).getByRole("button", { name: "Sub-meter" }));
    await settle();
    expect(within(inspector()).getAllByRole("definition")[1]).toHaveTextContent("RCD 1");
    expect(within(inspector()).queryByText("Backed up")).not.toBeInTheDocument();
    // Supply equipment has no label: its edge is its group's colour, and its title says what protects it.
    expect(field("Fed from")).toHaveAttribute("title", "Protected by RCD 1");
    expect(field("Fed from").style.borderLeft).toBe("6px solid rgb(232, 163, 61)");
    await fireEvent.click(within(list).getByRole("button", { name: "Battery" }));
    await settle();
    expect(field("Connected into")).toHaveAttribute("title", "Protected by no RCD");
    expect(field("Connected into").style.borderLeft).toBe("6px solid var(--line)");
  });
});
