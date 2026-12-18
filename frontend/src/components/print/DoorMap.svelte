<!--
  The door map: one A4 page for a sleeve inside the cupboard door, with each panel drawn small
  and coloured by RCD group, the legend, the table of every device, and the tips. A site with
  more devices than one page holds runs onto a second.
-->
<script lang="ts">
  import type { SiteDetail } from "../../lib/api";
  import { legend, mapRows, table, tips } from "../../lib/print/doormap";

  let { site, today = new Date() }: { site: SiteDetail; today?: Date } = $props();

  const date = $derived(today.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }));
</script>

<div class="page map">
  <h1>{site.name}: circuit map</h1>
  <p class="sub">Updated {date} · the colour shows which RCD protects a circuit</p>
  <div class="panels">
    {#each site.panels as panel (panel.id)}
      <section aria-label="Panel {panel.name}">
        <h2>{panel.name}</h2>
        {#each mapRows(site, panel) as { row, number, cells } (row.id)}
          <p class="rn">Row {number}</p>
          <div class="row">
            {#each cells as cell (cell.position)}
              {#if cell.free}
                <div class="cell free" style:flex={cell.span}></div>
              {:else}
                <div class="cell" style:flex={cell.span}>
                  <div class="b" style:background={cell.colour}>{cell.band}</div>
                  {#if cell.name}<div class="n">{cell.name}</div>{/if}
                </div>
              {/if}
            {/each}
          </div>
        {/each}
      </section>
    {/each}
  </div>
  <ul class="legend">
    {#each legend(site) as entry, index (index)}
      <li><i style:background={entry.colour}></i>{entry.text}</li>
    {/each}
  </ul>
  <table>
    <thead>
      <tr><th>Label</th><th>Name</th><th>What's on it</th><th>Device</th><th>RCD</th><th>Phase</th></tr>
    </thead>
    {#each table(site) as group (group.panel.id)}
      <tbody>
        {#if group.heading}<tr class="group"><th colspan="6" scope="rowgroup">{group.heading}</th></tr>{/if}
        {#each group.lines as line (line.device.id)}
          <tr>
            <td class="label" style:border-left-color={line.colour}>{line.label}</td>
            <td><b>{line.name}</b></td>
            <td class="details">{line.details}</td>
            <td class="short">{line.equipment}</td>
            <td class="short">{line.rcd}</td>
            <td class="short">{line.phase}</td>
          </tr>
        {/each}
      </tbody>
    {/each}
  </table>
  <div class="tips">
    {#each tips(site) as tip, index (index)}
      <div><b>{tip.title}</b>{tip.text}</div>
    {/each}
  </div>
</div>

<style>
  .map {
    width: 210mm;
    min-height: 297mm;
    padding: 11mm 12mm 8mm;
    background: #fff;
    color: #111;
    font: 8pt/1.25 system-ui, sans-serif;
  }

  h1 {
    margin: 0 0 1mm;
    font: 700 19pt/1.05 system-ui, sans-serif;
  }

  .sub {
    margin: 0 0 5mm;
    color: #555;
  }

  .panels {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6mm;
    margin-bottom: 3mm;
  }

  h2 {
    margin: 0 0 1.5mm;
    font: 700 9pt system-ui, sans-serif;
  }

  .rn {
    margin: 0 0 0.6mm;
    color: #666;
    font-size: 6.5pt;
  }

  .row {
    display: flex;
    height: 11mm;
    margin-bottom: 1.6mm;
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
    overflow: hidden;
    color: #fff;
    font: 700 6.2pt/1.6 system-ui, sans-serif;
    text-align: center;
    white-space: nowrap;
  }

  .n {
    overflow: hidden;
    padding: 0.6mm;
    font: 600 6pt/1.1 "Barlow Condensed", "Arial Narrow", sans-serif;
    text-align: center;
  }

  .free {
    background: repeating-linear-gradient(45deg, #ececec 0 0.8mm, #fff 0.8mm 1.6mm);
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 1.5mm 6mm;
    margin: 0 0 3mm;
    padding: 0;
    list-style: none;
  }

  .legend li {
    display: inline-flex;
    gap: 1.5mm;
    align-items: center;
  }

  .legend i {
    display: inline-block;
    width: 4mm;
    height: 3mm;
    border-radius: 0.5mm;
  }

  table {
    width: 100%;
    border-collapse: collapse;
  }

  th,
  td {
    padding: 0.3mm 1.4mm;
    border-bottom: 0.2mm solid #d2d2d2;
    text-align: left;
    vertical-align: top;
  }

  th {
    border-bottom-color: #222;
    color: #555;
    font-size: 7pt;
    font-weight: 600;
  }

  .group th {
    padding-top: 1.5mm;
    border-bottom-color: #888;
    color: #111;
    font-size: 8pt;
    font-weight: 700;
  }

  .label {
    border-left: 2.2mm solid #999;
    font-weight: 700;
    white-space: nowrap;
  }

  .details {
    color: #333;
  }

  .short {
    color: #444;
    white-space: nowrap;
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
  }
</style>
