<!--
  The selected panel's settings, each saved the moment it changes (its cupboard offering the
  names the site's panels already have), and moving it among the site's panels, adding a row to
  it, or deleting it with its rows and devices.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import type { Panel } from "../lib/api";
  import { commit } from "../lib/commit";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { LIMITS } from "../lib/limits";

  let { editor, panel }: { editor: SiteEditor; panel: Panel } = $props();

  /**
   * The panel as the site holds it, or as this form last showed it once it is gone (deleted
   * elsewhere), while the form is on its way out; the inspector makes a form for each panel.
   */
  let shown = untrack(() => panel);
  $effect.pre(() => {
    if (panel) shown = panel;
  });
  const held = () => editor.panel(shown.id) ?? shown;

  const index = $derived(editor.site!.panels.findIndex((each) => each.id === panel.id));
  // The buttons are marked unavailable rather than disabled, so one keeps the keyboard's focus
  // while its own change runs; a press while marked does nothing. A move can be pressed again
  // while one is on its way: each moves the panel from where the one before left it.
  /** The cupboard names the site's panels already have, offered as the field is typed in. */
  const names = $derived([...new Set(editor.site!.panels.map((each) => each.cupboard).filter(Boolean))]);
  const first = $derived(index === 0);
  const last = $derived(index === editor.site!.panels.length - 1);
</script>

<label
  >Name
  <input
    value={panel.name}
    required
    maxlength={LIMITS.panel.name}
    onchange={(event) => commit(event.currentTarget, () => editor.savePanel(panel, { name: event.currentTarget.value }), (stored = held()) => stored.name)}
  />
</label>
<div class="field-row">
  <label
    >Module width (mm)
    <input
      type="number"
      min="0.1"
      max={LIMITS.panel.moduleWidth}
      step="0.1"
      value={panel.module_width_mm}
      onchange={(event) =>
        commit(event.currentTarget, () => editor.savePanel(panel, { module_width_mm: Number(event.currentTarget.value) }), (stored = held()) => String(stored.module_width_mm))}
    />
  </label>
  <label class="grow"
    >Numbering
    <select
      value={panel.numbering}
      onchange={(event) =>
        commit(event.currentTarget, () => editor.savePanel(panel, { numbering: event.currentTarget.value as Panel["numbering"] }), (stored = held()) => stored.numbering)}
    >
      <option value="sequential">In order along the rows</option>
      <option value="module">By module position</option>
    </select>
  </label>
</div>
<label
  >Cupboard
  <input
    value={panel.cupboard}
    maxlength={LIMITS.panel.cupboard}
    list="cupboard-names"
    placeholder="Its own"
    aria-describedby="cupboard-hint"
    onchange={(event) => commit(event.currentTarget, () => editor.savePanel(panel, { cupboard: event.currentTarget.value }), (stored = held()) => stored.cupboard)}
  />
</label>
<datalist id="cupboard-names">
  {#each names as name (name)}<option value={name}></option>{/each}
</datalist>
<small id="cupboard-hint">Panels in the same cupboard are numbered together and share a door map.</small>
<div class="actions">
  <button type="button" class="secondary small" aria-disabled={first} onclick={() => first || editor.movePanel(panel, -1)}>Move earlier</button>
  <button type="button" class="secondary small" aria-disabled={last} onclick={() => last || editor.movePanel(panel, 1)}>Move later</button>
  <button type="button" class="secondary small" aria-disabled={editor.busy} onclick={() => editor.busy || editor.addRow(panel)}>Add a row</button>
</div>
<button type="button" class="danger" aria-disabled={editor.busy} onclick={() => editor.busy || editor.removePanel(panel)}>Delete the panel</button>
