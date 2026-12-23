/**
 * The site editor's state: the site as the API last answered it, what is selected, and the
 * error to show. Every derived value it holds comes from the API's answer, so the drawing, the
 * inspector and the circuit table never compute protection, groups, colours, phases or
 * numbering themselves.
 */

import {
  ApiError,
  type Api,
  type Change as Recorded,
  type CupboardDetail,
  type Device,
  type DeviceIn,
  type NodeIn,
  type Panel,
  type PanelIn,
  type Row,
  type RowIn,
  type SiteDetail,
  type SiteUpdate,
  type SupplyNode,
} from "./api";
import { deviceBody, forKind, nodeBody, panelBody, rowBody } from "./bodies";
import { batchText } from "./changes";
import { DEFAULTS } from "./limits";
import { errorMessage } from "./errors";
import { ChangeRunner } from "./runner.svelte";
import { settings } from "./settings";
import { deviceTitle, nodeTitle } from "./words";

/** What is selected: a device, row, panel or node by id, or a free module to put a device on. */
export type Selection =
  | { kind: "device" | "row" | "panel" | "node" | "cupboard"; id: number }
  | { kind: "slot"; rowId: number; position: number }
  | null;

/** The kinds of record a link can select in the editor. */
type Linkable = "device" | "row" | "panel" | "node";

/** The address of a site's editor with a device, row, panel or node selected, on the tab that
 * shows it: `#/sites/3?select=device:20`, or `#/sites/3/equipment?select=node:4`. */
export const selectHref = (siteId: number, kind: Linkable, id: number): string =>
  `#/sites/${siteId}${kind === "node" ? "/equipment" : ""}?select=${kind}:${id}`;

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
  /** Why the site could not be fetched when the page opened, as a sentence; empty when it was. */
  failed = $state("");
  /** Whether the site was not there when the page opened: deleted, or never made. */
  gone = $state(false);
  /** How many changes have been asked for, so only the last one asked for says what it did. */
  private asked = 0;
  /** The changes, and the fetch after each, in turns, with the policy every page's changes share. */
  private readonly changes = new ChangeRunner(async () => {
    this.site = await this.api.site(this.id);
    await this.findUndoAndRedo();
  });
  /**
   * What undo would revert, in words: the site's newest batch of changes not yet undone, found
   * whenever the site is fetched. Null when nothing is left to undo but the site's creation;
   * undefined while it is not known: before it is found, or when it could not be.
   */
  undoable = $state<string | null | undefined>(undefined);
  /**
   * What redo would bring back, in words: the batch undone last, while nothing was changed
   * since; null when there is none, undefined while it is not known.
   */
  redoable = $state<string | null | undefined>(undefined);
  /** How many times what undo and redo would do has been looked for, so only the last answer counts. */
  private looked = 0;
  /**
   * What the last change did, in words: what was added, saved, moved or deleted, what an undo
   * reverted, and which labels it renumbered; empty while a change is on its way.
   */
  notice = $state("");
  /**
   * Counts the hand-offs of the focus to the inspector: every selection, every removal, which
   * takes away the control that had the focus, and a fetch that lets editing go on again. The
   * inspector takes the focus whenever it moves on, at `focusInto`.
   */
  handoffs = $state(0);
  /**
   * The hand-offs acted on. One made while no inspector is shown (on the devices tab) waits for
   * the next inspector shown; one made before an inspector was last shown has been acted on.
   */
  handled = 0;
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
    return this.changes.busy;
  }

  /** Why the last action failed, as a sentence; empty when it did not. */
  get error(): string {
    return this.failed || this.changes.error;
  }

  /**
   * Why the site could not be fetched again after a change, as a sentence; empty when it was.
   * While it is not empty the editor's copy may be out of date, so every change is refused
   * without being sent until `retry` fetches the site.
   */
  get stale(): string {
    return this.changes.stale;
  }

  /** Whether the last change was refused because the site changed meanwhile, and can be made again. */
  get repeatable(): boolean {
    return this.changes.repeatable;
  }

  /** Fetch the site, or say why it could not be fetched. */
  async load(): Promise<void> {
    try {
      this.site = await this.api.site(this.id);
      await this.findUndoAndRedo();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) this.gone = true;
      else this.failed = errorMessage(failure);
    }
  }

  /**
   * Fetch the site again after a fetch failed, once the changes before it are done; when it is
   * fetched, the inspector takes the focus from the button that asked. A selection whose record
   * has gone selects nothing in the drawing and shows nothing in the inspector, and ids are never
   * reused, so it is left.
   */
  async retry(): Promise<void> {
    if (await this.changes.retry()) this.handoff("heading");
  }

  /**
   * Make a change once the changes before it are done, then fetch the site, so every derived
   * value shown is the API's (`ChangeRunner.run`), and say what it did: `said`, of its answer,
   * and which labels it renumbered, whose stickers on the board are then out of date. Answers
   * the change's own answer, or undefined when it was refused or held back.
   */
  async run<T>(change: () => Promise<T>, said: string | ((answer: T) => string) = "Saved."): Promise<T | undefined> {
    this.notice = "";
    const ticket = ++this.asked;
    let before: Device[] = [];
    const made = await this.changes.run(async () => {
      before = this.site?.devices ?? [];
      return { answer: await change() };
    });
    if (!made) return undefined;
    // Said only for the last change asked for, and once the site it describes has been fetched.
    if (ticket === this.asked && !this.stale) {
      const what = typeof said === "function" ? said(made.answer) : said;
      this.notice = [what, renumbered(before, this.site?.devices ?? [])].filter(Boolean).join(" ");
    }
    return made.answer;
  }

  /**
   * Make the last change refused because the site changed meanwhile again, as a function of the
   * site as fetched since. The button that asked goes as the change is queued, so the inspector
   * takes the focus.
   */
  async again(): Promise<void> {
    this.notice = "";
    const made = this.changes.again();
    this.handoff("heading");
    await made;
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
    await this.run(
      () => this.api.undo(this.id, this.revision),
      (changes) => `Undone: ${batchText(changes, this.site ?? undefined)}.`,
    );
  }

  /**
   * Bring back the batch of changes undone last, and say what it brought back; when the site
   * changed since, `run` fetches it again and nothing is redone.
   */
  async redo(): Promise<void> {
    await this.run(
      () => this.api.redo(this.id, this.revision),
      (changes) => `Redone: ${batchText(changes, this.site ?? undefined)}.`,
    );
  }

  /** Find what undo would revert and redo would bring back, as the API says (`undoable`, `redoable`). */
  private async findUndoAndRedo(): Promise<void> {
    const ticket = ++this.looked;
    const words = async (next: Promise<Recorded[]>): Promise<string | null | undefined> => {
      try {
        const batch = await next;
        return batch.length > 0 ? batchText(batch, this.site ?? undefined) : null;
      } catch {
        return undefined;
      }
    };
    const [undoable, redoable] = await Promise.all([words(this.api.nextUndo(this.id)), words(this.api.nextRedo(this.id))]);
    if (ticket !== this.looked) return;
    this.undoable = undoable;
    this.redoable = redoable;
  }

  /**
   * Change some of the site's settings: every setting as the site holds it when the change's
   * turn comes, `change` on top, from the revision fetched then.
   */
  saveSettings(change: Change<SiteDetail, SiteUpdate>): Promise<SiteDetail | undefined> {
    return this.run(async () => {
      const current = this.site!;
      return { ...current, ...(await this.api.updateSite(this.id, settings(current, apply(change, current)))) };
    }, "Saved the site's settings.");
  }

  /** Add a panel last in a cupboard, or in a new cupboard of its own named after it, and select it. */
  async addPanel(name: string, cupboardId: number | null = null): Promise<boolean> {
    const body: PanelIn = { name, cupboard_id: cupboardId, position: null, module_width_mm: DEFAULTS.moduleWidth, numbering: "sequential" };
    const panel = await this.run(() => this.api.createPanel(this.id, body, this.revision), (made) => `Added the panel ${made.name}.`);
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
   * Move a panel one place earlier (-1) or later (1) among its cupboard's panels, from where it
   * is when the change's turn comes, so moves asked for in quick succession add up; one that
   * would take it past either end then, or a panel gone by then, is left out.
   */
  async movePanel(panel: Panel, by: -1 | 1): Promise<void> {
    await this.run(
      async () => {
        const current = this.panel(panel.id);
        const cupboard = this.site!.cupboards.find((each) => each.id === current?.cupboard_id);
        const ids = cupboard?.panel_ids ?? [];
        const order = swap(ids, ids.indexOf(panel.id), by);
        if (order && cupboard) await this.api.orderPanels(cupboard.id, order, this.revision);
        return order !== null;
      },
      (moved) => (moved ? `Moved the panel ${panel.name} ${by < 0 ? "earlier" : "later"}.` : ""),
    );
  }

  /** Rename a cupboard, leaving it where it is. */
  renameCupboard(cupboard: CupboardDetail, name: string): Promise<CupboardDetail | undefined> {
    return this.run(async () => {
      await this.api.updateCupboard(cupboard.id, { name, position: null }, this.revision);
      return { ...cupboard, name: name.trim() };
    }, `Renamed the cupboard to ${name.trim()}.`);
  }

  /**
   * Move a cupboard one place earlier (-1) or later (1) among the site's cupboards, from where it
   * is when the change's turn comes; past either end, or once gone, it is left out.
   */
  async moveCupboard(cupboard: CupboardDetail, by: -1 | 1): Promise<void> {
    await this.run(
      async () => {
        const ids = this.site!.cupboards.map((each) => each.id);
        const order = swap(ids, ids.indexOf(cupboard.id), by);
        if (order) await this.api.orderCupboards(this.id, order, this.revision);
        return order !== null;
      },
      (moved) => (moved ? `Moved the cupboard ${cupboard.name} ${by < 0 ? "earlier" : "later"}.` : ""),
    );
  }

  /** Delete a cupboard that holds no panel, with its warning stickers, once confirmed. */
  async removeCupboard(cupboard: CupboardDetail): Promise<void> {
    if (!this.ask(`Delete the cupboard ${cupboard.name} with its warning stickers?`)) return;
    await this.removed(() => this.api.deleteCupboard(cupboard.id, this.revision), `Deleted the cupboard ${cupboard.name}.`);
  }

  /** Delete a panel with its rows and their devices, once confirmed. */
  async removePanel(panel: Panel): Promise<void> {
    if (!this.ask(`Delete the panel ${panel.name} with its rows and the devices on them?`)) return;
    await this.removed(() => this.api.deletePanel(panel.id, this.revision), `Deleted the panel ${panel.name}.`);
  }

  /** Add a row under a panel's others, as wide and as tall as its last one, and select it. */
  async addRow(panel: Panel): Promise<void> {
    const last = panel.rows.at(-1);
    const body: RowIn = { position: null, modules: last?.modules ?? 12, label_height_mm: last?.label_height_mm ?? DEFAULTS.labelHeight, print: true };
    const row = await this.run(
      () => this.api.createRow(panel.id, body, this.revision),
      (made) => `Added row ${(this.row(made.id)?.index ?? panel.rows.length) + 1} to ${panel.name}.`,
    );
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
    await this.run(
      async () => {
        const now = this.row(place.row.id);
        const order = now && swap(now.panel.rows.map((row) => row.id), now.index, by);
        if (order) await this.api.orderRows(now.panel.id, order, this.revision);
        return Boolean(order);
      },
      (moved) => {
        const now = this.row(place.row.id);
        return moved && now ? `Moved the row ${by < 0 ? "up" : "down"}; it is row ${now.index + 1} of ${now.panel.name}.` : "";
      },
    );
  }

  /** Delete a row with its devices, once confirmed. */
  async removeRow(place: RowPlace): Promise<void> {
    if (!this.ask(`Delete row ${place.index + 1} of ${place.panel.name} and the devices on it?`)) return;
    await this.removed(() => this.api.deleteRow(place.row.id, this.revision), `Deleted row ${place.index + 1} of ${place.panel.name}.`);
  }

  /** Add a device, and select it; answers whether it was added. */
  async addDevice(body: DeviceIn): Promise<boolean> {
    const device = await this.run(
      () => this.api.createDevice(this.id, forKind(body), this.revision),
      (made) => `Added ${deviceTitle(this.device(made.id) ?? made)}.`,
    );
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

  /**
   * Delete a device; what it fed loses its supply, so when it feeds anything the person is asked
   * first, and told afterwards what was left without one.
   */
  async removeDevice(device: Device): Promise<void> {
    await this.removeFeeding(deviceTitle(device), this.fed("device", device.id), () => this.api.deleteDevice(device.id, this.revision));
  }

  /** The names of what a device or node feeds, or what is connected into it. */
  private fed(kind: "device" | "node", id: number): string[] {
    const site = this.site!;
    const matches = (record: { supply_device_id: number | null; supply_node_id: number | null }) =>
      kind === "device" ? record.supply_device_id === id : record.supply_node_id === id;
    return [...site.devices.filter(matches).map(deviceTitle), ...site.nodes.filter(matches).map(nodeTitle)];
  }

  /**
   * Delete what is called `title`, which feeds what `fed` names: asking first when that is
   * anything, and saying afterwards what was left without a supply.
   */
  private async removeFeeding(title: string, fed: string[], deletion: () => Promise<void>): Promise<void> {
    const names = fed.length < 2 ? fed.join("") : `${fed.slice(0, -1).join(", ")} and ${fed.at(-1)}`;
    if (fed.length > 0 && !this.ask(`Delete ${title}? ${names} will be left without a supply.`)) return;
    const left = fed.length === 0 ? "" : ` ${names} ${fed.length === 1 ? "has" : "have"} no supply now.`;
    await this.removed(deletion, `Deleted ${title}.${left}`);
  }

  /** Add supply equipment, and select it; answers whether it was added. */
  async addNode(body: NodeIn): Promise<boolean> {
    const node = await this.run(() => this.api.createNode(this.id, body, this.revision), (made) => `Added ${nodeTitle(made)}.`);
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

  /**
   * Delete supply equipment; what it fed, or what was connected into it, loses its supply, so the
   * person is asked first, as for a device.
   */
  async removeNode(node: SupplyNode): Promise<void> {
    await this.removeFeeding(nodeTitle(node), this.fed("node", node.id), () => this.api.deleteNode(node.id, this.revision));
  }

  /** Select what was just added, which hands the inspector the focus. */
  private selectNew(selection: Selection): void {
    this.select(selection);
  }

  /**
   * Make a deletion, and hand the inspector the focus once it has gone through, the control
   * that asked for it having gone with the record; a refused one leaves the focus where it is.
   */
  private async removed(deletion: () => Promise<void>, said: string): Promise<void> {
    const done = await this.run(async () => {
      await deletion();
      return true;
    }, said);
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
    // A refusal is about what was selected before, so it is not said over what is selected now.
    this.changes.dismiss();
    this.handoff(into);
  }

  /**
   * Select what a link names, as a selection made here does, once the site is fetched; a record
   * the site does not hold, such as one deleted since the link was made, selects nothing, and
   * the editor says so.
   */
  open(selection: Selection): void {
    if (selection === null || selection.kind === "slot") return;
    const { kind, id } = selection;
    const held =
      kind === "device"
        ? this.device(id)
        : kind === "row"
          ? this.row(id)
          : kind === "panel"
            ? this.panel(id)
            : kind === "cupboard"
              ? this.cupboard(id)
              : this.node(id);
    if (held) {
      this.select(selection);
      return;
    }
    // Nothing to hand the focus to, so it stays where it is.
    this.selection = null;
    this.notice = `The ${kind === "node" ? "supply equipment" : kind} that link names is not in this site any more.`;
  }

  /** Whether the device, row, panel, node or cupboard `id` is the one selected. */
  isSelected(kind: "device" | "row" | "panel" | "node" | "cupboard", id: number): boolean {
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

  /** The cupboard with `id`, if the site has it. */
  cupboard(id: number): CupboardDetail | undefined {
    return this.site?.cupboards.find((cupboard) => cupboard.id === id);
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

/**
 * Which labels a change renumbered, as a sentence asking for them to be printed again; empty when
 * none was. A label counts when its device was there before and after, shows its cupboard's number
 * rather than a label of its own, and that number changed.
 */
export function renumbered(before: Device[], after: Device[]): string {
  const was: Record<number, Device> = Object.fromEntries(before.map((device) => [device.id, device]));
  const moved = after.flatMap((device) => {
    const old = was[device.id];
    if (!old || old.label !== null || device.label !== null || old.number === device.number) return [];
    return [`${old.number ?? "none"} → ${device.number ?? "none"}`];
  });
  if (moved.length === 0) return "";
  const labels = moved.length === 1 ? "1 label was" : `${moved.length} labels were`;
  return `${labels} renumbered (${moved.join(", ")}); print them again for the board.`;
}
