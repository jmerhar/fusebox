/** A fake API for the interface's tests: the real client, over a fetch that answers from a table. */

import type { Authenticator } from "@jmerhar/jigkit/passkeys";
import { waitFor } from "@testing-library/svelte";
import { vi } from "vitest";
import { Api, type Change, type CupboardDetail, type Device, type Me, type Site, type SiteDetail } from "./lib/api";

/**
 * An answer: a body for 200, or a status with a body (a code for a refusal), or a function of
 * the request's body answering either, at once or as a promise.
 */
export type Answer = unknown | { status: number; body?: unknown } | ((body: unknown) => unknown);

/** A refusal with the API's code. */
export const refuse = (status: number, detail: string) => ({ status, body: { detail } });

export const ME: Me = { id: 1, name: "Ana", login: "ana" };

/** An Api whose requests are answered from `answers`, keyed "METHOD /path", and recorded. */
export function fakeApi(answers: Record<string, Answer>) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  /** Every request's URL in full, with its query. */
  const urls: string[] = [];
  const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    urls.push(String(url));
    const path = String(url).replace(/^\/api/, "").split("?")[0]!;
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    let answer = answers[`${method} ${path}`];
    if (typeof answer === "function") answer = await (answer as (body: unknown) => unknown)(body);
    if (answer === undefined) return new Response(null, { status: 204 });
    const { status, body: payload } =
      answer && typeof answer === "object" && "status" in answer
        ? (answer as { status: number; body?: unknown })
        : { status: 200, body: answer };
    return new Response(payload === undefined ? null : JSON.stringify(payload), { status });
  });
  return { api: new Api("/api", fetcher as unknown as typeof fetch), calls, urls };
}

/** An authenticator that answers at once, with the given abilities. */
export function fakeAuthenticator(overrides: Partial<Authenticator> = {}): Authenticator {
  return {
    supported: () => true,
    autofill: async () => false,
    builtIn: async () => false,
    register: vi.fn(async () => ({ made: true })),
    authenticate: vi.fn(async () => ({ pressed: true })),
    cancel: vi.fn(),
    ...overrides,
  };
}

/** A site as the list shows it. */
export const SITE: Site = {
  id: 3,
  name: "Farmhouse",
  phase_names: ["L1", "L2", "L3"],
  show_details: true,
  show_phase: true,
  show_rating: true,
  default_template_id: 1,
  nudge_x_mm: 1.5,
  nudge_y_mm: -0.5,
  revision: 4,
  created_at: "2026-10-18T14:05:00Z",
  updated_at: "2026-10-18T14:05:00Z",
};

/** A cupboard as the site answers with it, with no warning or stickers unless `fields` give them. */
export function cupboard(fields: Partial<CupboardDetail> & Pick<CupboardDetail, "id" | "name" | "panel_ids">): CupboardDetail {
  return {
    site_id: 3,
    position: fields.id - 1,
    stickers: [],
    needs_warning: false,
    warning_sources: [],
    backup_sourced: false,
    ...fields,
  };
}

/** A device with its derived values; `fields` on top. */
export function device(fields: Partial<Device> & Pick<Device, "id" | "row_id" | "position" | "kind">): Device {
  return {
    site_id: 3,
    span: 1,
    poles: 1,
    rating: "",
    sensitivity_ma: null,
    rcd_type: null,
    make_model: "",
    label: null,
    name: "",
    details: "",
    phase: null,
    colour: null,
    spd_type: null,
    spd_config: null,
    spd_signalling: false,
    supply_device_id: null,
    supply_node_id: null,
    supply_phase_map: null,
    protecting_device_id: null,
    group: null,
    group_colour: null,
    backed_up: false,
    second_source: false,
    number: null,
    display_label: fields.name ?? "",
    printed_phase: null,
    site_phase: null,
    protects: [],
    ...fields,
  };
}

/**
 * A small made-up site with the values the API would derive for it: the Hall panel with an RCD
 * feeding two circuits (one on a crossed phase), an RCBO and a main switch; an empty Shed panel;
 * and the grid feeding a backup unit with a battery in it, which feeds the RCD. The RCD is backed
 * up but off the battery's path back to the grid, so the Hall needs no warning.
 */
export const SITE_DETAIL: SiteDetail = {
  ...SITE,
  panels: [
    {
      id: 1,
      site_id: 3,
      name: "Hall",
      cupboard_id: 1,
      position: 0,
      module_width_mm: 17.5,
      numbering: "sequential",
      needs_warning: false,
      warning_sources: [],
      backed_up: true,
      backup_sourced: false,
      rows: [
        { id: 10, panel_id: 1, position: 0, modules: 12, label_height_mm: 57, print: true },
        { id: 11, panel_id: 1, position: 1, modules: 8, label_height_mm: 40, print: false },
      ],
    },
    { id: 2, site_id: 3, name: "Shed", cupboard_id: 2, position: 0, module_width_mm: 17.5, numbering: "module", needs_warning: false, warning_sources: [], backed_up: false, backup_sourced: false, rows: [] },
  ],
  cupboards: [
    cupboard({ id: 1, name: "Hall", panel_ids: [1] }),
    cupboard({ id: 2, name: "Shed", panel_ids: [2] }),
  ],
  devices: [
    device({
      id: 20, row_id: 10, position: 0, kind: "rcd", span: 2, poles: 4, rating: "40 A", sensitivity_ma: 30, rcd_type: "A",
      supply_node_id: 31, number: "RCD 1", display_label: "RCD 1", group: 20, group_colour: "#e8a33d",
      printed_phase: "3-phase", site_phase: "3-phase", protects: [21, 22], backed_up: true,
    }),
    device({
      id: 21, row_id: 10, position: 2, kind: "breaker", name: "Kitchen", rating: "B16", phase: "L1", supply_device_id: 20,
      number: "1", display_label: "1", group: 20, group_colour: "#e8a33d", protecting_device_id: 20, printed_phase: "L1", site_phase: "L3",
    }),
    device({
      id: 22, row_id: 10, position: 3, kind: "breaker", span: 2, poles: 3, name: "Hob", label: "Hob", details: "Induction",
      supply_device_id: 20, number: "2", display_label: "Hob", group: 20, group_colour: "#e8a33d", protecting_device_id: 20,
      printed_phase: "3-phase", site_phase: "3-phase",
    }),
    device({
      id: 23, row_id: 11, position: 0, kind: "rcbo", name: "Garden", rating: "C10", sensitivity_ma: 30, number: "3", display_label: "3",
      group: 23, group_colour: "#5b6770", protecting_device_id: 23, printed_phase: "L2", site_phase: "L2",
    }),
    device({ id: 24, row_id: 11, position: 2, kind: "isolator", span: 2, poles: 4, name: "Main switch", display_label: "Main switch" }),
  ],
  nodes: [
    { id: 30, site_id: 3, kind: "grid", name: "", details: "", supply_device_id: null, supply_node_id: null, supply_phase_map: null, protecting_device_id: null, group: null, group_colour: null, backed_up: false, second_source: false },
    { id: 31, site_id: 3, kind: "backup_unit", name: "Box", details: "", supply_device_id: null, supply_node_id: 30, supply_phase_map: null, protecting_device_id: null, group: null, group_colour: null, backed_up: false, second_source: true },
    { id: 35, site_id: 3, kind: "battery", name: "", details: "", supply_device_id: null, supply_node_id: 31, supply_phase_map: null, protecting_device_id: null, group: null, group_colour: null, backed_up: true, second_source: true },
  ],
};

/** A recorded change: `fields` on top of Ana's update to a device. */
export function change(fields: Partial<Change>): Change {
  return {
    id: 1,
    site_id: 3,
    user_id: 1,
    user_name: "Ana",
    batch: "b1",
    at: "2026-12-18T14:05:00Z",
    entity: "device",
    entity_id: 21,
    action: "update",
    before: null,
    after: null,
    undone: false,
    ...fields,
  };
}

/** Wait until the site editor has no change waiting or on its way (its `aria-busy`). */
export async function settle(): Promise<void> {
  await waitFor(() => {
    const editor = document.querySelector(".editor");
    if (editor?.getAttribute("aria-busy") === "true") throw new Error("the editor is busy");
  });
}

/**
 * `site` with its panels in the cupboards named, each given by its name and its panels' ids in
 * order, the cupboards in the order given; the cupboards keep the warnings `site` gives a cupboard
 * of the same first panel.
 */
export function inCupboards(site: SiteDetail, groups: [string, number[]][]): SiteDetail {
  const place = new Map(groups.flatMap(([, ids], index) => ids.map((id, position) => [id, { cupboard_id: index + 1, position }] as const)));
  const panels = groups.flatMap(([, ids]) => ids.map((id) => ({ ...site.panels.find((each) => each.id === id)!, ...place.get(id)! })));
  const cupboards = groups.map(([name, ids], index) => {
    const known = site.cupboards.find((each) => each.panel_ids[0] === ids[0]);
    return cupboard({ ...known, id: index + 1, position: index, name, panel_ids: ids });
  });
  return { ...site, panels, cupboards };
}
