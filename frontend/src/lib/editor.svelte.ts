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

/** The kinds of record a link can select in the editor. */
type Linkable = "device" | "row" | "panel" | "node";

/** The address of a site's editor with a device, row, panel or node selected:
 * `#/sites/3?select=device:20`. */
export const selectHref = (siteId: number, kind: Linkable, id: number): string => `#/sites/${siteId}?select=${kind}:${id}`;

/** The record a link's `select` value names ("device:20"), or null for anything else. */
export function selectionOf(value: string | null): Selection {
  const match = /^(device|row|panel|node):(\d+)$/.exec(value ?? "");
  return match ? { kind: match[1] as Linkable, id: Number(match[2]) } : null;
}

/**
 * A change to a record: fields to put on top of it, or a function of the record as it is when
 * the change's turn comes, for a change relative to where it stands (a move, a swap of phases).
 */
export type Change<R, B> = Partial<B> | ((current: R) => Partial<B>);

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
  /** How many changes, or fetches after a failed one, are waiting their turn or on their way. */
  private pending = $state(0);
  /** The last task started, which the next waits for (`turn`). */
  private queue: Promise<void> = Promise.resolve();
  /** What the last undo reverted, in words; empty after any other action. */
  notice = $state("");
  /**
   * Counts the hand-offs of the focus to the inspector: every selection, every removal, which
   * takes away the control that had the focus, and a fetch that lets editing go on again. The
   * inspector takes the focus whenever it moves on, at `focusInto`.
   */
  handoffs = $state(0);
  /** Where the inspector puts the focus at a hand-off: its heading, or its form's first field. */
  focusInto: "heading" | "form" = "heading";

  /**
   * @param ask asks the person to confirm a deletion that takes more than one record with it,
   *   answering whether to go ahead
   */
  constructor(
    readonly api: Api,
    readonly id: number,
    readonly ask: (question: string) => boolean = (question) => confirm(question),
  ) {}

  /** Whether a change is waiting its turn or on its way to the API. */
  get busy(): boolean {
    return this.pending > 0;
  }

  /**
   * Why the site could not be fetched again after a change, as a sentence; empty when it was.
   * While it is not empty the editor's copy may be out of date, so every change is refused
   * without being sent until `retry` fetches the site.
   */
  stale = $state("");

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
   * A failure is said in `stale`, which holds back every change until a fetch succeeds.
   */
  private async reload(): Promise<void> {
    try {
      this.site = await this.api.site(this.id);
      this.stale = "";
    } catch (failure) {
      this.stale = errorMessage(failure);
    }
  }

  /**
   * Fetch the site again after a fetch failed, once the changes before it are done; when it is
   * fetched, the inspector takes the focus from the button that asked.
   */
  async retry(): Promise<void> {
    await this.turn(() => this.reload());
    if (this.stale === "") this.handoff("heading");
  }

  /**
   * Run `task` once the tasks before it are done. Each waits for the one before it to finish,
   * site fetched again, so each builds its body from what the one before left: two fields
   * changed in quick succession both stick, and answers cannot arrive out of order.
   */
  private async turn<T>(task: () => Promise<T>): Promise<T> {
    // With nothing before it, a task starts at once rather than a turn of the event loop later.
    const before = this.pending > 0 ? this.queue : null;
    this.pending++;
    let finished!: () => void;
    this.queue = new Promise((resolve) => (finished = resolve));
    if (before) await before;
    try {
      return await task();
    } finally {
      this.pending--;
      finished();
    }
  }

  /**
   * Make a change once the changes before it are done, then fetch the site, so every derived
   * value shown is the API's. A refused change is said in `error` until another change is asked
   * for; one refused because the site changed meanwhile, because what it changes is gone, or
   * because an order does not match, fetches the site too, so a retry starts from what is
   * there. A change made whose fetch fails is still made: it answers as made, and `stale` says
   * the site could not be fetched. Answers the change's own answer, or undefined when it was
   * refused or held back.
   */
  async run<T>(change: () => Promise<T>): Promise<T | undefined> {
    // Cleared as the change is queued, so a refusal of the change before it stays in view.
    this.error = "";
    this.notice = "";
    return this.turn(async () => {
      if (this.stale) return undefined;
      let answer: T;
      try {
        answer = await change();
      } catch (failure) {
        this.error = errorMessage(failure);
        if (failure instanceof ApiError && (STALE.includes(failure.message) || failure.status === 404)) await this.reload();
        return undefined;
      }
      await this.reload();
      return answer;
    });
  }

  /**
   * The site's revision as last fetched, which every write to its records carries: read when
   * a change's turn comes, after the change before it fetched the site again.
   */
  private get revision(): number {
    return this.site!.revision;
  }

  /**
   * Revert the site's newest batch of changes as last fetched, and say what it reverted; when
   * the site changed since, `run` fetches it again and nothing is reverted.
   */
  async undo(): Promise<void> {
    const changes = await this.run(() => this.api.undo(this.id, this.revision));
    if (changes) this.notice = `Undone: ${changes.map(describe).join("; ")}.`;
  }

  /**
   * Change the site's settings, as edited from the site at `revision`; the API refuses them
   * with `site_changed` if the site moved on since, and `run` then fetches it again.
   */
  saveSettings(settings: SiteIn, revision: number): Promise<unknown> {
    return this.run(() => this.api.updateSite(this.id, { ...settings, revision }));
  }

  /** Add a panel after the others, and select it. */
  async addPanel(name: string): Promise<boolean> {
    const body: PanelIn = { name, position: null, module_width_mm: 17.5, numbering: "sequential" };
    const panel = await this.run(() => this.api.createPanel(this.id, body, this.revision));
    if (panel) this.selectNew({ kind: "panel", id: panel.id });
    return panel !== undefined;
  }

  /** Change a panel's settings: its fields as stored when the change's turn comes, `change` on top. */
  savePanel(panel: Panel, change: Change<Panel, PanelIn>): Promise<Panel | undefined> {
    return this.run(() => {
      const current = this.panel(panel.id) ?? panel;
      return this.api.updatePanel(panel.id, { ...panelBody(current), ...apply(change, current) }, this.revision);
    });
  }

  /**
   * Move a panel one place earlier (-1) or later (1) among the site's panels, from where it is
   * when the change's turn comes, so moves asked for in quick succession add up; one that would
   * take it past either end then, or a panel gone by then, is left out.
   */
  async movePanel(panel: Panel, by: -1 | 1): Promise<void> {
    await this.run(async () => {
      const ids = this.site!.panels.map((each) => each.id);
      const order = swap(ids, ids.indexOf(panel.id), by);
      if (order) await this.api.orderPanels(this.id, order, this.revision);
    });
  }

  /** Delete a panel with its rows and their devices, once confirmed. */
  async removePanel(panel: Panel): Promise<void> {
    if (!this.ask(`Delete the panel ${panel.name} with its rows and the devices on them?`)) return;
    await this.removed(() => this.api.deletePanel(panel.id, this.revision));
  }

  /** Add a row under a panel's others, as wide and as tall as its last one, and select it. */
  async addRow(panel: Panel): Promise<void> {
    const last = panel.rows.at(-1);
    const body: RowIn = { position: null, modules: last?.modules ?? 12, label_height_mm: last?.label_height_mm ?? 57, print: true };
    const row = await this.run(() => this.api.createRow(panel.id, body, this.revision));
    if (row) this.selectNew({ kind: "row", id: row.id });
  }

  /** Change a row's settings: its fields as stored when the change's turn comes, `change` on top. */
  saveRow(row: Row, change: Change<Row, RowIn>): Promise<Row | undefined> {
    return this.run(() => {
      const current = this.row(row.id)?.row ?? row;
      return this.api.updateRow(row.id, { ...rowBody(current), ...apply(change, current) }, this.revision);
    });
  }

  /**
   * Move a row one place up (-1) or down (1) in its panel, from where it is when the change's
   * turn comes, as `movePanel` moves a panel.
   */
  async moveRow(place: RowPlace, by: -1 | 1): Promise<void> {
    await this.run(async () => {
      const now = this.row(place.row.id);
      const order = now && swap(now.panel.rows.map((row) => row.id), now.index, by);
      if (order) await this.api.orderRows(now.panel.id, order, this.revision);
    });
  }

  /** Delete a row with its devices, once confirmed. */
  async removeRow(place: RowPlace): Promise<void> {
    if (!this.ask(`Delete row ${place.index + 1} of ${place.panel.name} and the devices on it?`)) return;
    await this.removed(() => this.api.deleteRow(place.row.id, this.revision));
  }

  /** Add a device, and select it; answers whether it was added. */
  async addDevice(body: DeviceIn): Promise<boolean> {
    const device = await this.run(() => this.api.createDevice(this.id, forKind(body), this.revision));
    if (device) this.selectNew({ kind: "device", id: device.id });
    return device !== undefined;
  }

  /**
   * Change a device: its fields as stored when the change's turn comes, `change` on top,
   * without what its kind does not take.
   */
  saveDevice(device: Device, change: Change<Device, DeviceIn>): Promise<Device | undefined> {
    return this.run(() => {
      const current = this.device(device.id) ?? device;
      return this.api.updateDevice(device.id, forKind({ ...deviceBody(current), ...apply(change, current) }), this.revision);
    });
  }

  /** Delete a device; what it fed loses its supply. */
  async removeDevice(device: Device): Promise<void> {
    await this.removed(() => this.api.deleteDevice(device.id, this.revision));
  }

  /** Add supply equipment, and select it; answers whether it was added. */
  async addNode(body: NodeIn): Promise<boolean> {
    const node = await this.run(() => this.api.createNode(this.id, body, this.revision));
    if (node) this.selectNew({ kind: "node", id: node.id });
    return node !== undefined;
  }

  /** Change supply equipment: its fields as stored when the change's turn comes, `change` on top. */
  saveNode(node: SupplyNode, change: Change<SupplyNode, NodeIn>): Promise<SupplyNode | undefined> {
    return this.run(() => {
      const current = this.node(node.id) ?? node;
      return this.api.updateNode(node.id, { ...nodeBody(current), ...apply(change, current) }, this.revision);
    });
  }

  /** Delete supply equipment; what it fed, or what was connected into it, loses its supply. */
  async removeNode(node: SupplyNode): Promise<void> {
    await this.removed(() => this.api.deleteNode(node.id, this.revision));
  }

  /** Select what was just added, which hands the inspector the focus. */
  private selectNew(selection: Selection): void {
    this.select(selection);
  }

  /**
   * Make a deletion, and hand the inspector the focus once it has gone through, the control
   * that asked for it having gone with the record; a refused one leaves the focus where it is.
   */
  private async removed(deletion: () => Promise<void>): Promise<void> {
    const done = await this.run(async () => {
      await deletion();
      return true;
    });
    if (done) this.handoff("heading");
  }

  /** Have the inspector take the focus, at its heading or its form's first field. */
  private handoff(into: "heading" | "form"): void {
    this.focusInto = into;
    this.handoffs++;
  }

  /**
   * Select something, or nothing, and hand the inspector the focus: at its heading, or, for a
   * free module chosen to add a device at, the first field of its form.
   */
  select(selection: Selection, into: "heading" | "form" = "heading"): void {
    this.selection = selection;
    this.handoff(into);
  }

  /**
   * Select what a link names, as a selection made here does, once the site is fetched; a record
   * the site does not hold, such as one deleted since the link was made, selects nothing.
   */
  open(selection: Selection): void {
    if (selection === null || selection.kind === "slot") return;
    const { kind, id } = selection;
    const held = kind === "device" ? this.device(id) : kind === "row" ? this.row(id) : kind === "panel" ? this.panel(id) : this.node(id);
    if (held) this.select(selection);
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

/** The refusals that mean the editor's copy of the site is out of date. */
const STALE = ["site_changed", "bad_order"];

/** The fields `change` sets on `current`. */
function apply<R, B>(change: Change<R, B>, current: R): Partial<B> {
  return typeof change === "function" ? change(current) : change;
}

/**
 * `ids` with the one at `index` swapped with its neighbour `by` places along, or null when
 * either is not there.
 */
function swap(ids: number[], index: number, by: -1 | 1): number[] | null {
  const other = index + by;
  if (index < 0 || other < 0 || other >= ids.length) return null;
  const order = [...ids];
  [order[index], order[other]] = [order[other]!, order[index]!];
  return order;
}
