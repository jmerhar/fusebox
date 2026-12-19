<!--
  A cupboard's second-power-source warning sticker: a yellow sticker with the warning triangle and
  the title and text its owner wrote. The print view fits its text to it, its words no smaller than
  `WARNING_FONT_MM.least`.
-->
<script lang="ts">
  import { WARNING_FONT_MM } from "../../lib/print/sheets";
  import type { Warning } from "../../lib/print/warning";

  let { warning }: { warning: Warning } = $props();
</script>

<div class="warning" role="note" aria-label="Warning sticker for {warning.cupboard.name}: {warning.sticker.title}">
  <svg viewBox="0 0 30 26" aria-hidden="true">
    <path d="M15 1.5 29 24.5H1z" fill="#111" />
    <path d="M15 5.5 25.6 22.6H4.4z" fill="#ffd400" />
    <path d="M16.6 9 12 16.2h3l-1.6 5.3 4.8-7.4h-3.1z" fill="#111" />
  </svg>
  <div class="fit" data-base={WARNING_FONT_MM.title} data-min={(WARNING_FONT_MM.least / 0.68).toFixed(3)} data-part="warning">
    <div class="nm">{warning.sticker.title}</div>
    <div class="dt">{warning.sticker.text}</div>
  </div>
</div>

<style>
  .warning {
    position: absolute;
    inset: 0;
    display: flex;
    gap: 4mm;
    align-items: center;
    padding: 3mm 4mm;
    border: 0.8mm solid #111;
    background: #ffd400;
    color: #111;
    font-family: "Barlow Condensed", "Arial Narrow", "Roboto Condensed", sans-serif-condensed, sans-serif;
  }

  svg {
    flex: none;
    width: 18mm;
    height: 15.6mm;
  }

  .fit {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2mm;
    justify-content: center;
    height: 100%;
    overflow: hidden;
  }

  .nm {
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: 0.01em;
  }

  .dt {
    font-weight: 500;
    line-height: 1.35;
    letter-spacing: 0.01em;
    white-space: pre-line;
  }
</style>
