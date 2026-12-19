<!--
  The selected cupboard: its name, saved the moment it changes; moving it among the site's
  cupboards; adding a panel to it; and deleting it once it holds no panel.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import type { CupboardDetail } from "../lib/api";
  import { commit } from "../lib/commit";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { LIMITS } from "../lib/limits";

  let { editor, cupboard }: { editor: SiteEditor; cupboard: CupboardDetail } = $props();

  /**
   * The cupboard as the site holds it, or as this form last showed it once it is gone (deleted
   * elsewhere), while the form is on its way out; the inspector makes a form for each cupboard.
   */
  let shown = untrack(() => cupboard);
  $effect.pre(() => {
    if (cupboard) shown = cupboard;
  });
  const held = () => editor.cupboard(shown.id) ?? shown;

  const index = $derived(editor.site!.cupboards.findIndex((each) => each.id === cupboard.id));
  const first = $derived(index <= 0);
  const last = $derived(index === editor.site!.cupboards.length - 1);
  const empty = $derived(cupboard.panel_ids.length === 0);
  let panelName = $state("");

  /** Add the panel named in the field to this cupboard. */
  async function addPanel(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (editor.busy || !panelName.trim()) return;
    if (await editor.addPanel(panelName, cupboard.id)) panelName = "";
  }
</script>

<label
  >Name
  <input
    value={cupboard.name}
    required
    maxlength={LIMITS.cupboard.name}
    onchange={(event) => commit(event.currentTarget, () => editor.renameCupboard(cupboard, event.currentTarget.value), (stored = held()) => stored.name)}
  />
</label>
<form class="field-row" onsubmit={addPanel}>
  <label class="grow"
    >New panel in it
    <input bind:value={panelName} maxlength={LIMITS.panel.name} required />
  </label>
  <button class="secondary" aria-disabled={editor.busy}>Add</button>
</form>
<div class="actions">
  <button type="button" class="secondary small" aria-disabled={first} onclick={() => first || editor.moveCupboard(cupboard, -1)}>Move earlier</button>
  <button type="button" class="secondary small" aria-disabled={last} onclick={() => last || editor.moveCupboard(cupboard, 1)}>Move later</button>
</div>
{#if empty}
  <button type="button" class="danger" aria-disabled={editor.busy} onclick={() => editor.busy || editor.removeCupboard(cupboard)}>Delete the cupboard</button>
{:else}
  <p class="muted">A cupboard can be deleted once it holds no panel: move its panels to another cupboard, or delete them.</p>
{/if}
