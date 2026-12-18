/**
 * The site editor's state: the site as the API last answered it, what is selected, and the
 * error to show. Every derived value it holds comes from the API's answer, so the drawing, the
 * inspector and the circuit table never compute protection, groups, colours, phases or
 * numbering themselves.
 */

import {
  ApiError,
  type Api,
  type Device,
  type DeviceIn,
  type NodeIn,
  type Panel,
  type PanelIn,
  type Row,
  type RowIn,
  type SiteDetail,
  type SiteIn,
  type SupplyNode,
} from "./api";
import { deviceBody, forKind, nodeBody, panelBody, rowBody } from "./bodies";
import { describe } from "./changes";
import { errorMessage } from "./errors";

/** What is selected: a device, row, panel or node by id, or a free module to put a device on. */
export type Selection =
  | { kind: "device" | "row" | "panel" | "node"; id: number }
  | { kind: "slot"; rowId: number; position: number }
  | null;

/** Where a row is: its panel and its place among the panel's rows, from 0. */
export interface RowPlace {
  row: Row;
  panel: Panel;
  index: number;
}

/** One site being edited. */
export class SiteEditor {
  site = $state<SiteDetail | null>(null);
  selection = $state<Selection>(null);
  /** Why the last action failed, as a sentence; empty when it did not. */
  error = $state("");
  /** Whether a change is on its way to the API. */
  busy = $state(false);
  /** What the last undo reverted, in words; empty after any other action. */
  notice = $state("");

  /**
   * @param ask asks the person to confirm a deletion that takes more than one record with it,
   *   answering whether to go ahead
   */
  constructor(
    readonly api: Api,
    readonly id: number,
    readonly ask: (question: string) => boolean = (question) => confirm(question),
  ) {}

  /** Fetch the site, or say why it could not be fetched. */
  async load(): Promise<void> {
    try {
      this.site = await this.api.site(this.id);
    } catch (failure) {
      this.error = errorMessage(failure);
    }
  }

  /**
   * Fetch the site again. A selection whose device, row or panel has gone selects nothing in
   * the drawing and shows nothing in the inspector, and ids are never reused, so it is left.
   */
  private async reload(): Promise<void> {
    this.site = await this.api.site(this.id);
  }

  /**
   * Make a change, then fetch the site, so every derived value shown is the API's. A refused
   * change is said in `error`; one refused because the site changed meanwhile, or because what
   * it changes is gone, fetches the site too, so a retry starts from what is there. Answers the
   * change's own answer, or undefined when it failed.
   */
  async run<T>(change: () => Promise<T>): Promise<T | undefined> {
    this.busy = true;
    this.error = "";
    this.notice = "";
    try {
      const answer = await change();
      await this.reload();
      return answer;
    } catch (failure) {
      this.error = errorMessage(failure);
      if (failure instanceof ApiError && (failure.message === "site_changed" || failure.status === 404)) {
        await this.reload().catch(() => undefined);
      }
      return undefined;
    } finally {
      this.busy = false;
    }
  }

  /** Revert the site's newest batch of changes, and say what it reverted. */
  async undo(): Promise<void> {
    const changes = await this.run(() => this.api.undo(this.id));
    if (changes) this.notice = `Undone: ${changes.map(describe).join("; ")}.`;
  }

  /**
   * Change the site's settings from the revision the editor holds; the API refuses them with
   * `site_changed` if the site moved on, and `run` then fetches it again.
   */
  saveSettings(settings: SiteIn): Promise<unknown> {
    return this.run(() => this.api.updateSite(this.id, { ...settings, revision: this.site!.revision }));
  }

  /** Add a panel after the others, and select it. */
  async addPanel(name: string): Promise<boolean> {
    const body: PanelIn = { name, position: null, module_width_mm: 17.5, numbering: "sequential" };
    const panel = await this.run(() => this.api.createPanel(this.id, body));
    if (panel) this.select({ kind: "panel", id: panel.id });
    return panel !== undefined;
  }

  /** Change a panel's settings. */
  savePanel(panel: Panel, changes: Partial<PanelIn>): Promise<unknown> {
    return this.run(() => this.api.updatePanel(panel.id, { ...panelBody(panel), ...changes }));
  }

  /** Move a panel one place earlier (-1) or later (1) among the site's panels. */
  async movePanel(panel: Panel, by: -1 | 1): Promise<void> {
    const ids = this.site!.panels.map((each) => each.id);
    await this.run(() => this.api.orderPanels(this.id, swap(ids, ids.indexOf(panel.id), by)));
  }

  /** Delete a panel with its rows and their devices, once confirmed. */
  async removePanel(panel: Panel): Promise<void> {
    if (!this.ask(`Delete the panel ${panel.name} with its rows and the devices on them?`)) return;
    await this.run(() => this.api.deletePanel(panel.id));
  }

  /** Add a row under a panel's others, as wide and as tall as its last one, and select it. */
  async addRow(panel: Panel): Promise<void> {
    const last = panel.rows.at(-1);
    const body: RowIn = { position: null, modules: last?.modules ?? 12, label_height_mm: last?.label_height_mm ?? 57, print: true };
    const row = await this.run(() => this.api.createRow(panel.id, body));
    if (row) this.select({ kind: "row", id: row.id });
  }

  /** Change a row's settings. */
  saveRow(row: Row, changes: Partial<RowIn>): Promise<unknown> {
    return this.run(() => this.api.updateRow(row.id, { ...rowBody(row), ...changes }));
  }

  /** Move a row one place up (-1) or down (1) in its panel. */
  async moveRow(place: RowPlace, by: -1 | 1): Promise<void> {
    const ids = place.panel.rows.map((row) => row.id);
    await this.run(() => this.api.orderRows(place.panel.id, swap(ids, place.index, by)));
  }

  /** Delete a row with its devices, once confirmed. */
  async removeRow(place: RowPlace): Promise<void> {
    if (!this.ask(`Delete row ${place.index + 1} of ${place.panel.name} and the devices on it?`)) return;
    await this.run(() => this.api.deleteRow(place.row.id));
  }

  /** Add a device, and select it; answers whether it was added. */
  async addDevice(body: DeviceIn): Promise<boolean> {
    const device = await this.run(() => this.api.createDevice(this.id, forKind(body)));
    if (device) this.select({ kind: "device", id: device.id });
    return device !== undefined;
  }

  /** Change a device: its stored fields with `changes` on top, without what its kind does not take. */
  saveDevice(device: Device, changes: Partial<DeviceIn>): Promise<unknown> {
    return this.run(() => this.api.updateDevice(device.id, forKind({ ...deviceBody(device), ...changes })));
  }

  /** Delete a device; what it fed loses its supply. */
  async removeDevice(device: Device): Promise<void> {
    await this.run(() => this.api.deleteDevice(device.id));
  }

  /** Add supply equipment, and select it; answers whether it was added. */
  async addNode(body: NodeIn): Promise<boolean> {
    const node = await this.run(() => this.api.createNode(this.id, body));
    if (node) this.select({ kind: "node", id: node.id });
    return node !== undefined;
  }

  /** Change supply equipment: its stored fields with `changes` on top. */
  saveNode(node: SupplyNode, changes: Partial<NodeIn>): Promise<unknown> {
    return this.run(() => this.api.updateNode(node.id, { ...nodeBody(node), ...changes }));
  }

  /** Delete supply equipment; what it fed, or what was connected into it, loses its supply. */
  async removeNode(node: SupplyNode): Promise<void> {
    await this.run(() => this.api.deleteNode(node.id));
  }

  /** Select something, or nothing. */
  select(selection: Selection): void {
    this.selection = selection;
  }

  /** Whether the device, row, panel or node `id` is the one selected. */
  isSelected(kind: "device" | "row" | "panel" | "node", id: number): boolean {
    return this.selection?.kind === kind && this.selection.id === id;
  }

  /** The device with `id`, if the site has it. */
  device(id: number): Device | undefined {
    return this.site?.devices.find((device) => device.id === id);
  }

  /** The node with `id`, if the site has it. */
  node(id: number): SupplyNode | undefined {
    return this.site?.nodes.find((node) => node.id === id);
  }

  /** The panel with `id`, if the site has it. */
  panel(id: number): Panel | undefined {
    return this.site?.panels.find((panel) => panel.id === id);
  }

  /** The row with `id`, with its panel and place, if the site has it. */
  row(id: number): RowPlace | undefined {
    const places = (this.site?.panels ?? []).flatMap((panel) => panel.rows.map((row, index) => ({ row, panel, index })));
    return places.find((place) => place.row.id === id);
  }

  /** A row's devices, left to right: the API lists them in rail order. */
  devicesOn(rowId: number): Device[] {
    return this.site?.devices.filter((device) => device.row_id === rowId) ?? [];
  }
}

/** `ids` with the one at `index` swapped with its neighbour `by` places along. */
function swap(ids: number[], index: number, by: -1 | 1): number[] {
  const order = [...ids];
  [order[index], order[index + by]] = [order[index + by]!, order[index]!];
  return order;
}
