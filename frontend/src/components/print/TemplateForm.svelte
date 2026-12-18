<!--
  A sticker template by the sheet's dimensions in millimetres: a new one, starting from a blank A4
  sheet, or a change to `template`. A refused template says why; a saved one is handed to
  `onsaved`, and a new one's form starts over and says it was added. The button is marked
  unavailable while it saves, never disabled, so it keeps the focus.
-->
<script lang="ts">
  import type { Api, Template, TemplateIn } from "../../lib/api";
  import { errorMessage } from "../../lib/errors";

  let {
    api,
    template = null,
    onsaved,
    oncancel,
  }: {
    api: Api;
    template?: Template | null;
    onsaved: (template: Template) => void | Promise<void>;
    oncancel?: () => void;
  } = $props();

  /** A blank A4 sheet of one label, for a new template to start from. */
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

  /** A template's fields, as the form edits them. */
  const fields = ({ id: _, ...rest }: Template): TemplateIn => rest;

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

  // The form starts from the template it changes, or a blank sheet; a parent opens a form of its
  // own for another template, so the draft never follows the prop.
  // svelte-ignore state_referenced_locally
  let draft = $state<TemplateIn>(template ? fields(template) : blank());
  let problem = $state("");
  let done = $state("");
  let busy = $state(false);

  /** Save the template; say why if it is refused, else hand it on, starting a new one's form over. */
  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    busy = true;
    done = "";
    try {
      const body = $state.snapshot(draft);
      const saved = template ? await api.updateTemplate(template.id, body) : await api.createTemplate(body);
      problem = "";
      if (!template) {
        draft = blank();
        done = `Added “${saved.name}”.`;
      }
      await onsaved(saved);
    } catch (failure) {
      problem = errorMessage(failure);
    } finally {
      busy = false;
    }
  }
</script>

<form
  class="template-form"
  aria-label={template ? `Change sticker template ${template.name}` : "New sticker template"}
  onsubmit={save}
>
  {#if problem}<p role="alert">{problem}</p>{/if}
  <label class="name">Name<input bind:value={draft.name} required maxlength="100" /></label>
  {#each NUMBERS as { field, label, min, step } (field)}
    <label>{label}<input type="number" bind:value={draft[field]} required {min} max="2000" {step} /></label>
  {/each}
  <p>
    <button type="submit" aria-disabled={busy} aria-busy={busy}>{template ? "Save the template" : "Add the template"}</button>
    {#if oncancel}<button type="button" class="secondary" onclick={oncancel}>Cancel</button>{/if}
  </p>
  <p class="muted" role="status">{done}</p>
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
