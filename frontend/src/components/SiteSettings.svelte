<!--
  The site's settings: its name, its three phase names (renaming one renames it on every device
  and phase map), what its labels show, and its default sticker template. Each is saved the
  moment its control changes, as every other control of the editor is, on top of every setting
  as the site holds it when the change's turn comes; a refused change puts the control back to
  what the site holds.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import type { SiteDetail, Template } from "../lib/api";
  import { commit, commitChecked } from "../lib/commit";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { errorMessage } from "../lib/errors";
  import { LIMITS } from "../lib/limits";

  let { editor }: { editor: SiteEditor } = $props();

  const site = $derived(editor.site!);
  let templates = $state<Template[]>([]);
  let problem = $state("");

  type Control = HTMLInputElement | HTMLSelectElement;
  type Show = "show_details" | "show_rating" | "show_phase";

  /** The site as a change answered it, or as the editor holds it. */
  const held = (answer?: SiteDetail) => answer ?? editor.site!;

  /** Save the name the field holds. */
  function saveName(control: Control): Promise<void> {
    const name = control.value;
    return commit(control, () => editor.saveSettings({ name }), (stored) => held(stored).name);
  }

  /** Save the phase name at `index`, keeping the others as the site holds them when its turn comes. */
  function savePhase(control: Control, index: number): Promise<void> {
    const name = control.value;
    return commit(
      control,
      () => editor.saveSettings((current) => ({ phase_names: current.phase_names.map((each, at) => (at === index ? name : each)) })),
      (stored) => held(stored).phase_names[index] ?? "",
    );
  }

  /** Save whether labels show what `field` names. */
  function saveShow(box: HTMLInputElement, field: Show): Promise<void> {
    const shown = box.checked;
    return commitChecked(box, () => editor.saveSettings({ [field]: shown }), (stored) => held(stored)[field]);
  }

  /** Save the template the select holds, or none. */
  function saveTemplate(control: Control): Promise<void> {
    const id = control.value === "" ? null : Number(control.value);
    return commit(control, () => editor.saveSettings({ default_template_id: id }), (stored) => String(held(stored).default_template_id ?? ""));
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
  {#if problem}<p role="alert" class="alert bad">{problem}</p>{/if}
  <div class="stack-form">
    <label>Name<input value={site.name} required maxlength={LIMITS.site.name} onchange={(event) => saveName(event.currentTarget)} /></label>
    <fieldset>
      <legend>Phase names</legend>
      <div class="field-row">
        {#each [0, 1, 2] as index (index)}
          <label
            >Phase {index + 1}<input
              value={site.phase_names[index]}
              required
              maxlength={LIMITS.site.phase}
              onchange={(event) => savePhase(event.currentTarget, index)}
            /></label
          >
        {/each}
      </div>
    </fieldset>
    <fieldset>
      <legend>Labels show</legend>
      <label><input type="checkbox" checked={site.show_details} onchange={(event) => saveShow(event.currentTarget, "show_details")} /> Details</label>
      <label><input type="checkbox" checked={site.show_rating} onchange={(event) => saveShow(event.currentTarget, "show_rating")} /> Rating</label>
      <label><input type="checkbox" checked={site.show_phase} onchange={(event) => saveShow(event.currentTarget, "show_phase")} /> Phase</label>
    </fieldset>
    <label
      >Sticker template
      <select value={String(site.default_template_id ?? "")} onchange={(event) => saveTemplate(event.currentTarget)}>
        <option value="">None</option>
        {#each templates as template (template.id)}<option value={String(template.id)}>{template.name}</option>{/each}
      </select>
    </label>
  </div>
</details>
