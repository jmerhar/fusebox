<!--
  A site's print view: the sticker sheets on the template chosen, the plain-paper test print, or
  the door map, at true size, for the browser to print at 100%. The controls (the template, the
  rows and warning stickers to print, the printer nudge, and each cupboard's warning stickers,
  added, worded and deleted here) save to the site, and the sticker templates every site shares
  can be added, changed and deleted; they and
  the rest of the app are hidden in print, and @page takes the size of what is shown, without
  margins for the sticker sheets and with the door map's own. Every label's text is shrunk to
  fit once the page is drawn and its fonts are loaded, and the page lists the pieces whose text
  it could not fit legibly, and those printing off the paper or into the edge a printer cannot
  reach. The sheets can start at a later label of the first sheet, for one partly used, which
  is not saved. Each cupboard has a door map of its own, for its own door: one cupboard's is
  printed, the first unless another is chosen, or every cupboard's, each from a new page. The
  address names what is shown (`?view=map&cupboard=Studio`, `?view=map&maps=all`, `?view=test`)
  and follows it, so a link opens the same.
-->
<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import DoorMap from "../components/print/DoorMap.svelte";
  import StickerSheet from "../components/print/StickerSheet.svelte";
  import NotFound from "../components/NotFound.svelte";
  import TemplateForm from "../components/print/TemplateForm.svelte";
  import { ApiError, type Api, type Row, type SiteDetail, type SiteUpdate, type Sticker, type StickerIn, type Template } from "../lib/api";
  import { rowBody } from "../lib/bodies";
  import { errorMessage } from "../lib/errors";
  import { fit, fitLine } from "../lib/fit";
  import { clashes, clashText, cupboardNamed, cupboards } from "../lib/labels";
  import { LIMITS } from "../lib/limits";
  import { MAP_MARGIN_MM, mapsOf } from "../lib/print/doormap";
  import { calibration, layout, offPaper, PRINTER_MARGIN_MM } from "../lib/print/sheets";
  import { DEFAULT_TITLE, defaultText, missing, sourceNames } from "../lib/print/warning";
  import { ChangeRunner } from "../lib/runner.svelte";
  import { settings } from "../lib/settings";

  let {
    api,
    id,
    query = "",
    today = new Date(),
    printPage = () => print(),
    confirmDelete = (question: string) => confirm(question),
  }: {
    api: Api;
    id: number;
    /** The address's query: what to show, `view` (stickers, test or map), and which door maps, `cupboard` or `maps=all`. */
    query?: string;
    today?: Date;
    printPage?: () => void;
    confirmDelete?: (question: string) => boolean;
  } = $props();

  /** A form control whose value is a site setting. */
  type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  /** What the page shows and prints. */
  type View = "stickers" | "test" | "map";
  const VIEWS: View[] = ["stickers", "test", "map"];
  /** How to print each view, said above it and hidden in print. */
  const HOW: Record<View, string> = {
    stickers: "Print on the sticker sheets at 100% (actual size), margins none, background graphics on. Cut along the dashed lines.",
    test: "Print on plain paper at 100% (actual size), margins none, background graphics on. The pink bar must measure 100 mm and the pink outlines are the labels' edges: hold the page against a sticker sheet and the panel, and set the printer nudge if it is off.",
    map: "Print on plain paper of the size chosen at 100% (actual size), margins default, background graphics on.",
  };
  /** The paper the door map prints on, in millimetres. */
  const MAP_PAPER = { A4: { width: 210, height: 297 }, Letter: { width: 215.9, height: 279.4 } } as const;
  type MapPaper = keyof typeof MAP_PAPER;
  /** The furthest the printer nudge shifts a sheet either way, in millimetres, as the API takes it. */
  const MAX_NUDGE_MM = LIMITS.site.nudge;
  /** What a piece's text that could not be fitted legibly is, by its element's `data-part`. */
  const PARTS: Record<string, string> = {
    caption: "its caption",
    band: "a label's number",
    foot: "a label's rating and phase",
    name: "a label's name and details",
    warning: "the warning's words",
  };

  let site = $state<SiteDetail | null>(null);
  let templates = $state<Template[]>([]);
  let error = $state("");
  let view = $state<View>("stickers");
  /** The cupboard whose door map is chosen, by name; null for the first. */
  let cupboardName = $state<string | null>(null);
  /** Whether every cupboard's door map is printed, rather than one. */
  let allMaps = $state(false);
  /** The select's value for every cupboard's door map, which no cupboard's key can be. */
  const ALL_MAPS = "all";

  /** Show what an address's query names: its view, and its door maps. */
  function follow(address: string): void {
    const params = new URLSearchParams(address);
    const named = params.get("view");
    view = VIEWS.includes(named as View) ? (named as View) : "stickers";
    cupboardName = params.get("cupboard");
    allMaps = params.get("maps") === "all";
  }

  /** The query already followed, so the address following the page does not follow it back. */
  let followed: string | null = null;
  // What the address names is shown when the page opens, and whenever the address names something else.
  $effect.pre(() => {
    if (query !== followed) {
      followed = query;
      untrack(() => follow(query));
    }
  });
  /** Whether the site was not there when the page opened: deleted, or never made. */
  let gone = $state(false);
  /**
   * The changes being saved, the site's and the templates', one at a time, each built from the
   * site as the one before left it; the controls stay usable, and keep the focus, while they are
   * on their way. A refusal that means the page's copy is out of date fetches the site and the
   * templates again.
   */
  const changes = new ChangeRunner(async () => {
    [site, templates] = await Promise.all([api.site(id), api.templates()]);
  });
  /** The last change asked for, answering whether it was made; null once it is done. */
  let saving: Promise<true | undefined> | null = null;
  /** Whether Print waits for the changes being saved; it is marked unavailable meanwhile. */
  let waiting = $state(false);
  let pages = $state<HTMLElement>();
  /** The label of the first sheet the print starts at, for a partly used sheet; never saved. */
  let start = $state(1);
  /** Why a value typed into a control was not taken; empty when it was. */
  let invalid = $state("");
  /** The pieces holding text that could not be fitted legibly, each with what that text is. */
  let illegible = $state<string[]>([]);
  /** Whether the templates' section is open: at first only when there are none to print on. */
  let showTemplates = $state(false);
  /** The template whose form is open to change it, if any. */
  let editing = $state<number | null>(null);
  /** What became of the last change to the templates, or why it was refused. */
  let templateNote = $state("");
  let templateProblem = $state("");
  let templateList = $state<HTMLElement>();

  /**
   * The site's template; when it has none, the one a new site takes (the lowest id, the seeded
   * Avery L7168 while it exists).
   */
  const template = $derived(
    templates.find((each) => each.id === site?.default_template_id) ??
      templates.reduce<Template | null>((first, each) => (first && first.id < each.id ? first : each), null),
  );
  /** How many labels one sheet of the template holds. */
  const perSheet = $derived(template ? template.columns * template.rows : 1);
  const sheets = $derived(site && template ? layout(site, template, Math.min(start, perSheet)) : null);
  /** The pieces printing off the paper or into the edge a printer cannot reach. */
  const edge = $derived(
    view !== "map" && template && sheets ? offPaper(sheets.pages, template, { x: site!.nudge_x_mm, y: site!.nudge_y_mm }) : [],
  );
  /** Where the test print's calibration bar goes on each sheet, or on an extra sheet of its own. */
  const bar = $derived(
    view === "test" && template && sheets
      ? calibration(template, sheets.pages, { x: site!.nudge_x_mm, y: site!.nudge_y_mm })
      : { spots: [], extra: null },
  );
  /** What the labels show besides their names, each a setting of the site, in the words the page uses. */
  const SHOWN = [
    ["show_details", "Details"],
    ["show_rating", "Rating"],
    ["show_phase", "Phase"],
  ] as const;
  /** Whether the door map prints its panels, and its legend of colour groups; not saved. */
  let showPanels = $state(true);
  let showLegend = $state(true);
  /** The door map's paper as chosen, else Letter when the sticker sheets are Letter, else A4. */
  let chosenPaper = $state<MapPaper | null>(null);
  const mapPaper = $derived<MapPaper>(
    chosenPaper ?? (template && Math.abs(template.page_width_mm - MAP_PAPER.Letter.width) < 1 && Math.abs(template.page_height_mm - MAP_PAPER.Letter.height) < 1 ? "Letter" : "A4"),
  );
  /** The cupboard whose door map is shown when one is: the one chosen, else the first. */
  const cupboard = $derived(site ? cupboardNamed(site, cupboardName) : undefined);
  /** The cupboards whose door maps are shown and printed, each from a new page. */
  const maps = $derived(site ? mapsOf(site, allMaps ? undefined : cupboard) : []);
  /** The labels two devices of a cupboard being printed show, which its door map cannot tell apart. */
  const mapClashes = $derived(site ? clashes(site).filter((clash) => maps.some((each) => each.key === clash.cupboard.key)) : []);

  // The address follows what is shown, replaced rather than pushed, so Back leaves the page.
  $effect(() => {
    if (!site) return;
    // `followed` is the query App makes of the address: the view, then the address's own query.
    let address = `#/sites/${id}/stickers`;
    followed = "";
    if (view === "test") {
      address += "?test";
      followed = "view=test";
    } else if (view === "map") {
      const maps = allMaps ? "maps=all" : cupboard ? `cupboard=${encodeURIComponent(cupboard.name)}` : "";
      address = `#/sites/${id}/map${maps ? `?${maps}` : ""}`;
      followed = maps ? `view=map&${maps}` : "view=map";
    }
    // Not over another page of a site, followed meanwhile, which is left for App to show.
    if (location.hash.startsWith("#/sites/") && !new RegExp(`^#/sites/${id}/(stickers|map)(\\?|$)`).test(location.hash)) return;
    if (location.hash !== address) history.replaceState(history.state, "", address);
  });

  const size = $derived(
    view === "map" || !template
      ? `${MAP_PAPER[mapPaper].width}mm ${MAP_PAPER[mapPaper].height}mm`
      : `${template.page_width_mm}mm ${template.page_height_mm}mm`,
  );

  async function load(): Promise<void> {
    try {
      [site, templates] = await Promise.all([api.site(id), api.templates()]);
      showTemplates = templates.length === 0;
      error = "";
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) gone = true;
      else error = errorMessage(failure);
    }
  }

  /**
   * Run a change to the site once the changes before it are done (`ChangeRunner.run`), and
   * answer true when it was made; `after` says whether the site is fetched again once it is.
   */
  function change(run: () => Promise<unknown>, after: "fetch" | "keep"): Promise<true | undefined> {
    const made = changes.run(async () => (await run(), true as const), { after });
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
  const save = (fields: Partial<SiteUpdate>) =>
    change(async () => {
      site = { ...site!, ...(await api.updateSite(id, settings(site!, fields))) };
    }, "keep");

  /**
   * Save what a control now holds as some of the site's settings; a refused change puts the
   * control back to what the site holds (`stored`), so it never shows what was not saved.
   */
  async function saveFrom(control: Control, fields: Partial<SiteUpdate>, stored: (site: SiteDetail) => unknown) {
    if (!(await save(fields))) control.value = String(stored(site!));
  }

  /** Save whether the labels show a part, as its box now says; a refused change ticks the box as the site holds it. */
  async function saveShown(box: HTMLInputElement, key: (typeof SHOWN)[number][0]): Promise<void> {
    if (!(await save({ [key]: box.checked }))) box.checked = site![key];
  }

  /** Whether the site, as last fetched, prints a row's labels; undefined for a row it no longer holds. */
  const printed = (id: number) => site?.panels.flatMap((panel) => panel.rows).find((each) => each.id === id)?.print;

  /**
   * Print a row's labels or leave them out, as its box now says, then fetch the site, whose
   * revision has moved on; a refused change ticks or unticks the box to what the site holds.
   */
  async function toggle(box: HTMLInputElement, row: Row): Promise<void> {
    const print = box.checked;
    const saved = await change(() => {
      const current = site!.panels.flatMap((panel) => panel.rows).find((each) => each.id === row.id) ?? row;
      return api.updateRow(row.id, { ...rowBody(current), print }, site!.revision);
    }, "fetch");
    if (!saved) box.checked = printed(row.id) ?? row.print;
  }

  /** A warning sticker as the site last fetched holds it, or `sticker` once it is gone. */
  const storedSticker = (sticker: Sticker) =>
    site?.cupboards.flatMap((cupboard) => cupboard.stickers).find((each) => each.id === sticker.id) ?? sticker;

  /** Add a warning sticker to a cupboard, worded as its warning means for it, for its owner to change. */
  async function addSticker(cupboard: ReturnType<typeof cupboards>[number]): Promise<void> {
    if (changes.busy) return;
    const body: StickerIn = { title: DEFAULT_TITLE, text: defaultText(cupboard), print: true, position: null };
    await change(() => api.createSticker(cupboard.detail.id, body, site!.revision), "fetch");
  }

  /**
   * Save a warning sticker's title, text or whether it prints, as a control now holds it, from
   * the sticker as the site holds it when its turn comes; a refused change puts the control back.
   */
  async function saveSticker(sticker: Sticker, fields: Partial<StickerIn>, undo: () => void): Promise<void> {
    const saved = await change(() => {
      const { title, text, print } = storedSticker(sticker);
      return api.updateSticker(sticker.id, { title, text, print, position: null, ...fields }, site!.revision);
    }, "fetch");
    if (!saved) undo();
  }

  /** Delete a warning sticker, once confirmed. */
  async function removeSticker(sticker: Sticker, cupboardName: string): Promise<void> {
    if (changes.busy || !confirmDelete(`Delete the warning sticker "${sticker.title}" of ${cupboardName}?`)) return;
    await change(() => api.deleteSticker(sticker.id, site!.revision), "fetch");
  }

  /** The page's heading, the site's name, which takes the focus from a button that goes once pressed. */
  let heading = $state<HTMLElement>();

  /** Make the change refused because the site changed again; its button goes, so the heading takes the focus. */
  function again(): void {
    if (changes.busy) return;
    void changes.again();
    heading?.focus();
  }

  /** List a template just made, by name as the API lists them, and take it as the site's own. */
  async function added(made: Template): Promise<void> {
    templates = byName([...templates, made]);
    templateNote = "";
    await save({ default_template_id: made.id });
  }

  /** The templates in the order the API lists them, by name. */
  const byName = (list: Template[]) => [...list].sort((a, b) => a.name.localeCompare(b.name));

  /** Move the focus to a template's Change button, or to the section's summary. */
  async function focusTemplate(template: Template | null): Promise<void> {
    await tick();
    const target = template && templateList?.querySelector<HTMLElement>(`[data-template="${template.id}"] [data-action="change"]`);
    (target ?? templateList?.closest("details")?.querySelector<HTMLElement>("summary"))?.focus();
  }

  /** Open a template's form to change it, with the focus in its first field. */
  async function edit(template: Template): Promise<void> {
    editing = template.id;
    templateNote = "";
    await tick();
    templateList?.querySelector<HTMLElement>(`[data-template="${template.id}"] input`)?.focus();
  }

  /** Close a template's form, handing the focus back to its button. */
  function stopEditing(template: Template): void {
    editing = null;
    void focusTemplate(template);
  }

  /** List a template as changed, and say so. */
  function changed(saved: Template): void {
    templates = byName(templates.map((each) => (each.id === saved.id ? saved : each)));
    templateNote = `Saved “${saved.name}”.`;
    stopEditing(saved);
  }

  /**
   * Delete a template once asked, which every site shares, in its turn among the page's changes;
   * say why beside the templates when it is refused (a site has it as its default). A press
   * while a change is on its way is ignored.
   */
  async function remove(template: Template): Promise<void> {
    if (changes.busy || !confirmDelete(`Delete the sticker template “${template.name}”? Every site shares the templates.`)) return;
    templateNote = "";
    const done = await changes.run(async () => (await api.deleteTemplate(template.id), true), {
      after: "keep",
      say: (failure) => ((templateProblem = errorMessage(failure)), ""),
    });
    if (!done) return;
    templates = templates.filter((each) => each.id !== template.id);
    templateNote = `Deleted “${template.name}”.`;
    templateProblem = "";
    await focusTemplate(null);
  }

  /** Make a change to the templates in its turn: `ChangeRunner.run`, for TemplateForm. */
  const run: ChangeRunner["run"] = (change, options) => changes.run(change, options);

  /**
   * Save a nudge field's millimetres as `field`, when it holds a number the API takes (a blank
   * field holds none); else say so and put it back to what the site holds, saving nothing.
   */
  function saveNudge(input: HTMLInputElement, field: "nudge_x_mm" | "nudge_y_mm"): void {
    const value = input.valueAsNumber;
    if (!Number.isFinite(value) || Math.abs(value) > MAX_NUDGE_MM) {
      invalid = `The printer nudge takes a number of millimetres from −${MAX_NUDGE_MM} to ${MAX_NUDGE_MM}.`;
      input.value = String(site![field]);
      return;
    }
    invalid = "";
    void saveFrom(input, { [field]: value }, (s) => s[field]);
  }

  /** Start at the label a field names, when it is one of the sheet's; else say so and put it back. */
  function startAt(input: HTMLInputElement): void {
    const value = input.valueAsNumber;
    if (!Number.isInteger(value) || value < 1 || value > perSheet) {
      invalid = `Start at a label from 1 to ${perSheet}, the labels of one sheet.`;
      input.value = String(start);
      return;
    }
    invalid = "";
    start = value;
  }

  /** The names on the door map too long for their cell even at their smallest, cut short there. */
  let mapCut = $state<string[]>([]);

  /**
   * Fit the text of every label, sticker and warning shown, and list the pieces holding text
   * that does not fit even at the smallest size it may take, and the door map's names cut short.
   */
  function fitAll(): void {
    const short: { caption: string; parts: string[] }[] = [];
    const cut: string[] = [];
    const note = (element: HTMLElement, fits: boolean) => {
      const name = element.dataset.mapName;
      if (name !== undefined) {
        if (!fits && !cut.includes(name)) cut.push(name);
        return;
      }
      const caption = element.closest<HTMLElement>(".pw")?.dataset.caption;
      const part = PARTS[element.dataset.part ?? ""];
      if (fits || caption === undefined || !part) return;
      const entry = short.find((each) => each.caption === caption) ?? short[short.push({ caption, parts: [] }) - 1]!;
      if (!entry.parts.includes(part)) entry.parts.push(part);
    };
    for (const box of pages?.querySelectorAll<HTMLElement>(".fit") ?? []) {
      // A door map's name is fitted with its words whole, so a word too wide for its cell counts
      // as not fitting; only a name cut short even at its smallest may break inside a word.
      const name = box.dataset.mapName !== undefined;
      if (name) box.style.overflowWrap = "normal";
      const fits = fit(box);
      if (name) box.style.overflowWrap = fits ? "" : "anywhere";
      note(box, fits);
    }
    for (const line of pages?.querySelectorAll<HTMLElement>(".fit-line") ?? []) note(line, fitLine(line));
    illegible = short.map(({ caption, parts }) => `${caption}: ${parts.join(", ")}`);
    mapCut = cut;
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

<svelte:head>
  {#if site}<title>Print {site.name} · Fusebox</title>{/if}
</svelte:head>

{#if gone}
  <NotFound message="There is no site here: it may have been deleted." />
{:else}
<div class="print-view">
  <div class="screen">
    {#if site}<h1 tabindex="-1" bind:this={heading}>{site.name}</h1>{/if}
    {#if error || changes.error}
      <div role="alert" class="alert bad">
        <p>{error || changes.error}</p>
        {#if changes.repeatable}
          <button type="button" class="secondary small" aria-disabled={changes.busy} onclick={again}
            >Apply my change again</button
          >
        {/if}
      </div>
    {/if}
    {#if changes.stale}
      <div role="alert" class="alert bad">
        <p>The site could not be fetched again, so what is shown may be out of date, and nothing is saved until it is: {changes.stale}</p>
        <button type="button" class="secondary small" onclick={() => changes.retry()}>Fetch it again</button>
      </div>
    {/if}
    {#if site}
      <p class="note">{HOW[view]}</p>
      {#if view === "map"}
        <div class="map-controls">
          <label
            >Cupboard
            <select
              value={allMaps ? ALL_MAPS : cupboard?.key}
              aria-describedby="cupboard-hint"
              onchange={(event) => {
                const value = event.currentTarget.value;
                allMaps = value === ALL_MAPS;
                if (!allMaps) cupboardName = cupboards(site!).find((each) => each.key === value)?.name ?? null;
              }}
            >
              {#each cupboards(site) as each (each.key)}<option value={each.key}>{each.name}</option>{/each}
              {#if cupboards(site).length > 1}<option value={ALL_MAPS}>All cupboards, each on its own page</option>{/if}
            </select>
          </label>
          <label
            >Paper
            <select value={mapPaper} onchange={(event) => (chosenPaper = event.currentTarget.value as MapPaper)}>
              {#each Object.keys(MAP_PAPER) as name (name)}<option value={name}>{name}</option>{/each}
            </select>
          </label>
          <label class="check"><input type="checkbox" bind:checked={showPanels} /> Panels</label>
          <label class="check"><input type="checkbox" bind:checked={showLegend} /> Legend</label>
        </div>
        <p class="muted hint" id="cupboard-hint">Each cupboard's door map goes on its own door. Panels in the same cupboard share one.</p>
        {#if mapCut.length > 0}
          <div role="alert">
            Names too long for their cell on the door map, so cut short there; the table under the panels gives them in full:
            <ul>
              {#each mapCut as name (name)}<li>{name}</li>{/each}
            </ul>
          </div>
        {/if}
        {#if mapClashes.length > 0}
          <div role="alert">
            Labels shown by more than one device in a cupboard, which its door map cannot tell apart; change one of each:
            <ul>
              {#each mapClashes as clash (`${clash.cupboard.key} ${clash.label}`)}<li>{clashText(site, clash)}</li>{/each}
            </ul>
          </div>
        {/if}
      {/if}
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
              min={-MAX_NUDGE_MM}
              max={MAX_NUDGE_MM}
              value={site.nudge_x_mm}
              onchange={(event) => saveNudge(event.currentTarget, "nudge_x_mm")}
            />
          </label>
          <label>
            Printer nudge down (mm)
            <input
              type="number"
              step="0.5"
              min={-MAX_NUDGE_MM}
              max={MAX_NUDGE_MM}
              value={site.nudge_y_mm}
              onchange={(event) => saveNudge(event.currentTarget, "nudge_y_mm")}
            />
          </label>
          <label>
            Start at label
            <input
              type="number"
              step="1"
              min="1"
              max={perSheet}
              value={start}
              aria-describedby="start-hint"
              onchange={(event) => startAt(event.currentTarget)}
            />
          </label>
          <label class="check"
            ><input type="checkbox" checked={view === "test"} onchange={(event) => (view = event.currentTarget.checked ? "test" : "stickers")} /> Test
            print on plain paper</label
          >
        </div>
        <p class="muted hint" id="start-hint">
          For a sheet already partly used: its labels are counted across each row, then down. Not saved.
        </p>
        {#if invalid}<p role="alert" class="alert bad">{invalid}</p>{/if}
        <details class="add-template" bind:open={showTemplates}>
          <summary>Sticker templates: add, change or delete</summary>
          <ul class="templates" bind:this={templateList}>
            {#each templates as each (each.id)}
              <li data-template={each.id}>
                {#if editing === each.id}
                  <TemplateForm {api} {run} template={each} onsaved={changed} oncancel={() => stopEditing(each)} />
                {:else}
                  <span
                    >{each.name}: {each.columns} × {each.rows} labels of {each.label_width_mm} × {each.label_height_mm} mm, on
                    {each.page_width_mm} × {each.page_height_mm} mm</span
                  >
                  <button type="button" class="secondary small" data-action="change" aria-label="Change {each.name}" onclick={() => void edit(each)}
                    >Change</button
                  >
                  <button
                    type="button"
                    class="secondary small"
                    data-action="delete"
                    aria-label="Delete {each.name}"
                    aria-disabled={changes.busy}
                    onclick={() => void remove(each)}>Delete</button
                  >
                {/if}
              </li>
            {/each}
          </ul>
          {#if templateProblem}<p role="alert" class="alert bad">{templateProblem}</p>{/if}
          <p class="muted" role="status">{templateNote}</p>
          <h2 class="form-heading">Add a sticker template</h2>
          <TemplateForm {api} {run} onsaved={added} />
        </details>
        <fieldset>
          <legend>Labels show</legend>
          {#each SHOWN as [key, word] (key)}
            <label class="check"
              ><input type="checkbox" checked={site[key]} onchange={(event) => void saveShown(event.currentTarget, key)} />
              {word}</label
            >
          {/each}
        </fieldset>
        <fieldset>
          <legend>What to print</legend>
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
          {#each cupboards(site) as cupboard (cupboard.key)}
            {#each cupboard.detail.stickers as sticker, index (sticker.id)}
              <label class="check">
                <input
                  type="checkbox"
                  checked={sticker.print}
                  onchange={(event) => {
                    const box = event.currentTarget;
                    void saveSticker(sticker, { print: box.checked }, () => (box.checked = storedSticker(sticker).print));
                  }}
                />
                {cupboard.name} · Warning {index + 1}{#if sticker.title}: {sticker.title}{/if}
              </label>
            {/each}
          {/each}
        </fieldset>
        <section class="stickers" aria-labelledby="stickers-heading">
          <h2 id="stickers-heading" class="form-heading">Warning stickers</h2>
          {#each missing(site) as cupboard (cupboard.key)}
            <p role="alert" class="alert warn">{cupboard.name} needs a warning sticker: add one below.</p>
          {/each}
          {#each cupboards(site).filter((each) => each.detail.needs_warning || each.detail.stickers.length > 0) as cupboard (cupboard.key)}
            <h3>{cupboard.name}</h3>
            {#if cupboard.detail.needs_warning}
              <p class="muted">Its second power sources: {sourceNames(site, cupboard.detail.warning_sources)}.</p>
            {:else}
              <p class="muted">Nothing in it needs a warning; its stickers print when ticked.</p>
            {/if}
            {#each cupboard.detail.stickers as sticker, index (sticker.id)}
              <div class="sticker">
                <label
                  >Title of {cupboard.name} warning {index + 1}
                  <input
                    value={sticker.title}
                    maxlength={LIMITS.sticker.title}
                    onchange={(event) => {
                      const control = event.currentTarget;
                      void saveSticker(sticker, { title: control.value }, () => (control.value = storedSticker(sticker).title));
                    }}
                  />
                </label>
                <label
                  >Text of {cupboard.name} warning {index + 1}
                  <textarea
                    rows="3"
                    value={sticker.text}
                    maxlength={LIMITS.sticker.text}
                    onchange={(event) => {
                      const control = event.currentTarget;
                      void saveSticker(sticker, { text: control.value }, () => (control.value = storedSticker(sticker).text));
                    }}
                  ></textarea>
                </label>
                <button
                  type="button"
                  class="secondary small"
                  aria-label="Delete warning {index + 1} of {cupboard.name}"
                  aria-disabled={changes.busy}
                  onclick={() => void removeSticker(sticker, cupboard.name)}>Delete</button
                >
              </div>
            {/each}
            {#if cupboard.detail.stickers.length < LIMITS.cupboard.stickers}
              <button type="button" class="secondary small" aria-disabled={changes.busy} onclick={() => void addSticker(cupboard)}
                >Add a warning sticker to {cupboard.name}</button
              >
            {/if}
          {/each}
        </section>
      {/if}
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
        {#if edge.length > 0}
          <div role="alert">
            Off the paper, or within {PRINTER_MARGIN_MM} mm of its edge where many printers cannot print, with the printer
            nudge:
            <ul>
              {#each edge as piece, index (index)}<li>{piece.caption}</li>{/each}
            </ul>
          </div>
        {/if}
        {#if illegible.length > 0}
          <div role="alert">
            Too much text to print legibly, so cut short; shorten it to print it whole:
            <ul>
              {#each illegible as line, index (index)}<li>{line}</li>{/each}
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
        {#each maps as each (each.key)}
          <DoorMap {site} cupboard={each} {today} paper={MAP_PAPER[mapPaper]} {showPanels} {showLegend} />
        {:else}
          <p class="empty">Nothing to print: add a panel first.</p>
        {/each}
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
{/if}

<style>

  .map-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.25rem;
    align-items: center;
    margin-bottom: 0.25rem;
  }

  .map-controls label {
    display: flex;
    gap: 0.5rem;
    align-items: center;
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

  .templates {
    padding: 0;
    list-style: none;
  }

  .templates li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
    align-items: center;
    padding: 0.25rem 0;
  }

  .form-heading {
    margin: 1rem 0 0;
    font-size: 1rem;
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

  .stickers .sticker {
    display: grid;
    gap: var(--space-2, 0.5rem);
    margin-block: var(--space-2, 0.5rem);
    justify-items: start;
  }

  .stickers .sticker label,
  .stickers .sticker textarea,
  .stickers .sticker input {
    width: 100%;
  }


  .hint {
    margin-top: 0;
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
