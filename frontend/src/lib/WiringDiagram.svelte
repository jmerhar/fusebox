<!--
  @component
  A site's single-line diagram as SVG, drawn from the layout the API sends: the shaded regions a
  backup unit keeps supplied, outlined, a line for every supply link (cables thick, wiring thin, a source's
  connection dashed) with the phases a crossed feed swaps beside it, and a box for every element
  with its symbol, group colour, text and, when it is on a power source's path to the grid, fed
  from where one connects or supplied by a backup unit on that path, a lightning mark. `view` shows part of the drawing (a printed
  page), drawing only what reaches into it; the whole by default. With `href`, every box is a
  link to that address for its element, named by what its box says and what keeps it supplied
  when it is backed up, and the drawing a group of links rather than an image.
-->
<script lang="ts">
  import type { Diagram, DiagramEdge, DiagramRect, DiagramRef, SiteDetail } from "./api";
  import { INSIDE, LIVE_MARK, SYMBOLS, boxName, crop, crossedLines, crossedText, describe, refKey, type Drawn } from "./diagram";

  let {
    diagram,
    site,
    view,
    width,
    height,
    href,
  }: { diagram: Diagram; site: SiteDetail; view?: DiagramRect; width: string; height: string; href?: (ref: DiagramRef) => string } =
    $props();

  /** The order the kinds of line are drawn in: where lines share a run, wiring is drawn over a
   * source's dashed connection and a cable over both, so a solid line is never broken up. */
  const LAYER: Record<DiagramEdge["kind"], number> = { source: 0, wire: 1, cable: 2 };

  const shown = $derived(view ?? { x: 0, y: 0, width: diagram.width, height: diagram.height });
  /** What the view reaches: the whole, or a printed page's part of it. */
  const part = $derived(view ? crop(diagram, view) : diagram);
  const edges = $derived([...part.edges].sort((a, b) => LAYER[a.kind] - LAYER[b.kind]));
  const drawn = $derived(describe(site, part));
  /** A polyline's points as SVG writes them. */
  const points = (list: { x: number; y: number }[]) => list.map((point) => `${point.x},${point.y}`).join(" ");
</script>

<svg
  class="wiring"
  viewBox="{shown.x} {shown.y} {shown.width} {shown.height}"
  {width}
  {height}
  role={href ? "group" : "img"}
  aria-label="Wiring diagram of {site.name}"
>
  <g class="regions">
    {#each part.regions as region, index (index)}
      <rect class="backed-up" x={region.rect.x} y={region.rect.y} width={region.rect.width} height={region.rect.height} rx="10" />
    {/each}
  </g>
  <g class="edges">
    {#each edges as edge (refKey(edge.child))}
      <g class="edge {edge.kind}" data-child={refKey(edge.child)} data-parent={refKey(edge.parent)}>
        {#if edge.kind === "cable"}<polyline class="sheath" points={points(edge.points)} />{/if}
        <polyline class="core" points={points(edge.points)} />
        {#if edge.label}
          <g class="crossed">
            <title>Phases crossed: {crossedText(edge)} (the supply's phase, then the phase it arrives on)</title>
            {#each crossedLines(edge, edge.label) as line, index (index)}
              <text x={line.x} y={line.y} font-size={line.size} text-anchor="end">{line.text}</text>
            {/each}
          </g>
        {/if}
      </g>
    {/each}
  </g>
  <g class="boxes">
    {#snippet box(item: Drawn)}
      <g
        class="box"
        class:source={item.source}
        data-key={item.key}
        transform="translate({item.box.rect.x} {item.box.rect.y})"
      >
        <title>{item.tooltip}</title>
        <rect class="frame" width={item.box.rect.width} height={item.box.rect.height} rx="4" />
        {#if item.colour}
          <rect class="group-band" width={INSIDE.band} height={item.box.rect.height} fill={item.colour} />
        {/if}
        <path
          class="symbol"
          d={SYMBOLS[item.kind] ?? SYMBOLS.other}
          transform="translate({INSIDE.symbolX} {INSIDE.symbolY})"
        />
        {#each item.lines as line (line.part)}
          <text class={line.part} x={line.x} y={line.y} font-size={line.size} text-anchor={line.anchor}>{line.text}</text>
        {/each}
        {#if item.live}
          <path
            class="live-mark"
            d={LIVE_MARK}
            transform="translate({INSIDE.symbolX + (INSIDE.symbol - INSIDE.badge) / 2} {item.box.rect.height - INSIDE.badgeInset - INSIDE.badge})"
          />
        {/if}
      </g>
    {/snippet}
    {#each drawn as item (item.key)}
      {#if href}
        <a class="select" href={href(item.box.ref)} aria-label="Edit {boxName(item)}">{@render box(item)}</a>
      {:else}
        {@render box(item)}
      {/if}
    {/each}
  </g>
</svg>

<style>
  .wiring {
    --wd-paper: var(--surface);
    --wd-ink: var(--text);
    --wd-muted: var(--muted);
    --wd-line: var(--text);
    --wd-shade: var(--positive-bg);
    --wd-shade-edge: var(--positive);
    --wd-source: var(--warning);
    --wd-live: var(--warning);
    display: block;
    font-family: ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace;
  }

  @media print {
    .wiring {
      --wd-paper: #ffffff;
      --wd-ink: #1d2321;
      --wd-muted: #4b5652;
      --wd-line: #1d2321;
      --wd-shade: #e3f1e8;
      --wd-shade-edge: #1f7a4d;
      --wd-source: #b06f00;
      --wd-live: #c98a00;
    }
  }

  /* The shading alone is too faint to see against the paper, so a dashed edge outlines it. */
  .backed-up {
    fill: var(--wd-shade);
    stroke: var(--wd-shade-edge);
    stroke-width: 1.5;
    stroke-dasharray: 8 5;
  }

  .edge polyline {
    fill: none;
    stroke-linejoin: round;
  }

  .edge.wire .core {
    stroke: var(--wd-line);
    stroke-width: 1.5;
  }

  .edge.cable .sheath {
    stroke: var(--wd-line);
    stroke-width: 5;
  }

  .edge.cable .core {
    stroke: var(--wd-paper);
    stroke-width: 1.5;
  }

  .edge.source .core {
    stroke: var(--wd-source);
    stroke-width: 2;
    stroke-dasharray: 6 4;
  }

  .crossed text {
    font-weight: 700;
  }

  .frame {
    fill: var(--wd-paper);
    stroke: var(--wd-line);
    stroke-width: 1.25;
  }

  .box.source .frame {
    stroke: var(--wd-source);
    stroke-width: 2;
    stroke-dasharray: 5 3;
  }

  .symbol {
    fill: none;
    stroke: var(--wd-ink);
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .box.source .symbol {
    stroke: var(--wd-source);
  }

  .select {
    cursor: pointer;
    outline: none;
  }

  .select:hover .frame {
    stroke-width: 2.5;
  }

  .select:focus-visible .frame {
    stroke: var(--accent);
    stroke-width: 3;
  }

  .live-mark {
    fill: var(--wd-live);
    stroke: var(--wd-ink);
    stroke-width: 0.6;
  }

  text {
    fill: var(--wd-ink);
  }

  .heading {
    fill: var(--wd-muted);
  }

  .title {
    font-weight: 700;
  }

  .phase,
  .detail {
    fill: var(--wd-muted);
  }
</style>
