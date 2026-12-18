import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ME, fakeApi, fakeAuthenticator, refuse } from "../testing";
import Account from "./Account.svelte";

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

function account(answers: Record<string, unknown>) {
  const { api, calls } = fakeApi({ "GET /auth/passkeys": [], "GET /auth/sessions": [], ...answers });
  render(Account, { api, authenticator: fakeAuthenticator(), me: ME });
  return { calls };
}

describe("Account", () => {
  it("saves the name", async () => {
    const { calls } = account({ "PUT /account": { ...ME, name: "Ana Silva" } });
    await fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Ana Silva" } });
    await fireEvent.submit(screen.getByRole("button", { name: "Save the name" }).closest("form")!);

    expect(await screen.findByRole("status")).toHaveTextContent("Saved.");
    expect(calls.find((call) => call.method === "PUT")!.body).toEqual({ name: "Ana Silva" });
  });

  it("chooses a theme on this browser", async () => {
    account({});
    await fireEvent.change(screen.getByLabelText("Theme on this browser"), { target: { value: "dark" } });
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("changes the password", async () => {
    const { calls } = account({});
    await fireEvent.input(screen.getByLabelText("Current password"), { target: { value: "correct horse battery" } });
    await fireEvent.input(screen.getByLabelText(/^New password/), { target: { value: "a new password" } });
    await fireEvent.submit(screen.getByRole("button", { name: "Change the password" }).closest("form")!);

    expect(await screen.findByRole("status")).toHaveTextContent("every other browser is logged out");
    expect(calls.find((call) => call.path === "/account/password")!.body).toEqual({
      current: "correct horse battery",
      new: "a new password",
    });
  });

  it("explains a refusal", async () => {
    account({ "PUT /account/password": refuse(403, "wrong_password") });
    await fireEvent.input(screen.getByLabelText("Current password"), { target: { value: "x" } });
    await fireEvent.input(screen.getByLabelText(/^New password/), { target: { value: "a new password" } });
    await fireEvent.submit(screen.getByRole("button", { name: "Change the password" }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("The current password is not right.");
  });

  it("lists the passkeys, or says why it could not", async () => {
    account({ "GET /auth/passkeys": [{ id: 1, label: "Phone", created_at: "2026-10-18T14:05:00Z", last_used_at: null }] });
    expect(await screen.findByText("Phone")).toBeInTheDocument();
    document.body.innerHTML = "";

    account({ "GET /auth/passkeys": refuse(500, "boom") });
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong (boom).");
  });

  it("says why the account could not be saved", async () => {
    account({ "PUT /account": refuse(422, "invalid") });
    await fireEvent.submit(screen.getByRole("button", { name: "Save the name" }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("Some of that is not valid.");
  });

  it("adds and removes passkeys", async () => {
    const passkey = { id: 1, label: "Phone", created_at: "2026-10-18T14:05:00Z", last_used_at: "2026-10-19T08:00:00Z" };
    vi.spyOn(window, "prompt").mockReturnValue("Laptop");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { calls } = account({
      "GET /auth/passkeys": [passkey],
      "POST /auth/passkeys/options": { challenge: "c" },
      "POST /auth/passkeys": { ...passkey, id: 2, label: "Laptop", last_used_at: null },
    });
    expect(await screen.findByText(/Last used/)).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: "Add a passkey" }));
    expect(await screen.findByText("Laptop")).toBeInTheDocument();
    await fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]!);
    await waitFor(() => expect(screen.queryByText("Phone")).not.toBeInTheDocument());
    expect(calls.some((call) => call.method === "DELETE" && call.path === "/auth/passkeys/1")).toBe(true);
    vi.restoreAllMocks();
  });

  it("lists the logged-in browsers, and logs another one out", async () => {
    const chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
    const phone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    const { calls } = account({
      "GET /auth/sessions": [
        { id: 7, created_at: "2026-12-01T10:00:00Z", last_seen_at: "2026-12-18T11:00:00Z", user_agent: chrome, current: true },
        { id: 8, created_at: "2026-11-02T10:00:00Z", last_seen_at: "2026-12-10T09:00:00Z", user_agent: phone, current: false },
        { id: 9, created_at: "2026-11-02T10:00:00Z", last_seen_at: "2026-12-10T09:00:00Z", user_agent: "curl/8.0", current: false },
      ],
      "DELETE /auth/sessions/8": undefined,
    });
    expect(await screen.findByText("Chrome on Mac")).toBeInTheDocument();
    expect(screen.getByText("This browser")).toBeInTheDocument();
    expect(screen.getByText("An unknown browser")).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: /^Log out Safari on iPhone/ }));
    await waitFor(() => expect(screen.queryByText("Safari on iPhone")).not.toBeInTheDocument());
    expect(calls.some((call) => call.method === "DELETE" && call.path === "/auth/sessions/8")).toBe(true);
    expect(screen.getByRole("status")).toHaveTextContent("Logged out Safari on iPhone.");
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Logged-in browsers" }));
  });

  it("explains a passkey that could not be added", async () => {
    account({ "POST /auth/passkeys/options": refuse(400, "passkey_expired") });
    await fireEvent.click(await screen.findByRole("button", { name: "Add a passkey" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That took too long; try again.");
  });
});
