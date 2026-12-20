import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App.svelte";
import type { SiteDetail } from "../lib/api";
import { calibration, layout } from "../lib/print/sheets";
import { L7168, LETTER, TWO_PANELS, WITH_SOURCES } from "../lib/print/testing";
import { ME, SITE, fakeApi, fakeAuthenticator, inCupboards, refuse, type Answer } from "../testing";
import Print from "./Print.svelte";

const TODAY = new Date("2026-12-18T12:00:00Z");

/** The print view of the sample site with sources, over a fake API with `answers` on top. */
async function open(answers: Record<string, Answer> = {}, site: SiteDetail = WITH_SOURCES, query = "") {
  const fake = fakeApi({ "GET /sites/3": site, "GET /templates": [L7168, LETTER], ...answers });
  const printPage = vi.fn();
  const page = render(Print, { api: fake.api, id: 3, today: TODAY, printPage, query, confirmDelete: () => true });
  await screen.findByRole("heading", { name: site.name, level: 1 });
  return { ...fake, printPage, page };
}

/** The size the printed page takes, from the @page rule the view adds. */
const pageSize = () => document.head.querySelector<HTMLStyleElement>("style[data-print]")?.textContent;
const sheets = () => document.querySelectorAll<HTMLElement>(".sheet");
const captions = () => [...document.querySelectorAll(".cap")].map((caption) => caption.textContent);

afterEach(() => {
  location.hash = "";
});

describe("Print stickers", () => {
  it("lays the printed rows and the warnings out on the site's template, at its page size", async () => {
    await open();
    expect(pageSize()).toBe("@page { size: 210mm 297mm; margin: 0; }");
    expect(sheets()).toHaveLength(1);
    expect([sheets()[0]!.style.width, sheets()[0]!.style.height]).toEqual(["210mm", "297mm"]);
    // Row 2 of the Hall is not printed; the Hall and the Shed, cupboards of their own, both need a warning.
    expect(captions()).toEqual([
      "Hall · Row 1 · modules 1–5",
      "Warning sticker · Hall, beside its main switch or on its door",
      "Warning sticker · Shed, beside its main switch or on its door",
    ]);
    const labels = [...document.querySelectorAll(".pc .lbl")].map((label) => label.textContent?.replace(/\s+/g, " ").trim());
    expect(labels).toEqual(["RCD 1 Protects 1, Hob 40 A · 3-phase", "1 Kitchen B16 · L1", "Hob Induction 3-phase"]);
    // The light orange band takes dark ink.
    expect(document.querySelector<HTMLElement>(".pc .lbl .bd")!.style.color).toBe("rgb(17, 17, 17)");
    const warning = screen.getByRole("note", { name: /^Warning sticker for Hall/ });
    expect(warning).toHaveTextContent("Second power sources: Home battery and inverter");
    expect(warning).toHaveTextContent("Switch off the backup unit first.");
    expect(screen.getByText("1 sheet of Avery L7168.")).toBeInTheDocument();
    expect(document.querySelector(".cal")).toBeNull();
  });

  it("prints each warning sticker of a cupboard of several panels, captioned with its name, unless unticked", async () => {
    const site = inCupboards(WITH_SOURCES, [["Meter cupboard", [1, 2]], ["Barn", [5]]]);
    const stickers = [
      { id: 71, cupboard_id: 1, position: 0, title: "Second power source", text: "Main switch off.", print: true },
      { id: 72, cupboard_id: 1, position: 1, title: "Tweede voedingsbron", text: "Hoofdschakelaar uit.", print: true },
    ];
    const { calls } = await open(
      { "PUT /stickers/72": { ...stickers[1], print: false } },
      { ...site, cupboards: site.cupboards.map((each) => (each.id === 1 ? { ...each, stickers } : each)) },
    );
    expect(captions().filter((caption) => caption?.startsWith("Warning"))).toEqual([
      "Warning sticker 1 · Meter cupboard, beside its main switch or on its door",
      "Warning sticker 2 · Meter cupboard, beside its main switch or on its door",
    ]);
    expect(screen.getByRole("note", { name: "Warning sticker for Meter cupboard: Tweede voedingsbron" })).toHaveTextContent("Hoofdschakelaar uit.");
    await fireEvent.click(screen.getByLabelText("Meter cupboard · Warning 2: Tweede voedingsbron"));
    await waitFor(() => expect(calls.find((call) => call.method === "PUT")!.body).toMatchObject({ title: "Tweede voedingsbron", print: false }));
  });

  it("keeps a sticker of a cupboard that needs none, and puts back a title the API refused", async () => {
    const sticker = { id: 73, cupboard_id: 2, position: 0, title: "Note", text: "Fed from the house.", print: true };
    const site = {
      ...WITH_SOURCES,
      cupboards: WITH_SOURCES.cupboards.map((each) => (each.id === 2 ? { ...each, needs_warning: false, warning_sources: [], stickers: [sticker] } : each)),
    };
    const { calls } = await open({ "PUT /stickers/73": refuse(422, "invalid") }, site);
    expect(screen.getByText("Nothing in it needs a warning; its stickers print when ticked.")).toBeInTheDocument();
    const title = screen.getByLabelText<HTMLInputElement>("Title of Shed warning 1");
    await fireEvent.change(title, { target: { value: "Remark" } });
    await waitFor(() => expect(calls.find((call) => call.method === "PUT")!.body).toMatchObject({ title: "Remark", text: "Fed from the house." }));
    await waitFor(() => expect(title.value).toBe("Note"));
  });

  it("says when a cupboard needs a warning sticker, and adds one worded for it", async () => {
    const bare = { ...WITH_SOURCES, cupboards: WITH_SOURCES.cupboards.map((each) => ({ ...each, stickers: [] })) };
    const { calls } = await open({ "POST /cupboards/1/stickers": { status: 201, body: {} } }, bare);
    expect(screen.getByText("Hall needs a warning sticker: add one below.")).toBeInTheDocument();
    expect(screen.getByText("Its second power sources: Home battery and inverter.")).toBeInTheDocument();
    expect(captions().filter((caption) => caption?.startsWith("Warning"))).toEqual([]);
    await fireEvent.click(screen.getByRole("button", { name: "Add a warning sticker to Hall" }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === "POST")!.body).toEqual({
        title: "Second power source",
        text: "Switching off the grid supply does not make this cupboard dead: the backup unit keeps it live.",
        print: true,
        position: null,
      }),
    );
  });

  it("prints labels with names only once their details are unticked, saving that on the site", async () => {
    const { calls } = await open({ "PUT /sites/3": { ...WITH_SOURCES, show_details: false, revision: 5 } });
    const shown = screen.getByRole("group", { name: "Labels show" });
    const details = within(shown).getByLabelText<HTMLInputElement>("Details");
    expect([...within(shown).getAllByRole("checkbox")].map((box) => (box as HTMLInputElement).checked)).toEqual([true, true, true]);
    await fireEvent.click(details);
    await waitFor(() => expect(calls.find((call) => call.method === "PUT")!.body).toMatchObject({ show_details: false, show_rating: true }));
    expect(details.checked).toBe(false);
  });

  it("puts a label setting back when its change is refused", async () => {
    await open({ "PUT /sites/3": refuse(422, "invalid") });
    const rating = within(screen.getByRole("group", { name: "Labels show" })).getByLabelText<HTMLInputElement>("Rating");
    await fireEvent.click(rating);
    await waitFor(() => expect(rating.checked).toBe(true));
  });

  it("shifts the sheet by the printer nudge, and saves a new one with every other setting", async () => {
    const { calls } = await open({ "PUT /sites/3": { ...WITH_SOURCES, nudge_x_mm: -2, revision: 5 } });
    const off = () => document.querySelector<HTMLElement>(".off")!.style.transform;
    expect(off()).toBe("translate(1.5mm, -0.5mm)");

    await fireEvent.change(screen.getByLabelText("Printer nudge right (mm)"), { target: { value: "-2" } });
    await waitFor(() => expect(off()).toBe("translate(-2mm, -0.5mm)"));
    expect(calls.find((call) => call.method === "PUT")!.body).toMatchObject({
      name: "Farmhouse",
      nudge_x_mm: -2,
      nudge_y_mm: -0.5,
      revision: 4,
    });
    await fireEvent.change(screen.getByLabelText("Printer nudge down (mm)"), { target: { value: "0.5" } });
    await waitFor(() => expect(calls.filter((call) => call.method === "PUT")).toHaveLength(2));
    expect(calls.at(-1)!.body).toMatchObject({ nudge_y_mm: 0.5, revision: 5 });
  });

  it("refuses a nudge that is blank, not a number or past 20 mm with a sentence, saving nothing", async () => {
    const { calls } = await open();
    const down = screen.getByLabelText<HTMLInputElement>("Printer nudge down (mm)");
    for (const value of ["", "25", "-20.5"]) {
      await fireEvent.change(down, { target: { value } });
      expect(screen.getByRole("alert")).toHaveTextContent("The printer nudge takes a number of millimetres from −20 to 20.");
      expect(down.value).toBe("-0.5");
      // The control keeps the focus it had.
      down.focus();
      expect(document.activeElement).toBe(down);
    }
    expect(calls.filter((call) => call.method === "PUT")).toHaveLength(0);
    await fireEvent.change(down, { target: { value: "-20" } });
    await waitFor(() => expect(calls.filter((call) => call.method === "PUT")).toHaveLength(1));
    expect(screen.queryByText(/The printer nudge takes/)).toBeNull();
  });

  it("changes the site's template, and the page size with it", async () => {
    const { calls } = await open({ "PUT /sites/3": { ...WITH_SOURCES, default_template_id: 2, revision: 5 } });
    await fireEvent.change(screen.getByLabelText("Sticker template"), { target: { value: "2" } });
    await waitFor(() => expect(pageSize()).toBe("@page { size: 215.9mm 279.4mm; margin: 0; }"));
    expect(calls.find((call) => call.method === "PUT")!.body).toMatchObject({ default_template_id: 2 });
    expect(screen.getByText(/sheets? of Letter 3 × 4\.$/)).toBeInTheDocument();
  });

  it("takes the template a new site would when the site has none, not the first by name", async () => {
    const first = { ...LETTER, id: 5, name: "A sheet" };
    await open({ "GET /templates": [first, L7168, LETTER] }, { ...WITH_SOURCES, default_template_id: null });
    expect(screen.getByLabelText<HTMLSelectElement>("Sticker template").value).toBe("1");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sheets()).toHaveLength(1);
  });

  it("prints a row or leaves it out, saving it on the row and reloading the site", async () => {
    let reloaded = false;
    const printed = {
      ...WITH_SOURCES,
      revision: 5,
      panels: WITH_SOURCES.panels.map((panel) => ({ ...panel, rows: panel.rows.map((row) => ({ ...row, print: true })) })),
    };
    const { calls, urls } = await open({
      "GET /sites/3": () => (reloaded ? printed : WITH_SOURCES),
      "PUT /rows/11": () => {
        reloaded = true;
        return { ...WITH_SOURCES.panels[0]!.rows[1]!, print: true };
      },
    });
    const rows = screen.getByRole("group", { name: "What to print" });
    expect(within(rows).getAllByRole("checkbox", { name: /· Row/ }).map((box) => (box as HTMLInputElement).checked)).toEqual([true, false]);

    await fireEvent.click(within(rows).getByLabelText("Hall · Row 2"));
    await waitFor(() => expect(captions()).toContain("Hall · Row 2 · module 1"));
    // Each label sits where its device is along its own piece.
    const piece = [...document.querySelectorAll(".pw")].find((each) => each.textContent?.startsWith("Hall · Row 2 · modules 3–4"))!;
    expect(piece.querySelector<HTMLElement>(".lbl")!.style.left).toBe("0mm");
    expect(calls.find((call) => call.method === "PUT")).toEqual({
      method: "PUT",
      path: "/rows/11",
      body: { position: null, modules: 8, label_height_mm: 40, print: true },
    });
    // From the revision the site was fetched at, as every write to a site's records is.
    expect(urls.filter((url) => url.includes("/rows/"))).toEqual(["/api/rows/11?revision=4"]);
  });

  it("lists what is too large for the template's labels, and says when nothing is left to print", async () => {
    const tall = {
      ...WITH_SOURCES,
      panels: WITH_SOURCES.panels.map((panel) => ({ ...panel, rows: panel.rows.map((row) => ({ ...row, label_height_mm: 150 })) })),
      cupboards: WITH_SOURCES.cupboards.map((cupboard) => ({ ...cupboard, needs_warning: false, stickers: [] })),
    };
    await open({}, tall);
    expect(screen.getByRole("alert")).toHaveTextContent("Too large for a label of Avery L7168, so left out: Hall · Row 1 · modules 1–5");
    expect(screen.getByText("Nothing to print: choose a row with devices on it.")).toBeInTheDocument();
    expect(screen.getByText("0 sheets of Avery L7168.")).toBeInTheDocument();
  });

  it("says when the site has no panels to print", async () => {
    await open({}, { ...WITH_SOURCES, panels: [], cupboards: [], devices: [] });
    expect(within(screen.getByRole("group", { name: "What to print" })).getByText("No panels yet.")).toBeInTheDocument();
    expect(screen.getByText("Nothing to print: choose a row with devices on it.")).toBeInTheDocument();
  });

  it("sizes the printed page only while the view is open", async () => {
    const { unmount } = render(Print, { api: fakeApi({ "GET /sites/3": WITH_SOURCES, "GET /templates": [L7168] }).api, id: 3 });
    await screen.findByRole("heading", { name: "Farmhouse", level: 1 });
    expect(document.head.querySelectorAll("style[data-print]")).toHaveLength(1);
    unmount();
    expect(document.head.querySelector("style[data-print]")).toBeNull();
  });

  it("says when there is no template to print on, and adds one as the site's own", async () => {
    const made = { ...LETTER, id: 9, name: "Shelf labels" };
    const { calls } = await open({
      "GET /templates": [],
      "POST /templates": made,
      "PUT /sites/3": { ...WITH_SOURCES, default_template_id: 9, revision: 5 },
    });
    expect(screen.getByRole("alert")).toHaveTextContent("There is no sticker template yet: add one above.");
    expect(sheets()).toHaveLength(0);
    const form = screen.getByRole("form", { name: "New sticker template" });
    expect(form.closest("details")).toHaveAttribute("open");
    await fireEvent.input(within(form).getByLabelText("Name"), { target: { value: "Shelf labels" } });
    for (const [label, value] of [
      ["Page width (mm)", "215.9"],
      ["Page height (mm)", "279.4"],
      ["Label width (mm)", "66"],
      ["Label height (mm)", "66"],
      ["Columns", "3"],
      ["Rows", "4"],
      ["Left margin (mm)", "5"],
      ["Top margin (mm)", "4"],
      ["Gap across (mm)", "3"],
      ["Gap down (mm)", "2.5"],
    ]) {
      await fireEvent.input(within(form).getByLabelText(label!), { target: { value: value } });
    }
    await fireEvent.submit(form);
    await waitFor(() => expect(sheets()).toHaveLength(1));
    expect(calls.find((call) => call.method === "POST")!.body).toEqual({ ...made, id: undefined });
    expect(calls.find((call) => call.method === "PUT")!.body).toMatchObject({ default_template_id: 9 });
    expect(screen.getByLabelText<HTMLSelectElement>("Sticker template").value).toBe("9");
    expect(within(form).getByLabelText<HTMLInputElement>("Name").value).toBe("");
  });

  it("says why a new template is refused, and lists one made by name", async () => {
    let refused = false;
    await open({
      "POST /templates": () => {
        if (refused) return { ...LETTER, id: 9, name: "Bin labels" };
        refused = true;
        return refuse(422, "template_does_not_fit");
      },
      "PUT /sites/3": { ...WITH_SOURCES, default_template_id: 9, revision: 5 },
    });
    const form = screen.getByRole("form", { name: "New sticker template" });
    expect(form.closest("details")).not.toHaveAttribute("open");
    await fireEvent.input(within(form).getByLabelText("Name"), { target: { value: "Bin labels" } });
    await fireEvent.submit(form);
    expect(await within(form).findByRole("alert")).toHaveTextContent("Those labels, with their margins and gaps, do not fit on the page.");
    await fireEvent.submit(form);
    await waitFor(() => expect(within(form).queryByRole("alert")).toBeNull());
    const select = screen.getByLabelText<HTMLSelectElement>("Sticker template");
    await waitFor(() => expect(select.value).toBe("9"));
    expect([...select.options].map((option) => option.text)).toEqual(["Avery L7168", "Bin labels", "Letter 3 × 4"]);
  });

  it("lists a piece whose caption or band cannot be fitted legibly, and nothing when all fit", async () => {
    // jsdom lays nothing out: a caption or band is as wide as 100 pixels a millimetre of its font.
    const room = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
    let wide = (element: HTMLElement) => element.dataset.part === "caption" && (element.textContent ?? "").includes("Row 1");
    const width = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return wide(this) ? parseFloat(this.style.fontSize) * 100 : 0;
    });
    try {
      await open();
      const alert = await screen.findByText(/^Too much text to print legibly/);
      expect([...alert.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["Hall · Row 1 · modules 1–5: its caption"]);
      // Shrunk no further than the least a caption takes.
      const caption = document.querySelector<HTMLElement>(".cap")!;
      expect(parseFloat(caption.style.fontSize)).toBeGreaterThanOrEqual(1.2);
      expect(parseFloat(caption.style.fontSize) * 0.94).toBeLessThan(1.2);

      wide = (element) => element.dataset.part === "band" && element.textContent === "1";
      await fireEvent.click(screen.getByLabelText("Test print on plain paper"));
      await waitFor(() =>
        expect([...screen.getByText(/^Too much text/).querySelectorAll("li")].map((item) => item.textContent)).toEqual([
          "Hall · Row 1 · modules 1–5: a label's number",
        ]),
      );
      wide = () => false;
      await fireEvent.click(screen.getByLabelText("Test print on plain paper"));
      await waitFor(() => expect(screen.queryByText(/^Too much text/)).toBeNull());
    } finally {
      room.mockRestore();
      width.mockRestore();
    }
  });

  it("lists the pieces the printer nudge takes into the paper's edge", async () => {
    await open({}, { ...WITH_SOURCES, nudge_x_mm: -4 });
    const alert = screen.getByText(/^Off the paper, or within 4 mm of its edge/);
    expect([...alert.querySelectorAll("li")].map((item) => item.textContent)).toEqual(captions());
    cleanup();
    await open();
    expect(screen.queryByText(/^Off the paper/)).toBeNull();
  });

  it("starts at a later label of a partly used sheet, without saving it, and refuses one not on the sheet", async () => {
    const { calls } = await open({}, { ...WITH_SOURCES, default_template_id: 2 });
    const first = () => document.querySelector<HTMLElement>(".stk")!;
    expect([first().style.left, first().style.top]).toEqual(["5mm", "4mm"]);
    const start = screen.getByLabelText<HTMLInputElement>("Start at label");
    expect(start.max).toBe("12");
    await fireEvent.change(start, { target: { value: "5" } });
    // Label 5 of three columns is the middle one of the second row.
    await waitFor(() => expect([first().style.left, first().style.top]).toEqual(["74mm", "72.5mm"]));
    for (const value of ["0", "13", "2.5", ""]) {
      await fireEvent.change(start, { target: { value } });
      expect(screen.getByRole("alert")).toHaveTextContent("Start at a label from 1 to 12, the labels of one sheet.");
      expect(start.value).toBe("5");
    }
    expect([first().style.left, first().style.top]).toEqual(["74mm", "72.5mm"]);
    expect(calls.filter((call) => call.method !== "GET")).toHaveLength(0);
  });

  it("keeps the templates open after adding one, says so, and keeps the focus while it saves", async () => {
    let answer: (value: unknown) => void = () => {};
    const made = { ...LETTER, id: 9, name: "Bin labels" };
    const { calls } = await open({
      "POST /templates": () => new Promise((resolve) => (answer = resolve)),
      "PUT /sites/3": { ...WITH_SOURCES, default_template_id: 9, revision: 5 },
    });
    const details = screen.getByRole("form", { name: "New sticker template" }).closest("details")!;
    details.open = true;
    const form = screen.getByRole("form", { name: "New sticker template" });
    await fireEvent.input(within(form).getByLabelText("Name"), { target: { value: "Bin labels" } });
    const button = within(form).getByRole("button", { name: "Add the template" });
    button.focus();
    await fireEvent.submit(form);
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    expect(document.activeElement).toBe(button);
    // A second press while it saves sends nothing more.
    await fireEvent.submit(form);
    answer(made);
    await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>("Sticker template").value).toBe("9"));
    expect(within(form).getByRole("status")).toHaveTextContent("Added “Bin labels”.");
    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "false"));
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
    expect(details.open).toBe(true);
  });

  it("changes a template every site shares, handing the focus to its form and back", async () => {
    const changed = { ...LETTER, name: "Letter 3 × 4", label_height_mm: 60 };
    const { calls } = await open({ "PUT /templates/2": changed }, { ...WITH_SOURCES, default_template_id: 2 });
    await fireEvent.click(screen.getByRole("button", { name: "Change Letter 3 × 4" }));
    const form = screen.getByRole("form", { name: "Change sticker template Letter 3 × 4" });
    expect(document.activeElement).toBe(within(form).getByLabelText("Name"));
    expect(within(form).getByLabelText<HTMLInputElement>("Label height (mm)").value).toBe("66");
    await fireEvent.input(within(form).getByLabelText("Label height (mm)"), { target: { value: "60" } });
    await fireEvent.submit(form);
    await waitFor(() => expect(screen.queryByRole("form", { name: /^Change sticker template/ })).toBeNull());
    const put = calls.find((call) => call.method === "PUT")!;
    expect(put.path).toBe("/templates/2");
    expect(put.body).toEqual({ ...LETTER, id: undefined, label_height_mm: 60 });
    expect(screen.getByText("Saved “Letter 3 × 4”.")).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change Letter 3 × 4" }));
    expect(document.querySelector<HTMLElement>(".stk")!.style.height).toBe("60mm");

    await fireEvent.click(screen.getByRole("button", { name: "Change Avery L7168" }));
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change Avery L7168" }));
    expect(calls.filter((call) => call.method === "PUT")).toHaveLength(1);
  });

  it("deletes a template once asked, and says why when a site still uses it", async () => {
    const asked: string[] = [];
    let answer = true;
    const fake = fakeApi({ "GET /sites/3": WITH_SOURCES, "GET /templates": [L7168, LETTER], "DELETE /templates/1": refuse(409, "template_in_use") });
    render(Print, { api: fake.api, id: 3, today: TODAY, printPage: vi.fn(), confirmDelete: (question: string) => (asked.push(question), answer) });
    await screen.findByRole("heading", { name: "Farmhouse", level: 1 });
    answer = false;
    await fireEvent.click(screen.getByRole("button", { name: "Delete Letter 3 × 4" }));
    expect(asked).toEqual(["Delete the sticker template “Letter 3 × 4”? Every site shares the templates."]);
    expect(fake.calls.filter((call) => call.method === "DELETE")).toHaveLength(0);

    answer = true;
    await fireEvent.click(screen.getByRole("button", { name: "Delete Avery L7168" }));
    expect(await screen.findByText("A site uses this sticker template; give it another one first.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change Avery L7168" })).toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "Delete Letter 3 × 4" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Change Letter 3 × 4" })).toBeNull());
    expect(fake.calls.filter((call) => call.method === "DELETE").map((call) => call.path)).toEqual(["/templates/1", "/templates/2"]);
    expect(screen.getByText("Deleted “Letter 3 × 4”.")).toBeInTheDocument();
    expect(screen.queryByText(/A site uses this sticker template/)).toBeNull();
    expect(document.activeElement).toBe(screen.getByText("Sticker templates: add, change or delete"));
    expect([...screen.getByLabelText<HTMLSelectElement>("Sticker template").options].map((option) => option.text)).toEqual(["Avery L7168"]);
  });

  it("fetches the templates again when one being changed or deleted is gone, and takes its turn after the site's changes", async () => {
    let gone = false;
    let answer: (value: unknown) => void = () => {};
    const fake = fakeApi({
      "GET /sites/3": WITH_SOURCES,
      "GET /templates": () => (gone ? [L7168] : [L7168, LETTER]),
      "PUT /sites/3": () => new Promise((resolve) => (answer = resolve)),
      "DELETE /templates/2": () => ((gone = true), refuse(404, "not_found")),
      "PUT /templates/1": refuse(404, "not_found"),
    });
    render(Print, { api: fake.api, id: 3, today: TODAY, printPage: vi.fn(), confirmDelete: () => true });
    await screen.findByRole("heading", { name: "Farmhouse", level: 1 });
    await fireEvent.change(screen.getByLabelText("Printer nudge right (mm)"), { target: { value: "2" } });
    const remove = screen.getByRole("button", { name: "Delete Letter 3 × 4" });
    expect(remove).toHaveAttribute("aria-disabled", "true");
    await fireEvent.click(remove);
    expect(fake.calls.some((call) => call.method === "DELETE")).toBe(false);
    answer({ ...WITH_SOURCES, nudge_x_mm: 2, revision: 5 });
    await waitFor(() => expect(remove).toHaveAttribute("aria-disabled", "false"));

    await fireEvent.click(remove);
    expect(await screen.findByText("That is no longer here.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Change Letter 3 × 4" })).toBeNull());

    await fireEvent.click(screen.getByRole("button", { name: "Change Avery L7168" }));
    const form = screen.getByRole("form", { name: "Change sticker template Avery L7168" });
    await fireEvent.submit(form);
    expect(await within(form).findByRole("alert")).toHaveTextContent("That is no longer here.");
    expect(fake.calls.filter((call) => call.path === "/templates" && call.method === "GET")).toHaveLength(3);
  });

  it("fits every label's text to its label once drawn", async () => {
    // jsdom lays nothing out: a box's content is as tall as ten times its name's size in mm.
    const box = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(30);
    const content = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
      const name = this.querySelector<HTMLElement>(".nm");
      return name ? parseFloat(name.style.fontSize || "100") * 10 : 0;
    });
    try {
      await open();
      const boxes = [...document.querySelectorAll<HTMLElement>(".pages .fit")];
      // Three labels and two warning stickers.
      expect(boxes).toHaveLength(5);
      await waitFor(() => {
        for (const each of boxes) expect(each.scrollHeight).toBeLessThanOrEqual(each.clientHeight + 1);
      });
    } finally {
      box.mockRestore();
      content.mockRestore();
    }
  });
});

describe("Print test page, door map and instructions", () => {
  it("adds the calibration bar, the labels' outlines and their numbers to the test print", async () => {
    await open();
    await fireEvent.click(screen.getByLabelText("Test print on plain paper"));
    const bar = document.querySelector<HTMLElement>(".cal")!;
    expect(bar).toHaveTextContent("should measure 100 mm");
    expect(bar.querySelector<HTMLElement>("i")!.style.width).toBe("100mm");
    // Where calibration puts it, well inside the paper, and not moved by the printer nudge.
    const spot = calibration(L7168, layout(WITH_SOURCES, L7168).pages, { x: 1.5, y: -0.5 }).spots[0]!;
    expect(spot.x).toBeGreaterThanOrEqual(10);
    expect(spot.y).toBeGreaterThanOrEqual(10);
    expect([bar.style.left, bar.style.top]).toEqual([`${spot.x}mm`, `${spot.y}mm`]);
    expect(bar.closest(".off")).toBeNull();
    expect(sheets()[0]).toHaveClass("test");
    expect(document.querySelector(".sn")).toHaveTextContent("Sticker 1");
    expect(screen.getByText(/The pink bar must measure 100 mm/)).toBeInTheDocument();
  });

  it("prints the calibration bar on a sheet of its own when no sheet has room for it", async () => {
    const narrow = { ...LETTER, id: 7, name: "Narrow", page_width_mm: 110, label_width_mm: 30 };
    await open({ "GET /templates": [L7168, narrow] }, { ...WITH_SOURCES, default_template_id: 7 });
    await fireEvent.click(screen.getByLabelText("Test print on plain paper"));
    const all = [...sheets()];
    expect(all.length).toBeGreaterThan(1);
    expect(all.slice(0, -1).some((sheet) => sheet.querySelector(".cal"))).toBe(false);
    expect(all.at(-1)!.querySelectorAll(".stk")).toHaveLength(0);
    expect(all.at(-1)!.querySelector<HTMLElement>(".cal")!.style.left).toBe("5mm");
    await fireEvent.click(screen.getByLabelText("Test print on plain paper"));
    expect(document.querySelector(".cal")).toBeNull();
  });

  it("shows the door map on the paper of the sticker sheets, or the other, with the panels, legend, table and tips", async () => {
    const { page } = await open({}, { ...WITH_SOURCES, default_template_id: 2 });
    expect(pageSize()).toContain("215.9mm");
    await page.rerender({ query: "view=map" });
    // The sticker sheets are Letter, so the door map takes Letter until A4 is chosen.
    expect(pageSize()).toBe("@page { size: 215.9mm 279.4mm; margin: 10mm; }");
    expect(document.querySelector<HTMLElement>(".map")!.style.width).toBe("215.9mm");
    await fireEvent.change(screen.getByRole("combobox", { name: "Paper" }), { target: { value: "A4" } });
    expect(pageSize()).toBe("@page { size: 210mm 297mm; margin: 10mm; }");
    expect(document.querySelector<HTMLElement>(".map")!.style.width).toBe("210mm");
    // The first cupboard's: the Hall, a panel that is a cupboard of its own.
    expect(screen.getByRole("combobox", { name: "Cupboard" })).toHaveDisplayValue("Hall");
    expect(screen.getByRole("heading", { name: "Hall: circuit map" })).toBeInTheDocument();
    expect(screen.getByText("Farmhouse · updated 18 December 2026 · the colour shows which RCD protects a circuit")).toBeInTheDocument();
    const hall = screen.getByRole("region", { name: "Panel Hall" });
    // The panels lie in the door map's own two columns, not the editor's row of plates.
    expect(hall.parentElement).toHaveClass("boards");
    expect(document.querySelector(".map .panels")).toBeNull();
    // The 8-module row draws two thirds as long as the 12-module one; light bands take dark ink.
    expect([...hall.querySelectorAll<HTMLElement>(".row")].map((row) => row.style.width)).toEqual(["100%", `${(8 / 12) * 100}%`]);
    expect(hall.querySelector<HTMLElement>(".b")!.style.color).toBe("rgb(17, 17, 17)");
    // Seven free modules on the top row and five on the bottom, hatched; every device's name
    // under its label, where it says more than the label.
    expect(hall.querySelectorAll(".cell.free")).toHaveLength(12);
    expect([...hall.querySelectorAll<HTMLElement>(".cell:not(.free) .n")].map((name) => name.textContent)).toEqual([
      "1, Hob",
      "Kitchen",
      "",
      "Garden",
      "",
    ]);
    expect([...hall.querySelectorAll<HTMLElement>(".cell:not(.free) .b")].map((band) => band.textContent)).toEqual([
      "RCD 1",
      "1",
      "Hob",
      "3",
      "Main switch",
    ]);
    expect(screen.getByText("RCD 1: protects 1, Hob")).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(1 + WITH_SOURCES.devices.length);
    expect(screen.queryByText("Isolation")).toBeNull();
    expect(screen.queryByLabelText("Sticker template")).toBeNull();
    expect(sheets()).toHaveLength(0);
  });

  it("prints one cupboard's door map, the one chosen, or each cupboard's on a page of its own", async () => {
    const { page } = await open({}, { ...TWO_PANELS, name: "Farmhouse" });
    await page.rerender({ query: "view=map" });
    // On the A4 of its sticker sheets.
    expect(pageSize()).toBe("@page { size: 210mm 297mm; margin: 10mm; }");
    const choice = screen.getByRole("combobox", { name: "Cupboard" });
    expect([...choice.querySelectorAll("option")].map((option) => option.textContent)).toEqual(["Hall", "Shed", "All cupboards, each on its own page"]);
    const maps = () => screen.queryAllByRole("region", { name: /^Door map of/ }).map((map) => map.getAttribute("aria-label"));
    expect(maps()).toEqual(["Door map of Hall"]);
    expect(location.hash).toBe("#/sites/3/map?cupboard=Hall");
    // The Hall's RCD 1 also protects the Shed's 2, which its map names with its cupboard.
    expect(screen.getByText("RCD 1: protects 1, Hob; Shed · 2")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Panel Shed" })).toBeNull();

    await fireEvent.change(choice, { target: { value: "cupboard:2" } });
    expect(maps()).toEqual(["Door map of Shed"]);
    expect(location.hash).toBe("#/sites/3/map?cupboard=Shed");
    expect(screen.getByText("Hall · RCD 1: protects 2")).toBeInTheDocument();
    expect(screen.getAllByRole("row").map((row) => row.querySelector("td:nth-child(5)")?.textContent ?? "")).toContain("Hall · RCD 1");

    await fireEvent.change(choice, { target: { value: "all" } });
    expect(maps()).toEqual(["Door map of Hall", "Door map of Shed"]);
    expect(location.hash).toBe("#/sites/3/map?maps=all");
    expect(document.querySelectorAll(".pages > .page")).toHaveLength(2);
  });

  it("shrinks a door map name to fit its cell, and lists one cut short even at its smallest", async () => {
    // jsdom lays nothing out: the Kitchen's name overflows its cell at any size, the rest fit.
    const room = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
    const tall = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.dataset.mapName === "Kitchen" ? 1000 : 0;
    });
    try {
      await open({}, WITH_SOURCES, "view=map");
      const alert = await screen.findByText(/^Names too long for their cell on the door map/);
      expect([...alert.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["Kitchen"]);
      // Shrunk no further than the least a name takes.
      const kitchen = document.querySelector<HTMLElement>('[data-map-name="Kitchen"] .nm')!;
      expect(parseFloat(kitchen.style.fontSize)).toBeGreaterThanOrEqual(1.4);
      expect(parseFloat(kitchen.style.fontSize) * 0.94).toBeLessThan(1.4);
      expect(document.querySelector<HTMLElement>('[data-map-name="Garden"] .nm')!.style.fontSize).toBe("2.1mm");
      // Only the name cut short may break inside a word.
      expect(document.querySelector<HTMLElement>('[data-map-name="Kitchen"]')!.style.overflowWrap).toBe("anywhere");
      expect(document.querySelector<HTMLElement>('[data-map-name="Garden"]')!.style.overflowWrap).toBe("");
    } finally {
      room.mockRestore();
      tall.mockRestore();
    }
  });

  it("prints the door map's panels and legend unless unticked", async () => {
    await open({}, { ...TWO_PANELS, name: "Farmhouse" }, "view=map");
    expect(document.querySelector(".legend")).not.toBeNull();
    await fireEvent.click(screen.getByLabelText("Legend"));
    expect(document.querySelector(".legend")).toBeNull();
    expect(screen.getByRole("region", { name: "Panel Hall" })).toBeInTheDocument();
    await fireEvent.click(screen.getByLabelText("Panels"));
    expect(screen.queryByRole("region", { name: "Panel Hall" })).toBeNull();
    // The table of devices stays.
    expect(screen.getAllByRole("row").length).toBeGreaterThan(1);
  });

  it("makes one door map of a cupboard's panels, heading each panel's lines of its table", async () => {
    const together = { ...inCupboards(TWO_PANELS, [["Meter cupboard", [1, 2]]]), name: "Farmhouse" };
    await open({}, together, "view=map");
    expect(screen.getByRole("heading", { name: "Meter cupboard: circuit map" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Panel Hall" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Panel Shed" })).toBeInTheDocument();
    expect(screen.getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual(["Hall", "Shed"]);
    // One cupboard: no "All cupboards" to choose.
    expect(screen.getByRole("combobox", { name: "Cupboard" }).querySelectorAll("option")).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lists the labels two devices of a cupboard show, which its door map cannot tell apart", async () => {
    const together = { ...inCupboards(TWO_PANELS, [["Meter cupboard", [1, 2]]]), name: "Farmhouse" };
    const typed = { ...together, devices: together.devices.map((d) => (d.id === 52 ? { ...d, label: "1", display_label: "1" } : d)) };
    await open({}, typed, "view=map");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("which its door map cannot tell apart");
    expect(within(alert).getByRole("listitem")).toHaveTextContent("Meter cupboard: 2 devices show the label “1” (in Hall and Shed)");
  });

  it("opens on what its address names, and follows the address", async () => {
    const { page } = await open({}, { ...TWO_PANELS, name: "Farmhouse" }, "view=map&cupboard=Shed");
    expect(screen.getByRole("region", { name: "Door map of Shed" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Shed: circuit map" })).toBeInTheDocument();
    expect(location.hash).toBe("#/sites/3/map?cupboard=Shed");
    await page.rerender({ query: "" });
    expect(screen.getByLabelText<HTMLInputElement>("Test print on plain paper").checked).toBe(false);
    expect(location.hash).toBe("#/sites/3/stickers");
    await fireEvent.click(screen.getByLabelText("Test print on plain paper"));
    expect(location.hash).toBe("#/sites/3/stickers?test");
    await fireEvent.click(screen.getByLabelText("Test print on plain paper"));
    expect(location.hash).toBe("#/sites/3/stickers");
    cleanup();
    await open({}, { ...TWO_PANELS, name: "Farmhouse" }, "view=map&maps=all");
    expect(screen.getAllByRole("region", { name: /^Door map of/ })).toHaveLength(2);
    cleanup();
    // An address naming no cupboard of the site, or nothing to show, opens on the first or the stickers.
    await open({}, { ...TWO_PANELS, name: "Farmhouse" }, "view=map&cupboard=Attic");
    expect(screen.getByRole("heading", { name: "Hall: circuit map" })).toBeInTheDocument();
    cleanup();
    await open({}, { ...TWO_PANELS, name: "Farmhouse" }, "view=nonsense");
    expect(screen.getByLabelText<HTMLInputElement>("Test print on plain paper").checked).toBe(false);
    cleanup();
    await open({}, { ...TWO_PANELS, name: "Farmhouse", panels: [], devices: [] }, "view=map");
    expect(screen.getByText("Nothing to print: add a panel first.")).toBeInTheDocument();
  });

  it("offers each sticker's title and text at the API's limits", async () => {
    await open();
    expect(screen.getByLabelText<HTMLInputElement>(/^Title of Hall warning 1/).maxLength).toBe(100);
    expect(screen.getByLabelText<HTMLTextAreaElement>(/^Text of Hall warning 1/).maxLength).toBe(1000);
  });

  it("saves a sticker's text, deletes a sticker once confirmed, and prints from the browser", async () => {
    const { calls, printPage } = await open({
      "PUT /stickers/61": { id: 61, cupboard_id: 1, position: 0, title: "T", text: "Main switch off.", print: true },
      "DELETE /stickers/62": { status: 204, body: null },
    });
    await fireEvent.change(screen.getByLabelText(/^Text of Hall warning 1/), { target: { value: "Main switch off." } });
    await waitFor(() => expect(calls.find((call) => call.method === "PUT")).toBeDefined());
    expect(calls.find((call) => call.method === "PUT")!.body).toMatchObject({ text: "Main switch off.", title: "Second power sources: Home battery and inverter" });
    const remove = screen.getByRole("button", { name: "Delete warning 1 of Shed" });
    // Marked unavailable while the text's change is saved and the site fetched again.
    await waitFor(() => expect(remove).toHaveAttribute("aria-disabled", "false"));
    await fireEvent.click(remove);
    await waitFor(() => expect(calls.find((call) => call.method === "DELETE")!.path).toContain("/stickers/62"));
    await fireEvent.click(screen.getByRole("button", { name: "Print" }));
    await waitFor(() => expect(printPage).toHaveBeenCalledOnce());
  });
});

describe("Print while a change is saved", () => {
  /** A promise and the function that settles it. */
  function deferred<T>() {
    let settle!: (value: T) => void;
    const promise = new Promise<T>((resolve) => (settle = resolve));
    return { promise, settle };
  }

  it("waits for a sticker's text typed before Print to be saved, then prints", async () => {
    const answer = deferred<unknown>();
    const { printPage } = await open({ "PUT /stickers/61": () => answer.promise });
    const typed = "Main switch off, then the Normal breaker on the backup box.";
    await fireEvent.change(screen.getByLabelText(/^Text of Hall warning 1/), { target: { value: typed } });
    await fireEvent.click(screen.getByRole("button", { name: "Print" }));
    const button = screen.getByRole("button", { name: "Saving, then printing…" });
    // Marked unavailable, not disabled, so it keeps the focus; a second press is ignored.
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toBeEnabled();
    await fireEvent.click(button);
    expect(printPage).not.toHaveBeenCalled();
    answer.settle({ id: 61, cupboard_id: 1, position: 0, title: "T", text: typed, print: true });
    await waitFor(() => expect(printPage).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "Print" })).toHaveAttribute("aria-disabled", "false");
  });

  it("keeps each control usable and focused while its change is saved, and saves the next after it", async () => {
    const answer = deferred<unknown>();
    let puts = 0;
    const { calls } = await open({
      "PUT /sites/3": () => (++puts === 1 ? answer.promise : { ...WITH_SOURCES, nudge_x_mm: 3, nudge_y_mm: 2, revision: 6 }),
      "PUT /rows/11": () => new Promise(() => {}),
    });
    const right = screen.getByLabelText<HTMLInputElement>("Printer nudge right (mm)");
    right.focus();
    await fireEvent.change(right, { target: { value: "3" } });
    expect(right).toBeEnabled();
    expect(document.activeElement).toBe(right);

    // A second change waits its turn, then goes from what the first left.
    const down = screen.getByLabelText<HTMLInputElement>("Printer nudge down (mm)");
    down.focus();
    await fireEvent.change(down, { target: { value: "2" } });
    expect(document.activeElement).toBe(down);
    expect(calls.filter((call) => call.method === "PUT")).toHaveLength(1);
    for (const label of ["Sticker template", /^Text of Hall warning 1/, "Hall · Row 2"]) {
      expect(screen.getByLabelText(label)).toBeEnabled();
    }
    answer.settle({ ...WITH_SOURCES, nudge_x_mm: 3, revision: 5 });
    await waitFor(() => expect(calls.filter((call) => call.method === "PUT")).toHaveLength(2));
    expect(calls.at(-1)!.body).toMatchObject({ nudge_x_mm: 3, nudge_y_mm: 2, revision: 5 });

    const box = screen.getByLabelText<HTMLInputElement>("Hall · Row 2");
    box.focus();
    await fireEvent.click(box);
    expect(box).toBeEnabled();
    expect(document.activeElement).toBe(box);
  });

  it("prints nothing when the change is refused, and prints at once with nothing to save", async () => {
    const answer = deferred<unknown>();
    const { printPage } = await open({ "PUT /stickers/61": () => answer.promise });
    await fireEvent.change(screen.getByLabelText(/^Text of Hall warning 1/), { target: { value: "x".repeat(10) } });
    await fireEvent.click(screen.getByRole("button", { name: "Print" }));
    answer.settle(refuse(422, "invalid"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Print" })).toHaveAttribute("aria-disabled", "false"));
    expect(printPage).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("button", { name: "Print" }));
    await waitFor(() => expect(printPage).toHaveBeenCalledOnce());
  });
});

describe("Print failures", () => {
  it("says why the site could not be loaded, and when it is not there", async () => {
    render(Print, { api: fakeApi({ "GET /sites/3": refuse(500, "boom"), "GET /templates": [] }).api, id: 3 });
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong (boom).");
    cleanup();
    render(Print, { api: fakeApi({ "GET /sites/3": refuse(404, "not_found"), "GET /templates": [] }).api, id: 3 });
    expect(await screen.findByRole("heading", { level: 1, name: "Not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All sites" })).toHaveAttribute("href", "#/");
  });

  it("names itself in the browser's title", async () => {
    await open();
    expect(document.title).toBe("Print Farmhouse · Fusebox");
  });

  it("reloads a site someone else changed meanwhile, and says so", async () => {
    let reloaded = false;
    await open({
      "GET /sites/3": () => (reloaded ? { ...WITH_SOURCES, revision: 9, nudge_x_mm: 4 } : WITH_SOURCES),
      "PUT /sites/3": () => {
        reloaded = true;
        return refuse(409, "site_changed");
      },
    });
    await fireEvent.change(screen.getByLabelText("Printer nudge right (mm)"), { target: { value: "3" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed this site meanwhile");
    await waitFor(() => expect(document.querySelector<HTMLElement>(".off")!.style.transform).toBe("translate(4mm, -0.5mm)"));
  });

  it("reloads the site when a row's change is refused as outdated or the row is gone", async () => {
    const refusals = [
      [refuse(409, "site_changed"), "Someone else changed this site meanwhile"],
      [refuse(404, "not_found"), "That is no longer here."],
    ] as const;
    for (const [refusal, message] of refusals) {
      let reloaded = false;
      const moved = { ...WITH_SOURCES, revision: 9, panels: WITH_SOURCES.panels.map((panel) => ({ ...panel, rows: panel.rows.slice(0, 1) })) };
      const { calls } = await open({
        "GET /sites/3": () => (reloaded ? moved : WITH_SOURCES),
        "PUT /rows/11": () => {
          reloaded = true;
          return refusal;
        },
      });
      const rows = screen.getByRole("group", { name: "What to print" });
      await fireEvent.click(within(rows).getByLabelText("Hall · Row 2"));
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      await waitFor(() => expect(within(rows).queryByLabelText("Hall · Row 2")).toBeNull());
      expect(calls.filter((call) => call.path === "/sites/3")).toHaveLength(2);
      cleanup();
    }
  });

  it("holds changes back when the fetch after a refusal fails too, until the site is fetched again", async () => {
    let failing = false;
    const { calls } = await open({
      "GET /sites/3": () => (failing ? refuse(500, "boom") : WITH_SOURCES),
      "PUT /sites/3": () => (failing ? refuse(409, "site_changed") : { ...WITH_SOURCES, nudge_x_mm: 2 }),
    });
    failing = true;
    const nudge = screen.getByLabelText("Printer nudge right (mm)");
    await fireEvent.change(nudge, { target: { value: "3" } });
    expect(await screen.findByText(/^Someone else changed this site meanwhile/)).toBeInTheDocument();
    const stale = await screen.findByText(/^The site could not be fetched again/);
    expect(stale).toHaveTextContent("Something went wrong (boom).");
    expect(document.querySelector<HTMLElement>(".off")!.style.transform).toBe("translate(1.5mm, -0.5mm)");
    const puts = () => calls.filter((call) => call.method === "PUT").length;
    await fireEvent.change(nudge, { target: { value: "2" } });
    await waitFor(() => expect(nudge).toHaveValue(1.5));
    expect(puts()).toBe(1);

    failing = false;
    await fireEvent.click(screen.getByRole("button", { name: "Fetch it again" }));
    await waitFor(() => expect(screen.queryByText(/^The site could not be fetched again/)).toBeNull());
    await fireEvent.change(nudge, { target: { value: "2" } });
    await waitFor(() => expect(document.querySelector<HTMLElement>(".off")!.style.transform).toBe("translate(2mm, -0.5mm)"));
    expect(puts()).toBe(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps a row's box as saved when the fetch after it fails, and offers to fetch the site again", async () => {
    let fetched = 0;
    await open({
      "GET /sites/3": () => (++fetched > 1 ? refuse(500, "boom") : WITH_SOURCES),
      "PUT /rows/11": { ...WITH_SOURCES.panels[0]!.rows[1]!, print: true },
    });
    const row = screen.getByLabelText<HTMLInputElement>("Hall · Row 2");
    await fireEvent.click(row);
    expect(await screen.findByText(/^The site could not be fetched again/)).toBeInTheDocument();
    expect(row.checked).toBe(true);
  });

  it("makes a change refused because the site changed again, once fetched, from the site as it is then", async () => {
    let revision = 4;
    const { calls } = await open({
      "GET /sites/3": () => ({ ...WITH_SOURCES, revision }),
      "PUT /sites/3": (body: unknown) => {
        if ((body as { revision: number }).revision === 4) {
          revision = 7;
          return refuse(409, "site_changed");
        }
        return { ...WITH_SOURCES, revision: 8, nudge_x_mm: 3 };
      },
    });
    await fireEvent.change(screen.getByLabelText("Printer nudge right (mm)"), { target: { value: "3" } });
    const again = await screen.findByRole("button", { name: "Apply my change again" });
    await fireEvent.click(again);
    await waitFor(() => expect(document.querySelector<HTMLElement>(".off")!.style.transform).toBe("translate(3mm, -0.5mm)"));
    expect(calls.filter((call) => call.method === "PUT").map((call) => (call.body as { revision: number; nudge_x_mm: number }))).toMatchObject([
      { revision: 4, nudge_x_mm: 3 },
      { revision: 7, nudge_x_mm: 3 },
    ]);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Farmhouse", level: 1 }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Print refusals", () => {
  it("puts every control back to what the site holds when its change is refused", async () => {
    await open({ "PUT /sites/3": refuse(422, "invalid"), "PUT /stickers/61": refuse(422, "invalid"), "PUT /rows/11": refuse(404, "not_found") });
    const nudge = screen.getByLabelText<HTMLInputElement>("Printer nudge right (mm)");
    await fireEvent.change(nudge, { target: { value: "3" } });
    await waitFor(() => expect(nudge.value).toBe("1.5"));
    expect(screen.getByRole("alert")).toHaveTextContent("Some of that is not valid.");

    const template = screen.getByLabelText<HTMLSelectElement>("Sticker template");
    await fireEvent.change(template, { target: { value: "2" } });
    await waitFor(() => expect(template.value).toBe("1"));
    const text = screen.getByLabelText<HTMLTextAreaElement>(/^Text of Hall warning 1/);
    await fireEvent.change(text, { target: { value: "x" } });
    await waitFor(() => expect(text.value).toBe("Switch off the backup unit first."));

    const row = screen.getByLabelText<HTMLInputElement>("Hall · Row 2");
    await fireEvent.click(row);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("That is no longer here."));
    // Once the site has been fetched again.
    await waitFor(() => expect(row.checked).toBe(false));
  });

  it("ticks a row's box as the site holds it once a refused change has reloaded the site", async () => {
    let reloaded = false;
    // Someone else ticked the row meanwhile; this page's click to tick it is refused.
    const ticked = { ...WITH_SOURCES, revision: 9, panels: WITH_SOURCES.panels.map((panel) => ({ ...panel, rows: panel.rows.map((row) => ({ ...row, print: true })) })) };
    await open({
      "GET /sites/3": () => (reloaded ? ticked : WITH_SOURCES),
      "PUT /rows/11": () => {
        reloaded = true;
        return refuse(409, "site_changed");
      },
    });
    const row = screen.getByLabelText<HTMLInputElement>("Hall · Row 2");
    await fireEvent.click(row);
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed this site meanwhile");
    await waitFor(() => expect(captions()).toContain("Hall · Row 2 · module 1"));
    expect(row.checked).toBe(true);
  });
});

describe("App", () => {
  it("opens a site's print view from its address", async () => {
    location.hash = "#/sites/3/stickers";
    const { api } = fakeApi({
      "GET /setup": { required: false },
      "GET /auth/me": ME,
      "GET /sites": [SITE],
      "GET /sites/3": WITH_SOURCES,
      "GET /templates": [L7168],
    });
    render(App, { api, authenticator: fakeAuthenticator() });
    expect(await screen.findByRole("heading", { name: "Farmhouse", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Stickers" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Panels" })).toHaveAttribute("href", "#/sites/3");
  });
});
