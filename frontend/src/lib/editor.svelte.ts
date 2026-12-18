/**
 * The site editor's state: the site as the API last answered it, what is selected, and the
 * error to show. Every derived value it holds comes from the API's answer, so the drawing, the
 * inspector and the circuit table never compute protection, groups, colours, phases or
 * numbering themselves.
 */

import type { Api, Device, Panel, Row, SiteDetail } from "./api";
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

  constructor(
    readonly api: Api,
    readonly id: number,
  ) {}

  /** Fetch the site, or say why it could not be fetched. */
  async load(): Promise<void> {
    try {
      this.site = await this.api.site(this.id);
    } catch (failure) {
      this.error = errorMessage(failure);
    }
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
