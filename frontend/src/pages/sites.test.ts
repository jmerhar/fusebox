import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { ImportResult, SiteDocument } from "../lib/api";
import { SITE, fakeApi, refuse } from "../testing";
import Sites from "./Sites.svelte";

describe("Sites", () => {
  it("lists sites, linking each to its editor, and says when there are none", async () => {
    render(Sites, { api: fakeApi({ "GET /sites": [SITE] }).api });
    expect(await screen.findByRole("link", { name: "Farmhouse" })).toHaveAttribute("href", "#/sites/3");
    expect(screen.getByText(/^Changed /)).toBeInTheDocument();
    document.body.innerHTML = "";

    render(Sites, { api: fakeApi({ "GET /sites": [] }).api });
    expect(await screen.findByText(/No sites yet/)).toBeInTheDocument();
  });

  it("adds a site", async () => {
    let added = false;
    const { api, calls } = fakeApi({
      "GET /sites": () => (added ? [SITE] : []),
      "POST /sites": () => ((added = true), SITE),
    });
    render(Sites, { api });
    await screen.findByText(/No sites yet/);
    await fireEvent.input(screen.getByLabelText("New site"), { target: { value: "Farmhouse" } });
    await fireEvent.submit(screen.getByRole("button", { name: "Add" }).closest("form")!);

    expect(await screen.findByRole("link", { name: "Farmhouse" })).toBeInTheDocument();
    expect(calls.find((call) => call.method === "POST")!.body).toEqual({ name: "Farmhouse" });
    await waitFor(() => expect(screen.getByLabelText("New site")).toHaveValue(""));
    expect(screen.getByRole("status")).toHaveTextContent("Added Farmhouse.");
  });

  it("renames a site, keeping its settings, or leaves it as it was", async () => {
    let renamed = false;
    const { api, calls } = fakeApi({
      "GET /sites": () => [renamed ? { ...SITE, name: "Barn" } : SITE],
      "PUT /sites/3": () => ((renamed = true), { ...SITE, name: "Barn" }),
    });
    render(Sites, { api });
    await fireEvent.click(await screen.findByRole("button", { name: "Rename Farmhouse" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Farmhouse");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Name")));
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename Farmhouse" })));

    await fireEvent.click(screen.getByRole("button", { name: "Rename Farmhouse" }));
    await fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Barn" } });
    await fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    await waitFor(() => expect(screen.queryByLabelText("Name")).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename Barn" })));
    expect(screen.getByRole("status")).toHaveTextContent("Renamed Farmhouse to Barn.");
    expect(calls.find((call) => call.method === "PUT")!.body).toEqual({
      name: "Barn",
      phase_names: ["L1", "L2", "L3"],
      show_details: true,
      show_phase: true,
      show_rating: true,
      default_template_id: 1,
      isolation_instructions: "Switch off the backup unit first.",
      nudge_x_mm: 1.5,
      nudge_y_mm: -0.5,
      revision: 4,
    });
  });

  it("reloads a site that changed meanwhile, so the rename can be tried again", async () => {
    let changed = false;
    const { api, calls } = fakeApi({
      "GET /sites": () => (changed ? [{ ...SITE, name: "Old barn", revision: 5 }] : [SITE]),
      "PUT /sites/3": (body: unknown) =>
        (body as { revision: number }).revision === 5
          ? { ...SITE, name: "Barn", revision: 6 }
          : ((changed = true), refuse(409, "site_changed")),
    });
    render(Sites, { api });
    await fireEvent.click(await screen.findByRole("button", { name: "Rename Farmhouse" }));
    await fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Barn" } });
    await fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    expect(await screen.findByRole("alert")).toHaveTextContent(/Someone else changed this site meanwhile/);
    expect(calls.filter((call) => call.method === "GET")).toHaveLength(2);
    expect(screen.getByLabelText("Name")).toHaveValue("Barn");
    await fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    await waitFor(() => expect(screen.queryByLabelText("Name")).not.toBeInTheDocument());
    expect(calls.filter((call) => call.method === "PUT").map((call) => (call.body as { revision: number }).revision)).toEqual([4, 5]);
  });

  it("deletes a site once confirmed", async () => {
    let deleted = false;
    const { api, calls } = fakeApi({
      "GET /sites": () => (deleted ? [] : [SITE]),
      "DELETE /sites/3": () => {
        deleted = true;
      },
    });
    const { unmount } = render(Sites, { api, confirmDelete: () => false });
    await fireEvent.click(await screen.findByRole("button", { name: "Delete Farmhouse" }));
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);
    unmount();

    let asked = "";
    render(Sites, { api, confirmDelete: (question: string) => ((asked = question), true) });
    await fireEvent.click(await screen.findByRole("button", { name: "Delete Farmhouse" }));
    await waitFor(() => expect(screen.queryByText("Farmhouse")).not.toBeInTheDocument());
    expect(asked).toContain("Delete Farmhouse");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Deleted Farmhouse."));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("New site")));
  });

  it("hands the focus to the next site after a deletion, or the one before it", async () => {
    let left = [SITE, { ...SITE, id: 4, name: "Barn" }, { ...SITE, id: 5, name: "Shed" }];
    const { api } = fakeApi({
      "GET /sites": () => left,
      "DELETE /sites/4": () => void (left = left.filter((site) => site.id !== 4)),
      "DELETE /sites/5": () => void (left = left.filter((site) => site.id !== 5)),
    });
    render(Sites, { api, confirmDelete: () => true });
    await fireEvent.click(await screen.findByRole("button", { name: "Delete Barn" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("link", { name: "Shed" })));
    await fireEvent.click(screen.getByRole("button", { name: "Delete Shed" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("link", { name: "Farmhouse" })));
  });

  it("says what went wrong", async () => {
    render(Sites, { api: fakeApi({ "GET /sites": refuse(500, "boom") }).api });
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong (boom).");
    document.body.innerHTML = "";

    const { api } = fakeApi({
      "GET /sites": [SITE],
      "POST /sites": refuse(422, "invalid"),
      "PUT /sites/3": refuse(404, "not_found"),
    });
    render(Sites, { api });
    await fireEvent.click(await screen.findByRole("button", { name: "Rename Farmhouse" }));
    await fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("That is no longer here.");
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await fireEvent.click(screen.getByRole("button", { name: "Rename Farmhouse" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await fireEvent.input(screen.getByLabelText("New site"), { target: { value: "x" } });
    await fireEvent.submit(screen.getByRole("button", { name: "Add" }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("Some of that is not valid.");
    expect(screen.getByLabelText("New site")).toHaveValue("x");
  });

  describe("export and import", () => {
    /** A made-up exported document. */
    const DOCUMENT: SiteDocument = {
      format: "fusebox-site",
      version: 1,
      site: {
        name: "Barn",
        phase_names: ["L1", "L2", "L3"],
        show_details: true,
        show_phase: true,
        show_rating: true,
        isolation_instructions: "",
        nudge_x_mm: 0,
        nudge_y_mm: 0,
        default_template: null,
      },
      panels: [],
      nodes: [],
    };
    const IMPORTED: ImportResult = { site: { ...SITE, id: 9, name: "Barn" }, report: [] };

    /** Choose `text` as the file to import, called `name`, and type `siteName` as its name. */
    async function choose(text: string, name = "barn.fusebox.json", siteName = ""): Promise<void> {
      const input = await screen.findByLabelText("Import a site");
      await fireEvent.change(input, { target: { files: [new File([text], name)] } });
      await fireEvent.input(screen.getByLabelText("Name of the new site"), { target: { value: siteName } });
      await fireEvent.submit(screen.getByRole("button", { name: "Import" }).closest("form")!);
    }

    it("saves a site's export under its name", async () => {
      const download = vi.fn();
      const { api } = fakeApi({
        "GET /sites": [
          SITE,
          { ...SITE, id: 4, name: "Ånd · 2!" },
          { ...SITE, id: 5, name: "???" },
          { ...SITE, id: 6, name: "Hiša ﬁve" },
        ],
        "GET /sites/3/export": DOCUMENT,
        "GET /sites/4/export": DOCUMENT,
        "GET /sites/5/export": DOCUMENT,
        "GET /sites/6/export": DOCUMENT,
      });
      render(Sites, { api, download });
      const buttons = await screen.findAllByRole("button", { name: /^Export / });
      for (const button of buttons) await fireEvent.click(button);

      await waitFor(() => expect(download).toHaveBeenCalledTimes(4));
      expect(download.mock.calls.map(([name]) => name)).toEqual([
        "farmhouse.fusebox.json",
        "and-2.fusebox.json",
        "site.fusebox.json",
        "hisa-five.fusebox.json",
      ]);
      expect(JSON.parse(download.mock.calls[0]![1])).toEqual(DOCUMENT);
    });

    it("says why an export failed", async () => {
      const download = vi.fn();
      render(Sites, { api: fakeApi({ "GET /sites": [SITE], "GET /sites/3/export": refuse(404, "not_found") }).api, download });
      await fireEvent.click(await screen.findByRole("button", { name: "Export Farmhouse" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("That is no longer here.");
      expect(download).not.toHaveBeenCalled();
    });

    it("imports an exported document as it is, or under the name typed", async () => {
      let imported = false;
      const { api, calls } = fakeApi({
        "GET /sites": () => (imported ? [SITE, IMPORTED.site] : [SITE]),
        "POST /sites/import": () => ((imported = true), IMPORTED),
      });
      render(Sites, { api });
      await choose(JSON.stringify(DOCUMENT));

      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/^Imported Barn\.$/));
      expect(within(screen.getByRole("status")).getByRole("link", { name: "Barn" })).toHaveAttribute("href", "#/sites/9");
      expect(within(screen.getByRole("region", { name: "Import" })).queryByRole("list")).not.toBeInTheDocument();
      expect(calls.filter((call) => call.method === "POST").map((call) => call.body)).toEqual([DOCUMENT]);
      expect(calls.filter((call) => call.method === "GET")).toHaveLength(2);
      expect(screen.getByRole("button", { name: "Import" })).toHaveAttribute("aria-disabled", "true");

      await choose(JSON.stringify(DOCUMENT), "barn.json", "  Old barn ");
      await waitFor(() => expect(calls.filter((call) => call.method === "POST")).toHaveLength(2));
      expect(calls.filter((call) => call.method === "POST")[1]!.body).toEqual({
        ...DOCUMENT,
        site: { ...DOCUMENT.site, name: "Old barn" },
      });
    });

    it("imports the prototype's data file, listing what it could not carry over", async () => {
      const report = ["K6: its phase \u201c?\u201d is not one of L1, L2, L3 or 3-phase; it was left unset.", "Rows have no names here."];
      const { api, calls } = fakeApi({
        "GET /sites": [SITE],
        "POST /sites/import/prototype": { ...IMPORTED, report },
      });
      render(Sites, { api });
      const text = 'window.METERKAST_DATA = {"circuits": []};';
      await choose(text, "data.js");

      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/What could not be carried over/));
      const listed = within(screen.getByRole("region", { name: "Import" })).getAllByRole("listitem");
      expect(listed.map((item) => item.textContent)).toEqual(report);
      await choose(text, "data.js", "Cottage");
      await waitFor(() => expect(calls.filter((call) => call.method === "POST")).toHaveLength(2));
      expect(calls.filter((call) => call.method === "POST").map((call) => call.body)).toEqual([
        { text },
        { text, name: "Cottage" },
      ]);
    });

    it("sends what is not a JSON object as a data file, and says why a file was refused", async () => {
      const { api, calls } = fakeApi({
        "GET /sites": [SITE],
        "POST /sites/import/prototype": refuse(422, "prototype_unreadable"),
      });
      render(Sites, { api });
      for (const text of ["[]", "null"]) {
        await choose(text);
        expect(await screen.findByRole("alert")).toHaveTextContent(
          "The file was not imported: That is neither a fusebox export nor a data.js from the earlier single-page label maker, or it is damaged.",
        );
      }
      expect(calls.filter((call) => call.method === "POST").map((call) => call.body)).toEqual([{ text: "[]" }, { text: "null" }]);
      expect(screen.getByRole("status").textContent?.trim()).toBe("");
    });

    it("clears the form after an import, and the last import's answer when the next fails", async () => {
      const reset = vi.spyOn(HTMLFormElement.prototype, "reset");
      let refusing = false;
      const { api } = fakeApi({
        "GET /sites": [SITE],
        "POST /sites/import": () => (refusing ? refuse(422, "unknown_key") : IMPORTED),
      });
      render(Sites, { api });
      await choose(JSON.stringify(DOCUMENT));
      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/^Imported Barn\.$/));
      expect(reset).toHaveBeenCalledTimes(1);

      refusing = true;
      await choose(JSON.stringify(DOCUMENT));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The file was not imported: Something in the file is fed from a key that nothing in the file has.",
      );
      expect(screen.getByRole("status").textContent?.trim()).toBe("");
      expect(reset).toHaveBeenCalledTimes(1);
      reset.mockRestore();
    });

    it("says where in an exported document an import was refused, and which of its fields are not valid", async () => {
      const document = {
        ...DOCUMENT,
        panels: [{ name: "Hall", module_width_mm: 17.5, numbering: "sequential", rows: [{ modules: 12, label_height_mm: 57, print: true, devices: [{ key: "k1", name: "Kitchen" }] }] }],
      } as unknown as SiteDocument;
      let answer: unknown = { status: 422, body: { detail: "unknown_key", at: ["panels", 0, "rows", 0, "devices", 0, "supply"] } };
      const { api } = fakeApi({ "GET /sites": [SITE], "POST /sites/import": () => answer });
      render(Sites, { api });
      await choose(JSON.stringify(document));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The file was not imported: Something in the file is fed from a key that nothing in the file has. It is at panel Hall, row 1, device 1 (Kitchen), supply.",
      );

      answer = { status: 422, body: { detail: [{ loc: ["body", "panels", 0, "rows", 0, "label_height_mm"], msg: "Input should be less than or equal to 300" }] } };
      await choose(JSON.stringify(document));
      await waitFor(() =>
        expect(screen.getByRole("alert")).toHaveTextContent(
          "The file was not imported: Some of that is not valid: panel Hall, row 1, label height mm: Input should be less than or equal to 300.",
        ),
      );
    });

    it("says where in the prototype's data file an import was refused, in the file's terms", async () => {
      const { api } = fakeApi({
        "GET /sites": [SITE],
        "POST /sites/import/prototype": { status: 422, body: { detail: "prototype_unreadable", at: ["line", 7] } },
      });
      render(Sites, { api });
      await choose("window.METERKAST_DATA = {", "data.js");
      expect(await screen.findByRole("alert")).toHaveTextContent(/or it is damaged\. It is at line 7\.$/);
    });

    it("refuses a document from a newer version, and a JSON file that is not a fusebox document, without sending it", async () => {
      const { api, calls } = fakeApi({ "GET /sites": [SITE] });
      render(Sites, { api });
      await choose(JSON.stringify({ ...DOCUMENT, version: 2 }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The file was not imported: It was made by a newer version of fusebox; update this one to import it.",
      );
      await choose(JSON.stringify({ name: "a list of things" }));
      await waitFor(() =>
        expect(screen.getByRole("alert")).toHaveTextContent(
          "The file was not imported: That is neither a fusebox export nor a data.js from the earlier single-page label maker, or it is damaged.",
        ),
      );
      expect(calls.some((call) => call.method === "POST")).toBe(false);
    });

    it("imports nothing until a file is chosen", async () => {
      const { api, calls } = fakeApi({ "GET /sites": [SITE] });
      render(Sites, { api });
      await screen.findByRole("link", { name: "Farmhouse" });
      expect(screen.getByRole("button", { name: "Import" })).toHaveAttribute("aria-disabled", "true");
      await fireEvent.submit(screen.getByRole("button", { name: "Import" }).closest("form")!);
      expect(calls.some((call) => call.method === "POST")).toBe(false);
    });
  });
});
