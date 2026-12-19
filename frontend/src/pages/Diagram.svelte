<!--
  @component
  A site's wiring diagram page: the diagram on screen, scrolled, dragged or moved with the arrow
  keys and zoomed, or as a text version of the supply tree, with its legend, a warning when the
  site has a power source, and the elements not connected to a grid connection; and, while the
  browser prints, the same diagram on A4, A3 or Letter pages, split between boxes when it does
  not fit one page at a readable size, each page captioned with its number among every sheet
  printed and its row and column. On screen every box, entry of the text version and
  unconnected element links to the site's editor with that element selected; coming back to the
  page finds its zoom, text version, scroll and the link followed as they were left.
-->
<script lang="ts" module>
  /** How a site's diagram was last left on screen: zoom, text version, scroll, and the link
   * followed from it, so going back to it finds it as it was. */
  interface Kept {
    zoom: number;
    textual: boolean;
    left: number;
    top: number;
    followed: string;
  }
  /** Each site's diagram as it was last left, for this visit to the app. */
  const kept: Record<number, Kept> = {};

  /** Forget how every diagram was left, as a fresh visit to the app does. */
  export function forgetViews(): void {
    for (const id of Object.keys(kept)) delete kept[Number(id)];
  }
</script>

<script lang="ts">
  import { flushSync, onMount, tick } from "svelte";
  import NotFound from "../components/NotFound.svelte";
  import SiteHeader from "../components/SiteHeader.svelte";
  import { ApiError, type Api, type Diagram, type DiagramRef, type SiteDetail } from "../lib/api";
  import {
    LIVE_MARK,
    LIVE_MEANING,
    PRINT_MARGIN,
    SOURCES_NOTE,
    branchText,
    describe,
    printPlan,
    refKey,
    supplyTree,
    unconnectedText,
    type Branch,
    type Paper,
  } from "../lib/diagram";
  import { selectHref } from "../lib/editor.svelte";
  import { errorMessage } from "../lib/errors";
  import { pannable } from "../lib/pan";
  import WiringDiagram from "../lib/WiringDiagram.svelte";

  let { api, id, print = () => window.print() }: { api: Api; id: number; print?: () => void } = $props();

  /** How far the view zooms in and out, and the step between. */
  const ZOOM = { least: 0.25, most: 2, step: 1.25 };

  let site = $state<SiteDetail | null>(null);
  let diagram = $state<Diagram | null>(null);
  let error = $state("");
  /** Whether the site was not there when the page opened: deleted, or never made. */
  let gone = $state(false);
  let zoom = $state(1);
  let paper = $state<Paper>("A3");
  let viewport = $state<HTMLElement | null>(null);
  let textual = $state(false);
  /** Whether the browser is printing: the printed pages, a drawing each, exist only then. */
  let printing = $state(false);

  const plan = $derived(diagram ? printPlan(diagram, paper) : null);
  /** The text version's tree, made only while it is shown. */
  const tree = $derived(textual && site && diagram ? supplyTree(describe(site, diagram), diagram) : []);
  /** The diagram's printed pages: none when nothing is drawn. */
  const drawnPages = $derived(diagram && plan && diagram.boxes.length > 0 ? plan.pages : []);
  /** How many sheets printing makes: the diagram's pages, and one listing what is not connected. */
  const sheets = $derived(drawnPages.length + (diagram && diagram.unconnected.length > 0 ? 1 : 0));
  /** The link last followed from the page, to give the focus back to on returning. */
  let followed = "";
  /** How far the view is scrolled, as it last scrolled. */
  let scrolled = { left: 0, top: 0 };

  /** The address of the editor with `ref`'s element selected. */
  const editHref = (ref: DiagramRef): string => selectHref(id, ref.type, ref.id);

  /** Render the printed pages at once, so the browser lays them out for the print it is about
   * to make. */
  function startPrinting(): void {
    printing = true;
    flushSync();
  }

  /** Zoom by `factor`, within the bounds; a press at a bound does nothing. */
  function zoomBy(factor: number): void {
    zoom = Math.min(ZOOM.most, Math.max(ZOOM.least, zoom * factor));
  }

  /** What a printed page's caption says after the site's name: which page, of every sheet
   * printed, and where it sits among the diagram's pages when there are several. */
  function pageCaption(row: number, column: number, index: number): string {
    if (sheets < 2) return "wiring diagram";
    const place = plan!.rows > 1 || plan!.columns > 1 ? ` · row ${row}, column ${column}` : "";
    return `wiring diagram · page ${index + 1} of ${sheets}${place}`;
  }

  /** Note the link followed from the page, so returning gives it the focus again. */
  function follow(event: MouseEvent): void {
    const link = (event.target as Element).closest("a");
    if (link?.getAttribute("href")) followed = link.getAttribute("href")!;
  }

  /** Put the diagram back as it was last left for this site: zoom, text version, scroll and the
   * focus on the link followed; answer whether there was anything to put back. */
  async function restore(): Promise<boolean> {
    const last = kept[id];
    if (!last) return false;
    zoom = last.zoom;
    textual = last.textual;
    await tick();
    if (viewport) {
      viewport.scrollLeft = last.left;
      viewport.scrollTop = last.top;
      scrolled = { left: last.left, top: last.top };
    }
    const link = [...document.querySelectorAll<HTMLElement>(".diagram-page a")].find(
      (each) => last.followed !== "" && each.getAttribute("href") === last.followed,
    );
    link?.focus({ preventScroll: true });
    return true;
  }

  // Keep how the diagram is left when the page closes.
  $effect(() => () => {
    kept[id] = { zoom, textual, ...scrolled, followed };
  });

  /** Zoom so the whole width of the diagram fits the view, but never past full size. */
  function fitWidth(): void {
    if (diagram && viewport && viewport.clientWidth > 0) {
      zoom = Math.min(1, Math.max(ZOOM.least, viewport.clientWidth / diagram.width));
    }
  }

  // The browser's print view takes its page size and orientation from @page, which only a
  // stylesheet can set; this one lives while the page is open.
  $effect(() => {
    if (!plan) return;
    const style = document.createElement("style");
    style.dataset.diagramPage = "";
    style.textContent = `@page { size: ${plan.size}; margin: ${PRINT_MARGIN}mm; }`;
    document.head.append(style);
    return () => style.remove();
  });

  /** Whether the view is fitted to the width once drawn; not when it is put back as it was. */
  let fitting = true;

  onMount(async () => {
    try {
      [site, diagram] = await Promise.all([api.site(id), api.diagram(id)]);
      if (await restore()) fitting = false;
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) gone = true;
      else error = errorMessage(failure);
    }
  });

  $effect(() => {
    if (viewport && fitting) fitWidth();
  });
</script>

{#snippet branches(list: Branch[])}
  {#each list as branch (branch.item.key)}
    <li>
      <a class="entry" href={editHref(branch.item.box.ref)}>{branchText(branch)}</a>
      {#if branch.children.length > 0}<ul>{@render branches(branch.children)}</ul>{/if}
    </li>
  {/each}
{/snippet}

{#snippet legend(phases: string[])}
  <ul class="legend">
    <li><svg viewBox="0 0 28 10" aria-hidden="true"><line class="sheath" x1="1" y1="5" x2="27" y2="5" /><line class="core" x1="1" y1="5" x2="27" y2="5" /></svg>Cable between places</li>
    <li><svg viewBox="0 0 28 10" aria-hidden="true"><line class="wire" x1="1" y1="5" x2="27" y2="5" /></svg>Wiring inside a panel</li>
    <li><svg viewBox="0 0 28 10" aria-hidden="true"><line class="source" x1="1" y1="5" x2="27" y2="5" /></svg>A power source's connection</li>
    <li><span class="swatch shade" aria-hidden="true"></span>Kept supplied by the backup unit, with the sources connected into it</li>
    <li><svg viewBox="0 0 14 14" aria-hidden="true"><path class="live" d={LIVE_MARK} /></svg>{LIVE_MEANING}</li>
    <li><strong class="crossed">{phases[0]} (site {phases[1]})</strong>A circuit's phase in the grid connection's terms, after its panel's own name for it where the two differ</li>
    <li><strong class="crossed">{phases[2]}→{phases[0]}</strong>Phases crossed: the supply's phase, then the phase it arrives on</li>
    <li><span class="swatch band" aria-hidden="true"></span>The colour band of its RCD group</li>
    <li><span class="small-caps">Panel</span>Above a label: the panel it is in, for a panel's incoming device or a label another panel uses too</li>
  </ul>
{/snippet}

<svelte:window onbeforeprint={startPrinting} onafterprint={() => (printing = false)} />

<svelte:head>
  {#if site}<title>Wiring diagram of {site.name} · Fusebox</title>{/if}
</svelte:head>

{#if gone}
  <NotFound message="There is no site here: it may have been deleted." />
{:else}
<!-- Clicks are only noted here, for the focus to come back to the link followed. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="diagram-page" onclick={follow}>
  {#if site}<SiteHeader {id} name={site.name} current="diagram" />{/if}
  {#if error}<p role="alert" class="alert bad">{error}</p>{/if}
  {#if site && diagram && plan}
    <div class="screen-only">
      {#if diagram.power_sources}<p class="warning" role="note">{SOURCES_NOTE}</p>{/if}
      <div class="toolbar">
        <!-- Marked unavailable at a bound rather than disabled, so a button keeps the focus. -->
        <button type="button" class="secondary small" aria-label="Zoom out" aria-disabled={zoom <= ZOOM.least} onclick={() => zoomBy(1 / ZOOM.step)}>−</button>
        <output aria-label="Zoom">{Math.round(zoom * 100)}%</output>
        <button type="button" class="secondary small" aria-label="Zoom in" aria-disabled={zoom >= ZOOM.most} onclick={() => zoomBy(ZOOM.step)}>+</button>
        <button type="button" class="secondary small" onclick={fitWidth}>Fit width</button>
        <button type="button" class="secondary small" aria-pressed={textual} onclick={() => (textual = !textual)}>Text version</button>
        {#if sheets > 0}
          <label class="paper">Paper
            <select bind:value={paper}>
              <option value="A4">A4</option>
              <option value="A3">A3</option>
              <option value="Letter">Letter</option>
            </select>
          </label>
          <button
            type="button"
            class="small"
            onclick={() => {
              startPrinting();
              print();
            }}>Print</button
          >
        {/if}
      </div>
      {#if sheets > 0}
        <p class="muted">
          Prints on {sheets === 1 ? "one page" : `${sheets} pages`}, {plan.size}. Print at 100% (actual size) with background
          graphics on.
        </p>
      {/if}
      {#if diagram.boxes.length === 0}
        <p class="muted">Nothing is connected to a grid connection yet: add one, and feed the rest of the installation from it.</p>
      {:else if textual}
        <p class="muted">Lightning mark: {LIVE_MEANING}.</p>
        <ul class="supply-tree" aria-label="The supply tree">{@render branches(tree)}</ul>
      {:else}
        <!-- A scrolled view the keyboard reaches, so the arrow keys can move it: a labelled
             region with a tab stop, the pattern for a scrollable area. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div
          class="view"
          bind:this={viewport}
          onscroll={() => (scrolled = { left: viewport!.scrollLeft, top: viewport!.scrollTop })}
          use:pannable
          role="region"
          aria-label="The drawing: drag it, or use the arrow keys, to move around"
          tabindex="0"
        >
          <WiringDiagram
            {diagram}
            {site}
            href={editHref}
            width={String(diagram.width * zoom)}
            height={String(diagram.height * zoom)}
          />
        </div>
      {/if}
      {@render legend(site.phase_names)}
      {#if diagram.unconnected.length > 0}
        <section aria-labelledby="unconnected">
          <h2 id="unconnected">Not connected</h2>
          <p class="muted">Their supply does not lead to a grid connection, so the diagram leaves them out.</p>
          <ul class="list">
            {#each diagram.unconnected as ref (refKey(ref))}<li><a href={editHref(ref)}>{unconnectedText(site, ref)}</a></li>{/each}
          </ul>
        </section>
      {/if}
    </div>
    {#if printing}
      <div class="print-only">
        {#each drawnPages as page, index (index)}
          <section class="sheet" style:width="{plan.width}mm" style:height="{plan.height + plan.footer - 1}mm">
            <WiringDiagram {diagram} {site} view={page} width="{page.width * plan.scale}mm" height="{page.height * plan.scale}mm" />
            <footer>
              <p class="caption"><strong>{site.name}</strong> · {pageCaption(page.row, page.column, index)}</p>
              {#if diagram.power_sources}<p class="sources-note">{SOURCES_NOTE}</p>{/if}
              {@render legend(site.phase_names)}
            </footer>
          </section>
        {/each}
        {#if diagram.unconnected.length > 0}
          <section class="sheet list-sheet">
            <h2>{site.name} · not connected to a grid connection{sheets > 1 ? ` · page ${sheets} of ${sheets}` : ""}</h2>
            {#if diagram.power_sources}<p class="sources-note">{SOURCES_NOTE}</p>{/if}
            <ul>
              {#each diagram.unconnected as ref (refKey(ref))}<li>{unconnectedText(site, ref)}</li>{/each}
            </ul>
          </section>
        {/if}
      </div>
    {/if}
  {/if}
</div>
{/if}

<style>
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .toolbar output {
    min-width: 3.5rem;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  .paper {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    margin: 0 0.5rem;
  }

  .view {
    overflow: auto;
    max-height: calc(100vh - 14rem);
    min-height: 12rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--surface);
    cursor: grab;
  }

  .view:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .supply-tree {
    padding-left: 0;
    list-style: none;
  }

  .supply-tree :global(ul) {
    padding-left: 1.25rem;
    margin: 0.25rem 0;
  }

  .view:global(.panning) {
    cursor: grabbing;
    user-select: none;
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1.25rem;
    padding: 0;
    margin: 0.75rem 0;
    list-style: none;
    font-size: 0.875rem;
    color: var(--muted);
  }

  .legend li {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }

  .legend svg {
    width: 1.75rem;
    height: 0.75rem;
    overflow: visible;
  }

  .legend svg:has(.live) {
    width: 0.9rem;
    height: 0.9rem;
  }

  .legend line {
    stroke: var(--text);
    stroke-width: 1.5;
  }

  .legend .sheath {
    stroke-width: 5;
  }

  .legend .core {
    stroke: var(--surface);
  }

  .legend .source {
    stroke: var(--warning);
    stroke-width: 2;
    stroke-dasharray: 6 4;
  }

  .legend .live {
    fill: var(--warning);
    stroke: var(--text);
    stroke-width: 0.6;
  }

  .legend .crossed {
    font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
    color: var(--text);
  }

  .swatch {
    display: inline-block;
    width: 1.25rem;
    height: 0.75rem;
    border-radius: 2px;
  }

  .swatch.shade {
    background: var(--positive-bg);
    border: 1px dashed var(--positive);
  }

  .swatch.band {
    width: 0.35rem;
    background: #e8a33d;
  }

  .small-caps {
    font-size: 0.7em;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .print-only {
    display: none;
  }

  @media print {
    .screen-only {
      display: none;
    }

    .print-only {
      display: block;
    }

    :global(body:has(.diagram-page)) {
      background: #ffffff;
      color: #1d2321;
    }

    :global(body:has(.diagram-page) .app-bar) {
      display: none;
    }

    :global(body:has(.diagram-page) main) {
      max-width: none;
      margin: 0;
      padding: 0;
    }

    .sheet {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      break-inside: avoid;
    }

    .sheet + .sheet {
      break-before: page;
    }

    .sheet footer {
      font-size: 7pt;
      line-height: 1.3;
    }

    /* The drawing keeps its printed size; the footer has the room below it. */
    .sheet :global(svg.wiring) {
      flex-shrink: 0;
    }

    .sheet footer p {
      margin: 1mm 0 0.5mm;
    }

    .sheet footer .caption {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .sources-note {
      padding-left: 1.5mm;
      border-left: 1mm solid #c98a00;
      font-weight: 700;
      color: #1d2321;
    }

    .sheet .legend {
      gap: 0 4mm;
      margin: 0;
      font-size: 6.5pt;
      color: #4b5652;
    }

    .legend line,
    .legend .live {
      stroke: #1d2321;
    }

    .legend .core {
      stroke: #ffffff;
    }

    .legend .source {
      stroke: #b06f00;
    }

    .legend .live {
      fill: #c98a00;
    }

    .legend .crossed {
      color: #1d2321;
    }

    .swatch.shade {
      background: #e3f1e8;
      border-color: #1f7a4d;
    }

    .list-sheet {
      display: block;
      height: auto;
      font-size: 10pt;
    }
  }
</style>
