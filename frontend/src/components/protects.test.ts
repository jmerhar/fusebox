import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { TWO_PANELS } from "../lib/print/testing";
import Site from "../pages/Site.svelte";
import { fakeApi } from "../testing";

describe("what an RCD protects, across panels", () => {
  it("is listed panel by panel on its label and in the inspector", async () => {
    render(Site, { api: fakeApi({ "GET /sites/3": TWO_PANELS }).api, id: 3 });
    const hall = await screen.findByRole("region", { name: "Hall" });
    const rcd = within(hall).getByRole("button", { name: "RCD 1" });
    expect(rcd.querySelector(".dt")).toHaveTextContent("Protects 1, Hob; Shed · 2");
    // Its light orange band takes dark ink, the grey of the main switch light ink.
    expect(rcd.querySelector<HTMLElement>(".bd")!.style.color).toBe("rgb(17, 17, 17)");
    expect(within(hall).getByRole("button", { name: "Main switch" }).querySelector<HTMLElement>(".bd")!.style.color).toBe("rgb(255, 255, 255)");

    await fireEvent.click(rcd);
    const facts = within(screen.getByRole("complementary", { name: "Selected" }));
    expect(facts.getByText("Protects").nextElementSibling).toHaveTextContent("1, Hob; Shed · 2");
  });
});
