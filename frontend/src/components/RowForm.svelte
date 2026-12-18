<!--
  The selected row's settings, each saved the moment it changes, and moving it among its panel's
  rows, adding a device on it, or deleting it with its devices.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { commit, commitChecked } from "../lib/commit";
  import { cells } from "../lib/drawing";
  import type { RowPlace, SiteEditor } from "../lib/editor.svelte";
  import { LIMITS } from "../lib/limits";

  let { editor, place }: { editor: SiteEditor; place: RowPlace } = $props();

  const row = $derived(place.row);
  /**
   * The row as the site holds it, or as this form last showed it once it is gone (deleted
   * elsewhere), while the form is on its way out; the inspector makes a form for each row.
   */
  let shown = untrack(() => place.row);
  $effect.pre(() => {
    if (place) shown = place.row;
  });
  const held = () => editor.row(shown.id)?.row ?? shown;
  // The buttons are marked unavailable rather than disabled, so one keeps the keyboard's focus
  // while its own change runs; a press while marked does nothing. A move can be pressed again
  // while one is on its way: each moves the row from where the one before left it.
  const first = $derived(place.index === 0);
  const last = $derived(place.index === place.panel.rows.length - 1);
  /** The row's first free module, where "Add a device" starts. */
  const free = $derived(cells(row, editor.devicesOn(row.id)).find((cell) => cell.device === null));
</script>

<div class="field-row">
  <label
    >Modules
    <input
      type="number"
      min="1"
      max={LIMITS.row.modules}
      value={row.modules}
      onchange={(event) => commit(event.currentTarget, () => editor.saveRow(row, { modules: Number(event.currentTarget.value) }), (stored = held()) => String(stored.modules))}
    />
  </label>
  <label
    >Label height (mm)
    <input
      type="number"
      min="0.5"
      max={LIMITS.row.labelHeight}
      step="0.5"
      value={row.label_height_mm}
      onchange={(event) =>
        commit(event.currentTarget, () => editor.saveRow(row, { label_height_mm: Number(event.currentTarget.value) }), (stored = held()) => String(stored.label_height_mm))}
    />
  </label>
</div>
<label
  ><input
    type="checkbox"
    checked={row.print}
    onchange={(event) => commitChecked(event.currentTarget, () => editor.saveRow(row, { print: event.currentTarget.checked }), (stored = held()) => stored.print)}
  /> Print its labels</label
>
<div class="actions">
  <button type="button" class="secondary small" aria-disabled={first} onclick={() => first || editor.moveRow(place, -1)}>Move up</button>
  <button type="button" class="secondary small" aria-disabled={last} onclick={() => last || editor.moveRow(place, 1)}>Move down</button>
  <button
    type="button"
    class="secondary small"
    aria-disabled={!free}
    onclick={() => free && editor.select({ kind: "slot", rowId: row.id, position: free.position }, "form")}>Add a device</button
  >
</div>
<button type="button" class="danger" aria-disabled={editor.busy} onclick={() => editor.busy || editor.removeRow(place)}>Delete the row</button>
