<!--
  What a device or node is fed from: nothing, any device of the site (grouped by panel) or any
  supply equipment, apart from itself. Its left edge carries the colour of the group the fed
  device's label is banded in, as the API derives it, and its title names what protects it.
  The API refuses a supply that would feed itself.
-->
<script lang="ts">
  import type { SupplyIn } from "../lib/bodies";
  import { commit } from "../lib/commit";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { deviceTitle, nodeTitle } from "../lib/words";

  let {
    editor,
    record,
    self,
    label,
    save,
  }: {
    editor: SiteEditor;
    /** The fed record: its supply, its group's colour and what protects it. */
    record: SupplyIn & { group_colour: string | null; protecting_device_id: number | null };
    /** The fed record itself, which cannot be its own supply. */
    self: { kind: "device" | "node"; id: number };
    label: string;
    /**
     * Save the new supply, as a function of the record when the change's turn comes; answers
     * undefined when it was refused, which puts the select back.
     */
    save: (change: (current: SupplyIn) => SupplyIn) => Promise<unknown>;
  } = $props();

  const site = $derived(editor.site!);
  const value = $derived(
    record.supply_device_id !== null ? `d:${record.supply_device_id}` : record.supply_node_id !== null ? `n:${record.supply_node_id}` : "",
  );
  const protector = $derived(record.protecting_device_id === null ? null : editor.device(record.protecting_device_id));
  const title = $derived(protector ? `Protected by ${deviceTitle(protector)}` : "Protected by no RCD");

  /**
   * The supply a choice names, keeping the phase map `current` has when the change's turn comes;
   * choosing nothing takes the map away with it.
   */
  function supply(choice: string, current: SupplyIn): SupplyIn {
    const id = Number(choice.slice(2));
    if (choice.startsWith("d:")) return { supply_device_id: id, supply_node_id: null, supply_phase_map: current.supply_phase_map };
    if (choice.startsWith("n:")) return { supply_device_id: null, supply_node_id: id, supply_phase_map: current.supply_phase_map };
    return { supply_device_id: null, supply_node_id: null, supply_phase_map: null };
  }

  /** Save the choice the select now holds. */
  function choose(event: Event & { currentTarget: HTMLSelectElement }): Promise<void> {
    const choice = event.currentTarget.value;
    return commit(event.currentTarget, () => save((current) => supply(choice, current)), () => value);
  }
</script>

<select
  class="supply"
  {value}
  aria-label={label}
  {title}
  style:border-left="6px solid {record.group_colour ?? "var(--line)"}"
  onchange={choose}
>
  <option value="">Nothing</option>
  {#each site.panels as panel (panel.id)}
    {@const devices = site.devices.filter(
      (device) => panel.rows.some((row) => row.id === device.row_id) && !(self.kind === "device" && self.id === device.id),
    )}
    {#if devices.length > 0}
      <optgroup label={panel.name}>
        {#each devices as device (device.id)}<option value="d:{device.id}">{deviceTitle(device)}</option>{/each}
      </optgroup>
    {/if}
  {/each}
  {#if site.nodes.some((node) => !(self.kind === "node" && self.id === node.id))}
    <optgroup label="Supply equipment">
      {#each site.nodes.filter((node) => !(self.kind === "node" && self.id === node.id)) as node (node.id)}
        <option value="n:{node.id}">{nodeTitle(node)}</option>
      {/each}
    </optgroup>
  {/if}
</select>
