<!--
  A cupboard's second-power-source warning sticker: a yellow sticker with the warning triangle,
  the sources behind the cupboard, what that means for it, and the site's isolation instructions when
  written. The print view fits its text to it, its words no smaller than `WARNING_FONT_MM.least`.
-->
<script lang="ts">
  import { WARNING_FONT_MM } from "../../lib/print/sheets";
  import type { Warning } from "../../lib/print/warning";

  let { warning }: { warning: Warning } = $props();
</script>

<div class="warning" role="note" aria-label="Warning sticker for {warning.cupboard.name}">
  <svg viewBox="0 0 30 26" aria-hidden="true">
    <path d="M15 1.5 29 24.5H1z" fill="#111" />
    <path d="M15 5.5 25.6 22.6H4.4z" fill="#ffd400" />
    <path d="M16.6 9 12 16.2h3l-1.6 5.3 4.8-7.4h-3.1z" fill="#111" />
  </svg>
  <div class="fit" data-base={WARNING_FONT_MM.title} data-min={(WARNING_FONT_MM.least / 0.68).toFixed(3)} data-part="warning">
    <div class="nm">{warning.title}</div>
    <div class="dt">
      {warning.body}{#if warning.instructions}<span class="how">{warning.instructions}</span>{/if}
    </div>
  </div>
</div>

<style>
  .warning {
    position: absolute;
    inset: 0;
    display: flex;
    gap: 2mm;
    align-items: center;
    padding: 1.5mm 2.5mm;
    border: 0.6mm solid #111;
    background: #ffd400;
    color: #111;
    font-family: "Barlow Condensed", "Arial Narrow", "Roboto Condensed", sans-serif-condensed, sans-serif;
  }

  svg {
    flex: none;
    width: 15mm;
    height: 13mm;
  }

  .fit {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 0.8mm;
    justify-content: center;
    height: 100%;
    overflow: hidden;
  }

  .nm {
    font-weight: 700;
    line-height: 1.05;
  }

  .dt {
    font-weight: 500;
    line-height: 1.1;
  }

  .how {
    display: block;
    margin-top: 0.6mm;
    font-weight: 600;
    white-space: pre-line;
  }
</style>
