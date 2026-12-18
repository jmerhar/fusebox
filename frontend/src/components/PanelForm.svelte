<!--
  The selected panel's settings, each saved the moment it changes, and moving it among the
  site's panels, adding a row to it, or deleting it with its rows and devices.
-->
<script lang="ts">
  import type { Panel } from "../lib/api";
  import { commit } from "../lib/commit";
  import type { SiteEditor } from "../lib/editor.svelte";

  let { editor, panel }: { editor: SiteEditor; panel: Panel } = $props();

  const index = $derived(editor.site!.panels.findIndex((each) => each.id === panel.id));
</script>

<label
  >Name
  <input
    value={panel.name}
    required
    maxlength="100"
    onchange={(event) => commit(event.currentTarget, () => editor.savePanel(panel, { name: event.currentTarget.value }), () => panel.name)}
  />
</label>
<div class="field-row">
  <label
    >Module width (mm)
    <input
      type="number"
      min="1"
      max="100"
      step="0.1"
      value={panel.module_width_mm}
      onchange={(event) =>
        commit(event.currentTarget, () => editor.savePanel(panel, { module_width_mm: Number(event.currentTarget.value) }), () => String(panel.module_width_mm))}
    />
  </label>
  <label class="grow"
    >Numbering
    <select
      value={panel.numbering}
      onchange={(event) =>
        commit(event.currentTarget, () => editor.savePanel(panel, { numbering: event.currentTarget.value as Panel["numbering"] }), () => panel.numbering)}
    >
      <option value="sequential">In order along the rails</option>
      <option value="module">By module position</option>
    </select>
  </label>
</div>
<div class="actions">
  <button type="button" class="secondary small" disabled={editor.busy || index === 0} onclick={() => editor.movePanel(panel, -1)}>Move earlier</button>
  <button type="button" class="secondary small" disabled={editor.busy || index === editor.site!.panels.length - 1} onclick={() => editor.movePanel(panel, 1)}
    >Move later</button
  >
  <button type="button" class="secondary small" disabled={editor.busy} onclick={() => editor.addRow(panel)}>Add a row</button>
</div>
<button type="button" class="danger" disabled={editor.busy} onclick={() => editor.removePanel(panel)}>Delete the panel</button>
