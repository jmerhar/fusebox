<!--
  What a device or node is fed from: nothing, any device of the site but a surge protector
  (grouped by panel, a device named like one in another panel followed by its panel's name) or
  any supply equipment, apart from itself, each named as the site names it (`siteTitle`). A surge protector takes no part in the supply, so it
  is offered only when it is already the supply. For a device, its left edge carries the colour
  band the device's own label gets (its group's colour, as the API derives it); for supply
  equipment, which has no label, the edge is its group's colour. Its title names what protects
  it. The API refuses a supply that would feed itself. `focus` gives it the keyboard's focus as
  it appears, and `onclose` is told when it loses the focus or Escape is pressed in it.
-->
<script lang="ts">
  import type { SupplyIn } from "../lib/bodies";
  import { commit } from "../lib/commit";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { NO_GROUP_COLOUR } from "../lib/drawing";
  import { deviceCupboard, siteTitle } from "../lib/labels";
  import { supplyChoices } from "../lib/supply";
  import { nodeTitle } from "../lib/words";

  let {
    editor,
    record,
    self,
    label,
    save,
    focus = false,
    onclose,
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
    focus?: boolean;
    onclose?: (how: "blur" | "escape") => void;
  } = $props();

  let element = $state<HTMLSelectElement>();

  $effect(() => {
    if (focus) element?.focus();
  });

  const site = $derived(editor.site!);
  /** The choice that names a record's supply. */
  const choiceOf = (fed: SupplyIn) =>
    fed.supply_device_id !== null ? `d:${fed.supply_device_id}` : fed.supply_node_id !== null ? `n:${fed.supply_node_id}` : "";
  const value = $derived(choiceOf(record));
  const protector = $derived(record.protecting_device_id === null ? null : editor.device(record.protecting_device_id));
  /** The cupboard the record is in, which its labels are read from; none for supply equipment. */
  const own = $derived(self.kind === "device" ? editor.device(self.id) : undefined);
  const home = $derived(own && deviceCupboard(site, own));
  const protection = $derived(protector ? siteTitle(site, protector, home) : "no RCD");
  /** The colour of the device's own label band, as the drawing bands it; null for a node. */
  const band = $derived(self.kind === "device" ? (record.group_colour ?? NO_GROUP_COLOUR) : null);
  const title = $derived(`Protected by ${protection}`);
  /** The devices that can feed it, by panel, each with what the select calls it. */
  const choices = $derived(supplyChoices(editor.site!, self, record.supply_device_id));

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
  bind:this={element}
  {value}
  aria-label={label}
  {title}
  style:border-left="6px solid {band ?? record.group_colour ?? "var(--line)"}"
  onchange={choose}
  onblur={() => onclose?.("blur")}
  onkeydown={(event) => {
    if (event.key === "Escape" && onclose) {
      event.preventDefault();
      onclose("escape");
    }
  }}
>
  <option value="">Nothing</option>
  {#each choices as { panel, group, devices } (panel.id)}
    <optgroup label={group}>
      {#each devices as { device, name } (device.id)}<option value="d:{device.id}">{name}</option>{/each}
    </optgroup>
  {/each}
  {#if site.nodes.some((node) => !(self.kind === "node" && self.id === node.id))}
    <optgroup label="Supply equipment">
      {#each site.nodes.filter((node) => !(self.kind === "node" && self.id === node.id)) as node (node.id)}
        <option value="n:{node.id}">{nodeTitle(node)}</option>
      {/each}
    </optgroup>
  {/if}
</select>
