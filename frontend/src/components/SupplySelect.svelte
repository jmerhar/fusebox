<!--
  What a device or node is fed from: nothing, any device of the site (grouped by panel) or any
  supply equipment, apart from itself. For a device, its left edge carries the colour band the
  device's own label gets (its group's colour, as the API derives it), and its title says so and
  names what protects it; for supply equipment, which has no label, the edge is its group's
  colour and the title names what protects it. The API refuses a supply that would feed itself.
-->
<script lang="ts">
  import type { SupplyIn } from "../lib/bodies";
  import { commit } from "../lib/commit";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { NO_GROUP_COLOUR } from "../lib/drawing";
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
    save: (change: (current: SupplyIn) => SupplyIn) => Promise<SupplyIn | undefined>;
  } = $props();

  const site = $derived(editor.site!);
  /** The choice that names a record's supply. */
  const choiceOf = (fed: SupplyIn) =>
    fed.supply_device_id !== null ? `d:${fed.supply_device_id}` : fed.supply_node_id !== null ? `n:${fed.supply_node_id}` : "";
  const value = $derived(choiceOf(record));
  const protector = $derived(record.protecting_device_id === null ? null : editor.device(record.protecting_device_id));
  const protection = $derived(protector ? deviceTitle(protector) : "no RCD");
  /** The colour of the device's own label band, as the drawing bands it; null for a node. */
  const band = $derived(self.kind === "device" ? (record.group_colour ?? NO_GROUP_COLOUR) : null);
  const title = $derived(band ? `Label colour: ${band}, protected by ${protection}` : `Protected by ${protection}`);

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
    // What it shows when refused: the record as the site holds it then, or as it is now when it
    // has gone meanwhile (deleted elsewhere) and the select is on its way out.
    const [shown, { kind, id }] = [record, self];
    const held = () => (kind === "device" ? editor.device(id) : editor.node(id)) ?? shown;
    return commit(event.currentTarget, () => save((current) => supply(choice, current)), (stored = held()) => choiceOf(stored));
  }
</script>

<select
  class="supply"
  {value}
  aria-label={label}
  {title}
  style:border-left="6px solid {band ?? record.group_colour ?? "var(--line)"}"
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
