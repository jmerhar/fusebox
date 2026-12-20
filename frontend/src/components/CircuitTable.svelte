<!--
  Every device across the site in rail order, for changing names, details, kinds, ratings,
  supplies and phases in bulk: each cell is saved the moment it changes. Where more than one
  cupboard has devices, they are grouped under their cupboard's name, and a supply or protector in
  another cupboard than the device's is named with that cupboard ("Studio · RCD 1"). What protects
  a device, with its group's colour, and its phase in the site's terms are the API's. A device's
  number opens it in the drawing on the panels tab, selected, and the row of the device selected
  there is marked. On a narrow screen each device's cells stack under their headings.

  A device's supply shows as its name, edged in the device's label colour; pressing it puts the
  supply select in its place, one row at a time, since a select per row would list every device
  of the site in every row. The select goes again when it loses the focus, or on Escape, which
  hands the focus back to the name.
-->
<script lang="ts">
  import { tick } from "svelte";
  import type { Device, DeviceIn } from "../lib/api";
  import { commit } from "../lib/commit";
  import { NO_GROUP_COLOUR } from "../lib/drawing";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { type Cupboard, deviceCupboard, manyCupboards, siteLabel, siteTitle } from "../lib/labels";
  import { LIMITS } from "../lib/limits";
  import { tabHref } from "../lib/tabs";
  import { DEVICE_KINDS, nodeTitle } from "../lib/words";
  import SupplySelect from "./SupplySelect.svelte";

  let { editor }: { editor: SiteEditor } = $props();

  const site = $derived(editor.site!);

  type Field = HTMLInputElement | HTMLSelectElement;

  /**
   * Save `changes` to `device` from the cell that changed, which then shows `field` of the device
   * as stored: as the API answered, or as the site holds it if refused.
   */
  function save(event: Event & { currentTarget: Field }, device: Device, changes: Partial<DeviceIn>, field: (stored: Device) => string | null): Promise<void> {
    const held = () => editor.device(device.id) ?? device;
    return commit(event.currentTarget, () => editor.saveDevice(device, changes), (stored = held()) => field(stored) ?? "");
  }

  /** The site's devices, cupboard by cupboard in rail order, each group with its cupboard. */
  const groups = $derived.by(() => {
    const found: { cupboard: Cupboard | undefined; devices: Device[] }[] = [];
    for (const device of site.devices) {
      const cupboard = deviceCupboard(site, device);
      const last = found.at(-1);
      if (last && last.cupboard?.key === cupboard?.key) last.devices.push(device);
      else found.push({ cupboard, devices: [device] });
    }
    return found;
  });
  /** Whether the groups are headed by their cupboards' names. */
  const headed = $derived(manyCupboards(site));

  /** Where a device is: its panel and row. */
  function where(device: Device): string {
    const place = editor.row(device.row_id)!;
    return `${place.panel.name}, row ${place.index + 1}`;
  }

  /** The device whose supply select is shown in place of its supply's name; null for none. */
  let picking = $state<number | null>(null);
  let table = $state<HTMLElement>();

  /** What a device is fed from, in words. */
  function supplyName(device: Device): string {
    if (device.supply_device_id !== null) {
      const supply = editor.device(device.supply_device_id);
      return supply ? siteTitle(site, supply, deviceCupboard(site, device)) : "Nothing";
    }
    if (device.supply_node_id !== null) {
      const supply = editor.node(device.supply_node_id);
      return supply ? nodeTitle(supply) : "Nothing";
    }
    return "Nothing";
  }

  /** Put the supply's name back in place of the select, handing it the focus after Escape. */
  async function closePicker(id: number, how: "blur" | "escape"): Promise<void> {
    if (picking === id) picking = null;
    if (how === "escape") {
      await tick();
      table?.querySelector<HTMLElement>(`#supply-${id}`)?.focus();
    }
  }

  /** What protects a device, in words. */
  function protectedBy(device: Device): string {
    if (device.protecting_device_id === null) return device.kind === "rcd" ? "Heads its group" : "No RCD";
    if (device.protecting_device_id === device.id) return "Itself";
    return siteLabel(site, editor.device(device.protecting_device_id)!, deviceCupboard(site, device));
  }
</script>

<section class="circuits" aria-labelledby="circuits-heading">
  <h2 id="circuits-heading">All devices</h2>
  {#if site.devices.length === 0}
    <p class="muted">No devices yet: add one on the Panels tab, at a free module in the drawing.</p>
  {:else}
    <div class="table-scroll" bind:this={table}>
      <table class="grid stack">
        <thead>
          <tr>
            <th scope="col">No.</th>
            <th scope="col">Row</th>
            <th scope="col">Name</th>
            <th scope="col">Details</th>
            <th scope="col">Kind</th>
            <th scope="col">Rating</th>
            <th scope="col">Fed from</th>
            <th scope="col">Protected by</th>
            <th scope="col">Phase</th>
            <th scope="col">Site phase</th>
          </tr>
        </thead>
        {#each groups as group (group.cupboard?.key)}
        <tbody>
          {#if headed && group.cupboard}
            <tr class="group"><th colspan="10" scope="rowgroup">{group.cupboard.name}</th></tr>
          {/if}
          {#each group.devices as device (device.id)}
            {@const title = siteTitle(site, device)}
            {@const selected = editor.isSelected("device", device.id)}
            <tr class:selected aria-current={selected ? "true" : undefined}>
              <td data-label="No.">
                <a
                  href={tabHref(editor.id, "panels")}
                  aria-label="Edit {title} in the drawing"
                  onclick={() => editor.select({ kind: "device", id: device.id })}>{device.display_label || "–"}</a
                >
              </td>
              <td data-label="Row">{where(device)}</td>
              <td data-label="Name">
                <input
                  value={device.name}
                  maxlength={LIMITS.device.name}
                  aria-label="Name of {title}"
                  onchange={(event) => save(event, device, { name: event.currentTarget.value }, (stored) => stored.name)}
                />
              </td>
              <td data-label="Details">
                <input
                  value={device.details}
                  maxlength={LIMITS.device.details}
                  aria-label="Details of {title}"
                  onchange={(event) => save(event, device, { details: event.currentTarget.value }, (stored) => stored.details)}
                />
              </td>
              <td data-label="Kind">
                <select
                  value={device.kind}
                  aria-label="Kind of {title}"
                  onchange={(event) => save(event, device, { kind: event.currentTarget.value as Device["kind"] }, (stored) => stored.kind)}
                >
                  {#each Object.entries(DEVICE_KINDS) as [kind, word] (kind)}<option value={kind}>{word}</option>{/each}
                </select>
              </td>
              <td data-label="Rating">
                <input
                  class="short"
                  value={device.rating}
                  maxlength={LIMITS.device.rating}
                  aria-label="Rating of {title}"
                  onchange={(event) => save(event, device, { rating: event.currentTarget.value }, (stored) => stored.rating)}
                />
              </td>
              <td data-label="Fed from">
                {#if picking === device.id}
                  <SupplySelect
                    {editor}
                    record={device}
                    self={{ kind: "device", id: device.id }}
                    label="Supply of {title}"
                    save={(change) => editor.saveDevice(device, change)}
                    focus
                    onclose={(how) => closePicker(device.id, how)}
                  />
                {:else}
                  {@const supply = supplyName(device)}
                  <button
                    type="button"
                    class="supply-name"
                    id="supply-{device.id}"
                    style:border-left-color={device.group_colour ?? NO_GROUP_COLOUR}
                    aria-label="Supply of {title}: {supply}. Change it"
                    onclick={() => (picking = device.id)}>{supply}</button
                  >
                {/if}
              </td>
              <td data-label="Protected by">
                <span
                  ><span class="swatch" style:background={device.group_colour ?? "transparent"} aria-hidden="true"></span>
                  {protectedBy(device)}</span
                >
              </td>
              <td data-label="Phase">
                <select
                  class="phase"
                  value={device.phase ?? ""}
                  aria-label="Phase of {title}"
                  onchange={(event) => save(event, device, { phase: event.currentTarget.value || null }, (stored) => stored.phase)}
                >
                  <option value="">{device.phase === null && device.printed_phase ? `${device.printed_phase} (supply)` : "From its supply"}</option>
                  {#each [...site.phase_names, "3-phase"] as phase (phase)}<option value={phase}>{phase}</option>{/each}
                </select>
              </td>
              <td data-label="Site phase">{device.site_phase ?? "–"}</td>
            </tr>
          {/each}
        </tbody>
        {/each}
      </table>
    </div>
  {/if}
</section>
