<!--
  One device's label on a sticker, drawn in millimetres: the coloured band with its number, the
  name and details in a box the print view fits them to, and the rating and phase at the foot,
  the band's and foot's lines shrunk to their width too.
  Its parts take the label rules the panel drawing's labels take, so both look the same.
-->
<script lang="ts">
  import { LINE_MIN_MM, type LabelFace } from "../../lib/drawing";

  let { face, left }: { face: LabelFace; left: number } = $props();
</script>

<div class="lbl" class:v={face.vertical} style:left="{left}mm" style:width="{face.width}mm">
  <div
    class="bd fit-line"
    data-base={face.bandFont.toFixed(2)}
    data-min={LINE_MIN_MM}
    data-part="band"
    style:height="{face.bandHeight}mm"
    style:font-size="{face.bandFont.toFixed(2)}mm"
    style:background={face.colour}
    style:color={face.ink}
  >
    {face.band}{#if face.tag}<span>{face.tag}</span>{/if}
  </div>
  <div class="fit" data-base={face.base.toFixed(2)} data-part="name">
    <div class="nm">{face.name}</div>
    {#if face.details}<div class="dt">{face.details}</div>{/if}
  </div>
  {#if face.foot}
    <div
      class="ft fit-line"
      data-base={face.footFont.toFixed(2)}
      data-min={LINE_MIN_MM}
      data-part="foot"
      style:height="{face.footHeight}mm"
      style:font-size="{face.footFont.toFixed(2)}mm"
      style:line-height="{face.footHeight}mm"
    >
      {face.foot}
    </div>
  {/if}
</div>

<style>
  .lbl {
    position: absolute;
    top: 0;
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    background: #fff;
    box-shadow: inset -0.2mm 0 0 #b9b9b9;
    color: #111;
    font-family: "Barlow Condensed", "Arial Narrow", "Roboto Condensed", sans-serif-condensed, sans-serif;
    text-align: center;
  }
</style>
