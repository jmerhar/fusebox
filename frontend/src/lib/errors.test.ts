import { describe, expect, it } from "vitest";
import { ApiError, Refusal } from "./api";
import { MAX_DEVICES, MAX_NODES, errorMessage } from "./errors";

describe("errorMessage", () => {
  it("explains the API's codes, and says when it cannot be reached", () => {
    expect(errorMessage(new ApiError(401, "invalid_login"))).toBe("That username and password do not match.");
    expect(errorMessage(new ApiError(0, "Failed to fetch"))).toBe("The app cannot be reached; check the connection.");
  });

  it("has a sentence for every code the API refuses with", () => {
    const codes = [
      "not_authenticated", "missing_write_header", "foreign_origin", "invalid_login", "too_many_attempts",
      "already_set_up", "password_too_short", "wrong_password", "passkey_rejected", "passkey_unknown",
      "passkey_expired", "passkey_exists", "not_found", "site_changed", "nothing_to_undo", "template_in_use",
      "template_not_found", "template_does_not_fit", "bad_phase_names", "bad_phase", "bad_phase_map",
      "supply_both", "supply_other_site", "supply_cycle", "row_other_site", "device_overlap",
      "device_outside_row", "field_not_for_kind", "too_many_devices", "too_many_nodes", "duplicate_key",
      "unknown_key", "prototype_unreadable", "invalid", "unreadable_body",
    ];
    for (const code of codes) {
      expect(errorMessage(new ApiError(422, code)), code).not.toMatch(/^Something went wrong/);
    }
    expect(errorMessage(new ApiError(422, "supply_cycle"))).toBe("That supply would end up feeding itself.");
  });

  it("names the limits of a site as the backend sets them", () => {
    expect(errorMessage(new ApiError(422, "too_many_devices"))).toBe("A site holds at most 2000 devices.");
    expect(errorMessage(new ApiError(422, "too_many_nodes"))).toBe(`A site holds at most ${MAX_NODES} pieces of supply equipment.`);
    expect(MAX_DEVICES).toBe(2000);
  });

  it("passes on anything else", () => {
    expect(errorMessage(new ApiError(500, "boom"))).toBe("Something went wrong (boom).");
    expect(errorMessage("plain")).toBe("Something went wrong (plain).");
    expect(errorMessage(new ApiError(400, "constructor"))).toBe("Something went wrong (constructor).");
  });
});

describe("errorMessage with a place", () => {
  it("says which fields could not be validated, and where a rule is broken", () => {
    const fields = new Refusal(422, "invalid", null, [
      { path: ["label_height_mm"], message: "Input should be less than or equal to 300" },
      { path: [], message: "Field required" },
    ]);
    expect(errorMessage(fields)).toBe("Some of that is not valid: label height mm: Input should be less than or equal to 300; Field required.");
    const placed = new Refusal(422, "unknown_key", ["nodes", 2, "supply"], []);
    expect(errorMessage(placed)).toBe("Something in the file is fed from a key that nothing in the file has. It is at supply.");
    expect(errorMessage(placed, (path) => `entry ${path[1]}`)).toMatch(/ It is at entry 2\.$/);
    expect(errorMessage(new Refusal(422, "supply_cycle", null, []))).toBe("That supply would end up feeding itself.");
    expect(errorMessage(new Refusal(500, "boom", ["x"], []))).toBe("Something went wrong (boom).");
  });
});
