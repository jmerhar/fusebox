<!--
  Every device across the site in rail order, for changing names, details, kinds, ratings,
  supplies and phases in bulk: each cell is saved the moment it changes. What protects a device, with its
  group's colour, and its phase in the site's terms are the API's. Selecting a device's number
  selects it in the drawing and the inspector, and the row of the device selected there is
  marked. On a narrow screen each device's cells stack under their headings.
-->
<script lang="ts">
  import type { Device, DeviceIn } from "../lib/api";
  import { commit } from "../lib/commit";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { LIMITS } from "../lib/limits";
  import { DEVICE_KINDS, deviceTitle } from "../lib/words";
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

  /** Where a device is: its panel and row. */
  function where(device: Device): string {
    const place = editor.row(device.row_id)!;
    return `${place.panel.name} ${place.index + 1}`;
  }

  /** What protects a device, in words. */
  function protectedBy(device: Device): string {
    if (device.protecting_device_id === null) return "No RCD";
    if (device.protecting_device_id === device.id) return "Itself";
    return editor.device(device.protecting_device_id)!.display_label;
  }
</script>

<section class="circuits" aria-labelledby="circuits-heading">
  <h2 id="circuits-heading">Circuits</h2>
  {#if site.devices.length === 0}
    <p class="muted">No devices yet: select a free module in the drawing to add one.</p>
  {:else}
    <div class="table-scroll">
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
        <tbody>
          {#each site.devices as device (device.id)}
            {@const title = deviceTitle(device)}
            {@const selected = editor.isSelected("device", device.id)}
            <tr class:selected aria-current={selected ? "true" : undefined}>
              <td data-label="No.">
                <button
                  type="button"
                  class="link"
                  aria-pressed={selected}
                  aria-label="Select {title}"
                  onclick={() => editor.select({ kind: "device", id: device.id })}>{device.display_label || "–"}</button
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
                <SupplySelect
                  {editor}
                  record={device}
                  self={{ kind: "device", id: device.id }}
                  label="Supply of {title}"
                  save={(change) => editor.saveDevice(device, change)}
                />
              </td>
              <td data-label="Protected by">
                <span
                  ><span class="swatch" style:background={device.group_colour ?? "transparent"} aria-hidden="true"></span>
                  {protectedBy(device)}</span
                >
              </td>
              <td data-label="Phase">
                <select
                  value={device.phase ?? ""}
                  aria-label="Phase of {title}"
                  onchange={(event) => save(event, device, { phase: event.currentTarget.value || null }, (stored) => stored.phase)}
                >
                  <option value="">{device.phase === null && device.printed_phase ? `${device.printed_phase}, from its supply` : "From its supply"}</option>
                  {#each [...site.phase_names, "3-phase"] as phase (phase)}<option value={phase}>{phase}</option>{/each}
                </select>
              </td>
              <td data-label="Site phase">{device.site_phase ?? "–"}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>
