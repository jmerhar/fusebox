<!--
  A site's panels drawn to scale: each panel a plate, each row a DIN rail with its devices and
  the label strip under it, the panels of a named cupboard together under its name. Sizes are
  millimetres, and the whole drawing is zoomed to fit its frame down to MIN_SCALE, under which
  the frame scrolls sideways. The panel and row titles, the labels and the free modules are
  buttons that select them. Above it, each cupboard with a second power source behind it, and each
  label two devices of one cupboard show, is warned of.
-->
<script lang="ts">
  import type { Device, Panel, Row } from "../lib/api";
  import { cells, labelFace, PLATE_PADDING_MM, panelWidth, scaleToFit } from "../lib/drawing";
  import type { SiteEditor } from "../lib/editor.svelte";
  import { clashes, clashText, cupboards } from "../lib/labels";
  import { placeWord, warnings } from "../lib/print/warning";
  import { deviceTitle } from "../lib/words";
  import Label from "./Label.svelte";

  let { editor }: { editor: SiteEditor } = $props();

  /** The frame's width inside its padding, in CSS pixels. */
  let frameWidth = $state(0);
  const site = $derived(editor.site!);
  const scale = $derived(scaleToFit(site.panels, frameWidth - 32));

  /** How many switch levers a device shows on its rail: one for an RCD, none for a meter. */
  function levers(device: Device): number {
    if (device.kind === "rcd") return 1;
    if (device.kind === "meter" || device.kind === "terminal") return 0;
    return device.span;
  }

  /** A lever's colour: blue on an RCD or RCBO, red on what no RCD protects. */
  function leverColour(device: Device): string {
    if (device.kind === "rcd" || device.kind === "rcbo") return "#1f6fd1";
    return device.group === null ? "#c8322d" : "#222";
  }

  /** Whether the free module `position` of `row` is selected. */
  const slotSelected = (row: Row, position: number) =>
    editor.selection?.kind === "slot" && editor.selection.rowId === row.id && editor.selection.position === position;

  /** A row's width in millimetres. */
  const rowWidth = (panel: Panel, row: Row) => row.modules * panel.module_width_mm;
</script>

{#each warnings(site) as warning (warning.cupboard.key)}
  <p class="alert warn">
    {warning.cupboard.name}: a second power source is behind this {placeWord(warning.cupboard)}, so parts of it can be
    live with its supply switched off.
  </p>
{/each}
{#each clashes(site) as clash (`${clash.cupboard.key} ${clash.label}`)}
  <p class="alert warn">{clashText(site, clash)}, so its door map cannot tell them apart: give one of them another label.</p>
{/each}
<div class="drawing" bind:clientWidth={frameWidth}>
  {#if site.panels.length === 0}
    <p class="empty">No panels yet.</p>
  {/if}
  <div class="panels" style:zoom={scale} style:--zoom={scale}>
    {#each cupboards(site) as cupboard (cupboard.key)}
      {#if cupboard.panels[0]!.cupboard}
        <div class="cupboard" role="group" aria-label="Cupboard {cupboard.name}">
          <p class="cn">{cupboard.name}</p>
          {#each cupboard.panels as panel (panel.id)}{@render plate(panel)}{/each}
        </div>
      {:else}
        {@render plate(cupboard.panels[0]!)}
      {/if}
    {/each}
  </div>
</div>

{#snippet plate(panel: Panel)}
  <section class="plate" aria-label={panel.name} style:width="{panelWidth(panel)}mm" style:padding-inline="{PLATE_PADDING_MM}mm">
    <button
      type="button"
      class="pt"
      aria-pressed={editor.isSelected("panel", panel.id)}
      aria-label="Panel {panel.name}"
      title={panel.name}
      onclick={() => editor.select({ kind: "panel", id: panel.id })}>{panel.name}</button
    >
    {#each panel.rows as row, index (row.id)}
      <div class="prow">
        <button
          type="button"
          class="rt"
          aria-pressed={editor.isSelected("row", row.id)}
          aria-label="Row {index + 1} of {panel.name}"
          onclick={() => editor.select({ kind: "row", id: row.id })}>Row {index + 1}</button
        >
        <div class="brk" style:width="{rowWidth(panel, row)}mm">
          {#each cells(row, editor.devicesOn(row.id)) as cell (cell.position)}
            {#if cell.device}
              {@const device = cell.device}
              <div
                class="dv"
                class:selected={editor.isSelected("device", device.id)}
                style:left="{cell.position * panel.module_width_mm}mm"
                style:width="{device.span * panel.module_width_mm}mm"
                aria-hidden="true"
              >
                {#each { length: levers(device) }, lever (lever)}<i style:background={leverColour(device)}></i>{/each}
              </div>
            {:else}
              <button
                type="button"
                class="dv blank"
                style:left="{cell.position * panel.module_width_mm}mm"
                style:width="{panel.module_width_mm}mm"
                aria-pressed={slotSelected(row, cell.position)}
                aria-label="Free module {cell.position + 1} on row {index + 1} of {panel.name}"
                title="Free module {cell.position + 1}: add a device here"
                onclick={() => editor.select({ kind: "slot", rowId: row.id, position: cell.position })}
              ></button>
            {/if}
          {/each}
        </div>
        <div class="strip" style:width="{rowWidth(panel, row)}mm" style:height="{row.label_height_mm}mm">
          {#each editor.devicesOn(row.id) as device (device.id)}
            <Label
              face={labelFace(device, site, panel, row)}
              left={device.position * panel.module_width_mm}
              title={deviceTitle(device)}
              selected={editor.isSelected("device", device.id)}
              onselect={() => editor.select({ kind: "device", id: device.id })}
            />
          {/each}
        </div>
      </div>
    {:else}
      <p class="none">No rows yet.</p>
    {/each}
  </section>
{/snippet}
