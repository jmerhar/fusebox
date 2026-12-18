<!--
  The selected row's settings, each saved the moment it changes, and moving it among its panel's
  rows, adding a device on it, or deleting it with its devices.
-->
<script lang="ts">
  import { commit, commitChecked } from "../lib/commit";
  import { cells } from "../lib/drawing";
  import type { RowPlace, SiteEditor } from "../lib/editor.svelte";

  let { editor, place }: { editor: SiteEditor; place: RowPlace } = $props();

  const row = $derived(place.row);
  /** The row's first free module, where "Add a device" starts. */
  const free = $derived(cells(row, editor.devicesOn(row.id)).find((cell) => cell.device === null));
</script>

<div class="field-row">
  <label
    >Modules
    <input
      type="number"
      min="1"
      max="200"
      value={row.modules}
      onchange={(event) => commit(event.currentTarget, () => editor.saveRow(row, { modules: Number(event.currentTarget.value) }), () => String(row.modules))}
    />
  </label>
  <label
    >Label height (mm)
    <input
      type="number"
      min="1"
      max="300"
      step="0.5"
      value={row.label_height_mm}
      onchange={(event) =>
        commit(event.currentTarget, () => editor.saveRow(row, { label_height_mm: Number(event.currentTarget.value) }), () => String(row.label_height_mm))}
    />
  </label>
</div>
<label
  ><input
    type="checkbox"
    checked={row.print}
    onchange={(event) => commitChecked(event.currentTarget, () => editor.saveRow(row, { print: event.currentTarget.checked }), () => row.print)}
  /> Print its labels</label
>
<div class="actions">
  <button type="button" class="secondary small" disabled={editor.busy || place.index === 0} onclick={() => editor.moveRow(place, -1)}>Move up</button>
  <button type="button" class="secondary small" disabled={editor.busy || place.index === place.panel.rows.length - 1} onclick={() => editor.moveRow(place, 1)}
    >Move down</button
  >
  <button
    type="button"
    class="secondary small"
    disabled={!free}
    onclick={() => editor.select({ kind: "slot", rowId: row.id, position: free!.position })}>Add a device</button
  >
</div>
<button type="button" class="danger" disabled={editor.busy} onclick={() => editor.removeRow(place)}>Delete the row</button>
