<!--
  A cupboard's door map: a page (A4 unless `paper` says otherwise) for a sleeve inside that
  cupboard's door, headed with its name, with each of its panels drawn small and coloured by RCD
  group (each row as long as its modules beside the panel's widest; each device's label in its
  band and its name under it, shrunk to fit, `doormap.cellName`), the legend, the table of its
  devices (long text wrapped), and the tips; `showPanels` and `showLegend` leave out the panels and
  the legend. In print the page's margin (`MAP_MARGIN_MM`) is the @page margin, so a site that
  runs onto more pages keeps it on every one, and no panel, table line, legend entry
  or tip is split between two pages. On screen the margin is padding around the page.
-->
<script lang="ts">
  import type { SiteDetail } from "../../lib/api";
  import { LINE_MIN_MM } from "../../lib/drawing";
  import type { Cupboard } from "../../lib/labels";
  import { legend, MAP_MARGIN_MM, mapRows, table, tips } from "../../lib/print/doormap";

  /** The band's font size, which a label too long for its cell shrinks from. */
  const BAND_FONT_MM = 2.2;
  /** The size a name under a band starts at, and the smallest it shrinks to before it is cut short. */
  const NAME_FONT_MM = 2.1;
  const NAME_MIN_MM = 1.4;

  let {
    site,
    cupboard,
    today = new Date(),
    paper = { width: 210, height: 297 },
    showPanels = true,
    showLegend = true,
  }: {
    site: SiteDetail;
    cupboard: Cupboard;
    today?: Date;
    paper?: { width: number; height: number };
    showPanels?: boolean;
    showLegend?: boolean;
  } = $props();

  const date = $derived(today.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }));
</script>

<section class="page map" aria-label="Door map of {cupboard.name}" style:--margin="{MAP_MARGIN_MM}mm" style:width="{paper.width}mm" style:min-height="{paper.height}mm">
  <h1>{cupboard.name}: circuit map</h1>
  <p class="sub">{site.name} · updated {date} · the colour shows which RCD protects a circuit</p>
  {#if showPanels}
    <div class="boards">
      {#each cupboard.panels as panel (panel.id)}
        <section aria-label="Panel {panel.name}">
          <h2>{panel.name}</h2>
          {#each mapRows(site, panel) as { row, number, share, cells } (row.id)}
            <p class="rn">Row {number}</p>
            <div class="row" style:width="{share * 100}%">
              {#each cells as cell (cell.position)}
                {#if cell.free}
                  <div class="cell free" style:flex={cell.span}></div>
                {:else}
                  <div class="cell" style:flex={cell.span}>
                    <div class="b fit-line" data-base={BAND_FONT_MM} data-min={LINE_MIN_MM} style:background={cell.colour} style:color={cell.ink}>{cell.band}</div>
                    <div class="n fit" data-base={NAME_FONT_MM} data-min={NAME_MIN_MM} data-map-name={cell.name}><div class="nm">{cell.name}</div></div>
                  </div>
                {/if}
              {/each}
            </div>
          {/each}
        </section>
      {/each}
    </div>
  {/if}
  {#if showLegend}
    <ul class="legend">
      {#each legend(site, cupboard) as entry, index (index)}
        <li><i style:background={entry.colour}></i>{entry.text}</li>
      {/each}
    </ul>
  {/if}
  <table>
    <colgroup>
      <col class="c-label" /><col class="c-name" /><col /><col class="c-device" /><col class="c-rcd" /><col class="c-phase" />
    </colgroup>
    <thead>
      <tr><th>Label</th><th>Name</th><th>What's on it</th><th>Device</th><th>RCD</th><th>Phase</th></tr>
    </thead>
    {#each table(site, cupboard) as group (group.panel.id)}
      <tbody>
        {#if group.heading}<tr class="group"><th colspan="6" scope="rowgroup">{group.heading}</th></tr>{/if}
        {#each group.lines as line (line.device.id)}
          <tr>
            <td class="label" style:border-left-color={line.colour}>{line.label}</td>
            <td class="name">{line.name}</td>
            <td class="details">{line.details}</td>
            <td class="short">{line.equipment}</td>
            <td class="short">{line.rcd}</td>
            <td class="short phase">{line.phase}</td>
          </tr>
        {/each}
      </tbody>
    {/each}
  </table>
  <div class="tips">
    {#each tips(site, cupboard) as tip, index (index)}
      <div><b>{tip.title}</b>{tip.text}</div>
    {/each}
  </div>
</section>

<style>
  .map {
    box-sizing: border-box;
    padding: var(--margin);
    background: #fff;
    color: #111;
    font: 8pt/1.25 system-ui, sans-serif;
  }

  @media print {
    .map {
      width: auto !important;
      min-height: 0 !important;
      padding: 0;
    }
  }

  h1 {
    margin: 0 0 1mm;
    font: 700 17pt/1.05 system-ui, sans-serif;
    break-after: avoid;
  }

  .sub {
    margin: 0 0 4mm;
    color: #555;
    break-after: avoid;
  }

  .boards {
    margin-bottom: 1mm;
    column-gap: 6mm;
    columns: 2;
  }

  section {
    padding-bottom: 2mm;
    break-inside: avoid;
  }

  h2 {
    margin: 0 0 1mm;
    font: 700 9pt system-ui, sans-serif;
  }

  .rn {
    margin: 0 0 0.4mm;
    color: #666;
    font-size: 6.5pt;
  }

  .row {
    display: flex;
    box-sizing: border-box;
    height: 10mm;
    margin-bottom: 1.2mm;
    border: 0.3mm solid #222;
    background: #fff;
  }

  .cell {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
    border-right: 0.2mm solid #999;
  }

  .cell:last-child {
    border-right: 0;
  }

  .b {
    height: 3.5mm;
    overflow: hidden;
    color: #fff;
    font: 700 2.2mm/3.5mm system-ui, sans-serif;
    text-align: center;
    white-space: nowrap;
  }

  .n {
    flex: 1;
    min-height: 0;
    overflow: hidden;
    padding: 0.4mm 0.5mm;
    font-family: "Barlow Condensed", "Arial Narrow", sans-serif;
    font-weight: 600;
    line-height: 1.1;
    text-align: center;
  }

  .free {
    background: repeating-linear-gradient(45deg, #ececec 0 0.8mm, #fff 0.8mm 1.6mm);
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 1mm 6mm;
    margin: 0 0 3mm;
    padding: 0;
    list-style: none;
  }

  .legend li {
    display: inline-flex;
    gap: 1.5mm;
    align-items: center;
    break-inside: avoid;
  }

  .legend i {
    display: inline-block;
    flex: none;
    width: 4mm;
    height: 3mm;
    border-radius: 0.5mm;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-size: 7pt;
    line-height: 1.15;
  }

  .c-label {
    width: 12mm;
  }

  .c-name {
    width: 40mm;
  }

  .c-device {
    width: 36mm;
  }

  /* Room for an RCD of another cupboard, after its cupboard's name, on two lines. */
  .c-rcd {
    width: 26mm;
  }

  /* Room for a phase with its grid connection's name on one line: "L3 (site L1)". */
  .c-phase {
    width: 18mm;
  }

  td.phase {
    white-space: nowrap;
  }

  tr {
    break-inside: avoid;
  }

  th,
  td {
    padding: 0.1mm 1.2mm;
    border-bottom: 0.2mm solid #d2d2d2;
    text-align: left;
    vertical-align: top;
    overflow-wrap: anywhere;
  }

  th {
    border-bottom-color: #222;
    color: #555;
    font-size: 6.5pt;
    font-weight: 600;
  }

  .group th {
    padding-top: 1.2mm;
    border-bottom-color: #888;
    color: #111;
    font-size: 7.5pt;
    font-weight: 700;
  }

  .label {
    border-left: 2.2mm solid #999;
    font-weight: 700;
  }

  .name {
    font-weight: 600;
  }

  .details {
    color: #333;
  }

  .short {
    color: #444;
  }

  .tips {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2.5mm 6mm;
    margin-top: 3mm;
    font-size: 7.5pt;
  }

  .tips b {
    display: block;
  }

  .tips div {
    white-space: pre-line;
    break-inside: avoid;
  }
</style>
