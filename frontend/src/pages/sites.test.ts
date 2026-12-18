import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { SITE, fakeApi, refuse } from "../testing";
import Sites from "./Sites.svelte";

describe("Sites", () => {
  it("lists sites, linking each to its outline, and says when there are none", async () => {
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
    expect(screen.getByLabelText("New site")).toHaveValue("");
  });

  it("renames a site, keeping its settings, or leaves it as it was", async () => {
    const { api, calls } = fakeApi({ "GET /sites": [SITE], "PUT /sites/3": { ...SITE, name: "Barn" } });
    render(Sites, { api });
    await fireEvent.click(await screen.findByRole("button", { name: "Rename" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Farmhouse");
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    await fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Barn" } });
    await fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    await waitFor(() => expect(screen.queryByLabelText("Name")).not.toBeInTheDocument());
    expect(calls.find((call) => call.method === "PUT")!.body).toEqual({
      name: "Barn",
      phase_names: ["L1", "L2", "L3"],
      show_details: true,
      show_phase: true,
      show_rating: true,
      default_template_id: 1,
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
    await fireEvent.click(await screen.findByRole("button", { name: "Rename" }));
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
    await fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);
    unmount();

    let asked = "";
    render(Sites, { api, confirmDelete: (question: string) => ((asked = question), true) });
    await fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("Farmhouse")).not.toBeInTheDocument());
    expect(asked).toContain("Delete Farmhouse");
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
    await fireEvent.click(await screen.findByRole("button", { name: "Rename" }));
    await fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("That is no longer here.");
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await fireEvent.input(screen.getByLabelText("New site"), { target: { value: "x" } });
    await fireEvent.submit(screen.getByRole("button", { name: "Add" }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("Some of that is not valid.");
    expect(screen.getByLabelText("New site")).toHaveValue("x");
  });
});
