<!--
  A site's print view: the sticker sheets on the template chosen, the plain-paper test print, or
  the door map, at true size, for the browser to print at 100%. The controls (the template, the
  rows to print, the printer nudge and the isolation instructions) save to the site; they and
  the rest of the app are hidden in print, and @page takes the size of what is shown, without
  margins for the sticker sheets and with the door map's own. Every label's text is shrunk to fit once the page is drawn and its fonts are loaded.
-->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import DoorMap from "../components/print/DoorMap.svelte";
  import StickerSheet from "../components/print/StickerSheet.svelte";
  import TemplateForm from "../components/print/TemplateForm.svelte";
  import { ApiError, type Api, type Row, type SiteDetail, type SiteUpdate, type Template } from "../lib/api";
  import { rowBody } from "../lib/bodies";
  import { errorMessage } from "../lib/errors";
  import { fit } from "../lib/fit";
  import { MAP_MARGIN_MM } from "../lib/print/doormap";
  import { calibration, layout } from "../lib/print/sheets";
  import { settings } from "../lib/settings";
  import { Turns } from "../lib/turns.svelte";

  let {
    api,
    id,
    today = new Date(),
    printPage = () => print(),
  }: { api: Api; id: number; today?: Date; printPage?: () => void } = $props();

  /** A form control whose value is a site setting. */
  type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  /** What the page shows and prints. */
  type View = "stickers" | "test" | "map";
  const VIEWS: { value: View; label: string }[] = [
    { value: "stickers", label: "Stickers" },
    { value: "test", label: "Test print" },
    { value: "map", label: "Door map" },
  ];
  /** How to print each view, said above it and hidden in print. */
  const HOW: Record<View, string> = {
    stickers: "Print on the sticker sheets at 100% (actual size), margins none, background graphics on. Cut along the dashed lines.",
    test: "Print on plain paper at 100% (actual size), margins none, background graphics on. The pink bar must measure 100 mm and the pink outlines are the labels' edges: hold the page against a sticker sheet and the panel, and set the printer nudge if it is off.",
    map: "Print on plain A4 at 100% (actual size), margins default, background graphics on.",
  };
  /** The door map's page. */
  const A4 = "210mm 297mm";
  /** The most characters of isolation instructions the API takes. */
  const MAX_INSTRUCTIONS = 4000;

  let site = $state<SiteDetail | null>(null);
  let templates = $state<Template[]>([]);
  let error = $state("");
  let view = $state<View>("stickers");
  /**
   * The changes being saved, one at a time, each built from the site as the one before left
   * it; the controls stay usable, and keep the focus, while they are on their way.
   */
  const turns = new Turns();
  /** The last change asked for, answering whether it was made; null once it is done. */
  let saving: Promise<boolean> | null = null;
  /** Whether Print waits for the changes being saved; it is marked unavailable meanwhile. */
  let waiting = $state(false);
  /**
   * How many characters the isolation instructions field holds: what the site holds whenever it
   * is fetched or saved, and what is typed meanwhile.
   */
  let typed = $derived(site?.isolation_instructions.length ?? 0);
  let pages = $state<HTMLElement>();

  /**
   * The site's template; when it has none, the one a new site takes (the lowest id, the seeded
   * Avery L7168 while it exists).
   */
  const template = $derived(
    templates.find((each) => each.id === site?.default_template_id) ??
      templates.reduce<Template | null>((first, each) => (first && first.id < each.id ? first : each), null),
  );
  const sheets = $derived(site && template ? layout(site, template) : null);
  /** Where the test print's calibration bar goes on each sheet, or on an extra sheet of its own. */
  const bar = $derived(
    view === "test" && template && sheets
      ? calibration(template, sheets.pages, { x: site!.nudge_x_mm, y: site!.nudge_y_mm })
      : { spots: [], extra: null },
  );
  const size = $derived(view === "map" || !template ? A4 : `${template.page_width_mm}mm ${template.page_height_mm}mm`);

  async function load(): Promise<void> {
    try {
      [site, templates] = await Promise.all([api.site(id), api.templates()]);
      error = "";
    } catch (failure) {
      error = errorMessage(failure);
    }
  }

  /**
   * Run a change to the site once the changes before it are done, and answer whether it was
   * made; say why it failed if it did, and reload the site when someone else changed it
   * meanwhile, or the record changed is gone.
   */
  function change(run: () => Promise<void>): Promise<boolean> {
    const made = turns.run(async () => {
      try {
        await run();
        error = "";
        return true;
      } catch (failure) {
        error = errorMessage(failure);
        if (failure instanceof ApiError && (failure.message === "site_changed" || failure.status === 404)) {
          site = await api.site(id).catch(() => site);
        }
        return false;
      }
    });
    saving = made;
    void made.then(() => {
      if (saving === made) saving = null;
    });
    return made;
  }

  /**
   * Print once the changes being saved are saved, so the page holds them: a control's change is
   * saved when it loses focus, which pressing Print does. When the last of them is refused it
   * prints nothing, and its message says why. A press while it waits is ignored.
   */
  async function printSaved(): Promise<void> {
    if (waiting) return;
    if (saving) {
      waiting = true;
      const saved = await saving;
      waiting = false;
      if (!saved) return;
      await tick();
      fitAll();
    }
    printPage();
  }

  /** Save some of the site's settings, keeping the rest as the site holds them when its turn comes. */
  const save = (changes: Partial<SiteUpdate>) =>
    change(async () => {
      site = { ...site!, ...(await api.updateSite(id, settings(site!, changes))) };
    });

  /**
   * Save what a control now holds as some of the site's settings; a refused change puts the
   * control back to what the site holds (`stored`), so it never shows what was not saved.
   */
  async function saveFrom(control: Control, changes: Partial<SiteUpdate>, stored: (site: SiteDetail) => unknown) {
    if (!(await save(changes))) control.value = String(stored(site!));
  }

  /** Whether the site, as last fetched, prints a row's labels; undefined for a row it no longer holds. */
  const printed = (id: number) => site?.panels.flatMap((panel) => panel.rows).find((each) => each.id === id)?.print;

  /**
   * Print a row's labels or leave them out, as its box now says, then reload the site, whose
   * revision has moved on; a refused change ticks or unticks the box to what the site holds.
   */
  async function toggle(box: HTMLInputElement, row: Row): Promise<void> {
    const print = box.checked;
    const saved = await change(async () => {
      const current = site!.panels.flatMap((panel) => panel.rows).find((each) => each.id === row.id) ?? row;
      await api.updateRow(row.id, { ...rowBody(current), print }, site!.revision);
      site = await api.site(id);
    });
    if (!saved) box.checked = printed(row.id) ?? row.print;
  }

  /** List a template just made, by name as the API lists them, and take it as the site's own. */
  async function added(made: Template): Promise<void> {
    templates = [...templates, made].sort((a, b) => a.name.localeCompare(b.name));
    await save({ default_template_id: made.id });
  }

  /** A number typed into a nudge field, or 0 when it is blank. */
  const nudge = (input: HTMLInputElement) => (input.value === "" ? 0 : input.valueAsNumber);

  /** Fit the text of every label, sticker and warning shown. */
  function fitAll(): void {
    for (const box of pages?.querySelectorAll<HTMLElement>(".fit") ?? []) fit(box);
  }

  // Refit whenever what is shown changes, once it is drawn.
  $effect(() => {
    void [sheets, view, site];
    void tick().then(fitAll);
  });

  // The printed page takes the size of what is shown: the sticker sheets without margins, the
  // door map with its own on every page.
  $effect(() => {
    const style = document.createElement("style");
    style.dataset.print = "";
    style.textContent = `@page { size: ${size}; margin: ${view === "map" ? `${MAP_MARGIN_MM}mm` : "0"}; }`;
    document.head.append(style);
    return () => style.remove();
  });

  onMount(() => {
    void load();
    // Text measured before the fonts arrive is measured in a fallback font.
    void document.fonts?.ready.then(fitAll);
  });
</script>

<div class="print-view">
  <div class="screen">
    <p><a href="#/sites/{id}">Back to the site</a></p>
    {#if error}<p role="alert">{error}</p>{/if}
    {#if site}
      <h1>Print {site.name}</h1>
      <div class="tabs" role="radiogroup" aria-label="What to print">
        {#each VIEWS as option (option.value)}
          <label><input type="radio" name="view" value={option.value} bind:group={view} /> {option.label}</label>
        {/each}
      </div>
      <p class="note">{HOW[view]}</p>
      {#if view !== "map"}
        <div class="controls">
          <label>
            Sticker template
            <select
              value={template?.id}
              onchange={(event) =>
                void saveFrom(
                  event.currentTarget,
                  { default_template_id: Number(event.currentTarget.value) },
                  () => template?.id,
                )}
            >
              {#each templates as each (each.id)}<option value={each.id}>{each.name}</option>{/each}
            </select>
          </label>
          <label>
            Printer nudge right (mm)
            <input
              type="number"
              step="0.5"
              min="-20"
              max="20"
              value={site.nudge_x_mm}
              onchange={(event) =>
                void saveFrom(event.currentTarget, { nudge_x_mm: nudge(event.currentTarget) }, (s) => s.nudge_x_mm)}
            />
          </label>
          <label>
            Printer nudge down (mm)
            <input
              type="number"
              step="0.5"
              min="-20"
              max="20"
              value={site.nudge_y_mm}
              onchange={(event) =>
                void saveFrom(event.currentTarget, { nudge_y_mm: nudge(event.currentTarget) }, (s) => s.nudge_y_mm)}
            />
          </label>
        </div>
        <details class="add-template" open={!template}>
          <summary>Add a sticker template</summary>
          <TemplateForm {api} onmade={added} />
        </details>
        <fieldset>
          <legend>Rows to print</legend>
          {#each site.panels as panel (panel.id)}
            {#each panel.rows as row, index (row.id)}
              <label class="check">
                <input type="checkbox" checked={row.print} onchange={(event) => void toggle(event.currentTarget, row)} />
                {panel.name} · Row {index + 1}
              </label>
            {/each}
          {:else}
            <p class="muted">No panels yet.</p>
          {/each}
        </fieldset>
      {/if}
      <label class="instructions">
        Isolation instructions, printed on the warning stickers and the door map
        <textarea
          rows="3"
          value={site.isolation_instructions}
          maxlength={MAX_INSTRUCTIONS}
          aria-describedby="instructions-hint"
          placeholder="How to make this installation safe to work on, in your own words"
          oninput={(event) => (typed = event.currentTarget.value.length)}
          onchange={(event) => {
            const control = event.currentTarget;
            void saveFrom(control, { isolation_instructions: control.value }, (s) => s.isolation_instructions).then(
              () => (typed = control.value.length),
            );
          }}
        ></textarea>
      </label>
      <p class="muted hint" id="instructions-hint">
        A warning sticker holds a few hundred characters legibly; the door map prints them all. {typed} of
        {MAX_INSTRUCTIONS} characters.
      </p>
      {#if !template && view !== "map"}
        <p role="alert">There is no sticker template yet: add one above.</p>
      {:else if template && view !== "map" && sheets}
        {#if sheets.tooLarge.length > 0}
          <div role="alert">
            Too large for a label of {template.name}, so left out:
            <ul>
              {#each sheets.tooLarge as piece, index (index)}<li>{piece.caption}</li>{/each}
            </ul>
          </div>
        {/if}
        <p class="muted">
          {sheets.pages.length === 1 ? "1 sheet" : `${sheets.pages.length} sheets`} of {template.name}.
        </p>
      {/if}
      <p>
        <!-- Marked unavailable rather than disabled, so it keeps the focus while it waits. -->
        <button type="button" onclick={() => void printSaved()} aria-busy={waiting} aria-disabled={waiting}>
          {waiting ? "Saving, then printing…" : "Print"}
        </button>
      </p>
    {/if}
  </div>
  {#if site}
    <div class="pages" bind:this={pages}>
      {#if view === "map"}
        <DoorMap {site} {today} />
      {:else if template && sheets}
        {#each sheets.pages as page, index (index)}
          <StickerSheet {site} {template} {page} test={view === "test"} cal={bar.spots[index] ?? null} />
        {:else}
          <p class="empty">Nothing to print: choose a row with devices on it.</p>
        {/each}
        {#if bar.extra && sheets.pages.length > 0}
          <StickerSheet {site} {template} page={{ stickers: [] }} test cal={bar.extra} />
        {/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.25rem;
    margin-bottom: 0.5rem;
  }

  .note {
    padding: 0.5rem 0.75rem;
    border-radius: 6px;
    background: #ffe27a;
    color: #222;
  }

  .controls {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
    gap: 0.75rem;
  }

  .add-template {
    margin-top: 1rem;
  }

  fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1.25rem;
    margin: 1rem 0;
  }

  .check {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }

  .instructions {
    display: block;
    margin: 1rem 0 0.25rem;
  }

  .hint {
    margin-top: 0;
  }

  .instructions textarea {
    width: 100%;
  }

  .pages {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    align-items: flex-start;
    overflow-x: auto;
    padding: 0.5rem 0;
  }

  .pages :global(.page) {
    flex: none;
    box-shadow: 0 2px 10px rgb(0 0 0 / 18%);
    print-color-adjust: exact;
  }

  @media print {
    :global(body:has(.print-view)) {
      background: #fff;
    }

    :global(body:has(.print-view) .app-bar),
    .screen {
      display: none;
    }

    :global(main:has(.print-view)) {
      max-width: none;
      margin: 0;
      padding: 0;
    }

    .pages {
      display: block;
      overflow: visible;
      padding: 0;
    }

    .pages :global(.page) {
      box-shadow: none;
      break-after: page;
    }

    .pages :global(.page:last-child) {
      break-after: auto;
    }
  }
</style>
