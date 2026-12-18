<!--
  The site's supply equipment outside the panels (grid connection, meter, backup unit, sources),
  each with what it is fed from or connected into, and adding more. Selecting one edits it in
  the inspector.
-->
<script lang="ts">
  import type { SupplyNode } from "../lib/api";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { LIMITS } from "../lib/limits";
  import { siteTitle } from "../lib/labels";
  import { NODE_KINDS, SOURCE_KINDS, nodeTitle } from "../lib/words";

  let { editor }: { editor: SiteEditor } = $props();

  let kind = $state<SupplyNode["kind"]>("grid");
  let name = $state("");

  /** What a node is fed from, or connected into, in words. */
  function link(node: SupplyNode): string {
    const verb = SOURCE_KINDS.includes(node.kind) ? "connected into" : "fed from";
    if (node.supply_device_id !== null) return `${verb} ${siteTitle(editor.site!, editor.device(node.supply_device_id)!)}`;
    if (node.supply_node_id !== null) return `${verb} ${nodeTitle(editor.node(node.supply_node_id)!)}`;
    return SOURCE_KINDS.includes(node.kind) ? "not connected" : "fed from nothing";
  }

  /** Add the equipment chosen, and clear the name. */
  async function add(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (editor.busy) return;
    if (await editor.addNode({ kind, name, details: "", supply_device_id: null, supply_node_id: null, supply_phase_map: null })) name = "";
  }
</script>

<section aria-labelledby="supply-heading">
  <h2 id="supply-heading">Supply equipment</h2>
  <ul class="list nodes">
    {#each editor.site!.nodes as node (node.id)}
      {@const selected = editor.isSelected("node", node.id)}
      <li class:selected>
        <span class="what">
          <button type="button" class="link" aria-pressed={selected} onclick={() => editor.select({ kind: "node", id: node.id })}>{nodeTitle(node)}</button>
          <small>{node.name ? `${NODE_KINDS[node.kind]}, ` : ""}{link(node)}</small>
        </span>
        {#if node.second_source}<span class="tag warn">Second power source</span>{/if}
        {#if node.backed_up}<span class="tag accent">Backed up</span>{/if}
      </li>
    {:else}
      <li class="muted">None yet: add the grid connection, and the meter, backup unit or sources it feeds.</li>
    {/each}
  </ul>
  <form class="add" onsubmit={add}>
    <label
      >Kind
      <select bind:value={kind}>
        {#each Object.entries(NODE_KINDS) as [value, word] (value)}<option {value}>{word}</option>{/each}
      </select>
    </label>
    <label>Name<input bind:value={name} maxlength={LIMITS.node.name} placeholder="Optional" /></label>
    <button type="submit" aria-disabled={editor.busy}>Add equipment</button>
  </form>
</section>
