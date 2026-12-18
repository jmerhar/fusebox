<!--
  The site's settings: its name, its three phase names (renaming one renames it on every device
  and phase map), what its labels show, and its default sticker template. Saved together, from
  the revision the form started from: if the site changed since, the API refuses them, the
  site is fetched again and the form starts over from it.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import type { SiteIn, Template } from "../lib/api";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { errorMessage } from "../lib/errors";

  let { editor }: { editor: SiteEditor } = $props();

  /** The settings as the site holds them, for the form to start from. */
  function stored(): SiteIn {
    const { name, phase_names, show_details, show_phase, show_rating, default_template_id } = editor.site!;
    return { name, phase_names: [...phase_names], show_details, show_phase, show_rating, default_template_id };
  }

  let draft = $state<SiteIn>(stored());
  /** The revision the form started from, which the save sends; the effect below sets it. */
  let revision = $state(0);
  let templates = $state<Template[]>([]);
  let problem = $state("");

  // The form starts over whenever the site is fetched again: after a save, or a refusal.
  $effect(() => {
    draft = stored();
    revision = editor.site!.revision;
  });

  /** Save the settings. */
  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (editor.busy) return;
    await editor.saveSettings($state.snapshot(draft), revision);
  }

  onMount(async () => {
    try {
      templates = await editor.api.templates();
    } catch (failure) {
      problem = errorMessage(failure);
    }
  });
</script>

<details class="card settings">
  <summary><h2>Site settings</h2></summary>
  {#if problem}<p role="alert">{problem}</p>{/if}
  <form class="stack-form" onsubmit={save}>
    <label>Name<input bind:value={draft.name} required maxlength="200" /></label>
    <fieldset>
      <legend>Phase names</legend>
      <div class="field-row">
        {#each [0, 1, 2] as index (index)}
          <label>Phase {index + 1}<input bind:value={draft.phase_names![index]} required maxlength="20" /></label>
        {/each}
      </div>
    </fieldset>
    <fieldset>
      <legend>Labels show</legend>
      <label><input type="checkbox" bind:checked={draft.show_details} /> Details</label>
      <label><input type="checkbox" bind:checked={draft.show_rating} /> Rating</label>
      <label><input type="checkbox" bind:checked={draft.show_phase} /> Phase</label>
    </fieldset>
    <label
      >Sticker template
      <select bind:value={draft.default_template_id}>
        <option value={null}>None</option>
        {#each templates as template (template.id)}<option value={template.id}>{template.name}</option>{/each}
      </select>
    </label>
    <button type="submit" aria-disabled={editor.busy}>Save the settings</button>
  </form>
</details>
