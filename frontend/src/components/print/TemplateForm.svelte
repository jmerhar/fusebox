<!--
  A new sticker template, by the sheet's dimensions in millimetres, starting from a blank A4
  sheet. A refused template says why; a made one is handed to `onmade`.
-->
<script lang="ts">
  import type { Api, Template, TemplateIn } from "../../lib/api";
  import { errorMessage } from "../../lib/errors";

  let { api, onmade }: { api: Api; onmade: (template: Template) => void | Promise<void> } = $props();

  /** A blank A4 sheet of one label, for the form to start from. */
  const blank = (): TemplateIn => ({
    name: "",
    page_width_mm: 210,
    page_height_mm: 297,
    label_width_mm: 210,
    label_height_mm: 297,
    columns: 1,
    rows: 1,
    margin_left_mm: 0,
    margin_top_mm: 0,
    gap_x_mm: 0,
    gap_y_mm: 0,
  });

  /** The form's number fields: the template's field, its label and the smallest it takes. */
  const NUMBERS: { field: Exclude<keyof TemplateIn, "name">; label: string; min: number; step: string }[] = [
    { field: "page_width_mm", label: "Page width (mm)", min: 1, step: "0.1" },
    { field: "page_height_mm", label: "Page height (mm)", min: 1, step: "0.1" },
    { field: "label_width_mm", label: "Label width (mm)", min: 1, step: "0.1" },
    { field: "label_height_mm", label: "Label height (mm)", min: 1, step: "0.1" },
    { field: "columns", label: "Columns", min: 1, step: "1" },
    { field: "rows", label: "Rows", min: 1, step: "1" },
    { field: "margin_left_mm", label: "Left margin (mm)", min: 0, step: "0.1" },
    { field: "margin_top_mm", label: "Top margin (mm)", min: 0, step: "0.1" },
    { field: "gap_x_mm", label: "Gap across (mm)", min: 0, step: "0.1" },
    { field: "gap_y_mm", label: "Gap down (mm)", min: 0, step: "0.1" },
  ];

  let draft = $state<TemplateIn>(blank());
  let problem = $state("");
  let busy = $state(false);

  /** Make the template; say why if it is refused, else start the form over. */
  async function make(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    busy = true;
    try {
      const made = await api.createTemplate($state.snapshot(draft));
      problem = "";
      draft = blank();
      await onmade(made);
    } catch (failure) {
      problem = errorMessage(failure);
    } finally {
      busy = false;
    }
  }
</script>

<form class="template-form" aria-label="New sticker template" onsubmit={make}>
  {#if problem}<p role="alert">{problem}</p>{/if}
  <label class="name">Name<input bind:value={draft.name} required maxlength="100" /></label>
  {#each NUMBERS as { field, label, min, step } (field)}
    <label>{label}<input type="number" bind:value={draft[field]} required {min} max="2000" {step} /></label>
  {/each}
  <p><button type="submit" disabled={busy}>Add the template</button></p>
</form>

<style>
  .template-form {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
    gap: 0.5rem 0.75rem;
    margin-top: 0.5rem;
  }

  .template-form .name,
  .template-form p {
    grid-column: 1 / -1;
  }

  .template-form label {
    display: flex;
    flex-direction: column;
  }
</style>
