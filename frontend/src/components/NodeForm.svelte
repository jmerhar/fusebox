<!--
  The selected supply equipment's fields, each saved the moment it changes: its kind, name and
  details, and what it is fed from (for a source, what it is connected into), with the phase map
  of a crossed feed.
-->
<script lang="ts">
  import type { SupplyNode } from "../lib/api";
  import { commit } from "../lib/commit";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { NODE_KINDS, SOURCE_KINDS } from "../lib/words";
  import PhaseMap from "./PhaseMap.svelte";
  import SupplySelect from "./SupplySelect.svelte";

  let { editor, node }: { editor: SiteEditor; node: SupplyNode } = $props();

  const link = $derived(SOURCE_KINDS.includes(node.kind) ? "Connected into" : "Fed from");
</script>

<label
  >Kind
  <select
    value={node.kind}
    onchange={(event) => commit(event.currentTarget, () => editor.saveNode(node, { kind: event.currentTarget.value as SupplyNode["kind"] }), (stored = node) => stored.kind)}
  >
    {#each Object.entries(NODE_KINDS) as [kind, word] (kind)}<option value={kind}>{word}</option>{/each}
  </select>
</label>
<label
  >Name
  <input
    value={node.name}
    maxlength="200"
    onchange={(event) => commit(event.currentTarget, () => editor.saveNode(node, { name: event.currentTarget.value }), (stored = node) => stored.name)}
  />
</label>
<label
  >Details
  <textarea
    rows="2"
    maxlength="2000"
    value={node.details}
    onchange={(event) => commit(event.currentTarget, () => editor.saveNode(node, { details: event.currentTarget.value }), (stored = node) => stored.details)}
  ></textarea>
</label>
<fieldset>
  <legend>Supply</legend>
  <label
    >{link}
    <SupplySelect {editor} record={node} self={{ kind: "node", id: node.id }} label={link} save={(change) => editor.saveNode(node, change)} />
  </label>
  {#if node.supply_device_id !== null || node.supply_node_id !== null}
    <PhaseMap
      names={editor.site!.phase_names}
      map={node.supply_phase_map}
      save={(change) => editor.saveNode(node, (now) => ({ supply_phase_map: change(now.supply_phase_map) }))}
    />
  {/if}
</fieldset>
<!-- Marked unavailable rather than disabled, so it keeps the focus while a change runs. -->
<button type="button" class="danger" aria-disabled={editor.busy} onclick={() => editor.busy || editor.removeNode(node)}>Remove it</button>
