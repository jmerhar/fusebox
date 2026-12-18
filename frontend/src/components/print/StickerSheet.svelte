<!--
  One sheet of a sticker template, at its true size: each label used on it with its pieces, every
  piece captioned with where it goes (in smaller type where the piece is too narrow for it, down
  to `CAPTION_MIN_MM`) and outlined where to cut. Each piece names its caption in
  `data-caption`, so the print view can say which piece holds text it could not fit. The whole sheet is shifted by the site's printer nudge. As the
  plain-paper test print, it also outlines each label's edge, numbers the labels and shows a bar
  that must measure 100 mm where `calibration` puts it, which the nudge does not shift.
-->
<script lang="ts">
  import type { SiteDetail, Template } from "../../lib/api";
  import { labelFace } from "../../lib/drawing";
  import {
    CALIBRATION_MM,
    CAPTION_FONT_MM,
    CAPTION_MIN_MM,
    CAPTION_MM,
    INSET_MM,
    NUMBER_MM,
    type Page,
  } from "../../lib/print/sheets";
  import { warningFor } from "../../lib/print/warning";
  import StickerLabel from "./StickerLabel.svelte";
  import WarningSticker from "./WarningSticker.svelte";

  let {
    site,
    template,
    page,
    test = false,
    cal = null,
  }: { site: SiteDetail; template: Template; page: Page; test?: boolean; cal?: { x: number; y: number } | null } = $props();
</script>

<div
  class="page sheet"
  class:test
  style:width="{template.page_width_mm}mm"
  style:height="{template.page_height_mm}mm"
>
  {#if cal}
    <div class="cal" style:left="{cal.x}mm" style:top="{cal.y}mm" style:width="{CALIBRATION_MM.width}mm" style:height="{CALIBRATION_MM.height}mm">
      <i style:width="{CALIBRATION_MM.bar}mm"></i>should measure 100 mm
    </div>
  {/if}
  <div class="off" style:transform="translate({site.nudge_x_mm}mm, {site.nudge_y_mm}mm)">
    {#each page.stickers as sticker (sticker.number)}
      <div
        class="stk"
        style:left="{sticker.x}mm"
        style:top="{sticker.y}mm"
        style:width="{template.label_width_mm}mm"
        style:height="{template.label_height_mm}mm"
      >
        {#each sticker.items as { piece, x, y }, index (index)}
          <div
            class="pw"
            data-caption={piece.caption}
            style:left="{INSET_MM + x}mm"
            style:top="{INSET_MM + y}mm"
            style:width="{piece.width}mm"
            style:height="{piece.height + CAPTION_MM}mm"
          >
            <div
              class="cap fit-line"
              data-base={CAPTION_FONT_MM}
              data-min={CAPTION_MIN_MM}
              data-part="caption"
              style:width="{piece.width}mm"
              style:height="{CAPTION_MM}mm"
              style:line-height="{CAPTION_MM}mm"
              style:font-size="{CAPTION_FONT_MM}mm"
            >
              {piece.caption}
            </div>
            <div class="pc" style:top="{CAPTION_MM}mm" style:width="{piece.width}mm" style:height="{piece.height}mm">
              {#if piece.kind === "warning"}
                <WarningSticker warning={warningFor(site, piece.panel)} />
              {:else}
                {#each piece.devices as device (device.id)}
                  <StickerLabel
                    face={labelFace(device, site, piece.panel, piece.row)}
                    left={(device.position - piece.devices[0]!.position) * piece.panel.module_width_mm}
                  />
                {/each}
              {/if}
            </div>
          </div>
        {/each}
        {#if test}
          <div class="sn" style:max-width="{NUMBER_MM.width - 2}mm">Sticker {sticker.number}</div>
        {/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .sheet {
    position: relative;
    overflow: hidden;
    background: #fff;
  }

  .off {
    position: absolute;
    inset: 0;
  }

  .stk,
  .pw,
  .pc {
    position: absolute;
  }

  .test .stk {
    outline: 0.25mm solid #ff3d9a;
    outline-offset: -0.125mm;
  }

  .sn {
    position: absolute;
    overflow: hidden;
    white-space: nowrap;
    right: 2mm;
    bottom: 1.2mm;
    color: #ff3d9a;
    font: 2.4mm system-ui, sans-serif;
  }

  .cap {
    position: absolute;
    top: 0;
    left: 0;
    overflow: hidden;
    color: #777;
    font-family: system-ui, sans-serif;
    font-weight: 500;
    white-space: nowrap;
  }

  .pc {
    left: 0;
    outline: 0.15mm dashed #777;
  }

  .cal {
    position: absolute;
    overflow: hidden;
    color: #ff3d9a;
    font: 2.2mm/2.6mm system-ui, sans-serif;
    white-space: nowrap;
  }

  .cal i {
    display: block;
    height: 0.6mm;
    margin-bottom: 1mm;
    background: #ff3d9a;
  }
</style>
