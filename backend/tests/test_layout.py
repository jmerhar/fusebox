"""Panels, rows, devices and supply nodes through the API: the rules they keep, what deleting
them takes with it, and the derived values the site answers with."""

import random

import pytest
from helpers import ANY_REVISION, Builder, at, ok, refused
from sqlalchemy import func, select

from fusebox import validation
from fusebox.models import Change, Device
from fusebox.topology import PALETTE

#: The refusal of a device whose phase is not the one its supply is on.
MISMATCH = "supply_phase_mismatch"


@pytest.fixture
async def site(client, user) -> Builder:
    """An empty site."""
    return await Builder.new(client)


async def put_device(client, device: dict, query: dict | None = None, **changes) -> dict:
    """PUT a device with ``changes`` on top of what it holds, the way the interface sends it,
    from the site's revision in ``query``, or as it stands now."""
    body = {key: device[key] for key in DEVICE_FIELDS} | changes
    url = f"/api/devices/{device['id']}"
    return await client.put(url, json=body, params=query or await at(client, device["site_id"]))


#: What a device body carries.
DEVICE_FIELDS = (
    "row_id",
    "position",
    "span",
    "kind",
    "poles",
    "rating",
    "sensitivity_ma",
    "rcd_type",
    "make_model",
    "label",
    "name",
    "details",
    "phase",
    "colour",
    "spd_type",
    "spd_config",
    "spd_signalling",
    "supply_device_id",
    "supply_node_id",
    "supply_phase_map",
)


class TestPanelsAndRows:
    async def test_panels_and_rows_are_made_in_order_and_changed(self, client, site) -> None:
        hall = await site.panel("Hall", cupboard="Main")
        loft = await site.panel("Loft", cupboard="Main", module_width_mm=18, numbering="module")
        first = await site.panel("First", cupboard="Main", position=0)
        assert (hall["position"], loft["position"], first["position"]) == (0, 1, 0)
        assert (hall["module_width_mm"], hall["numbering"], hall["rows"]) == (
            17.5,
            "sequential",
            [],
        )
        assert hall["needs_warning"] is False

        top = await site.row(hall["id"], 12)
        bottom = await site.row(hall["id"], 8, label_height_mm=40, print=False)
        assert (top["position"], bottom["position"]) == (0, 1)
        assert (bottom["label_height_mm"], bottom["print"]) == (40, False)

        whole = await site.get()
        assert [(p["name"], p["position"]) for p in whole["panels"]] == [
            ("First", 0),
            ("Hall", 1),
            ("Loft", 2),
        ]
        assert [r["id"] for r in whole["panels"][1]["rows"]] == [top["id"], bottom["id"]]

        # Past the last is last.
        moved = await ok(
            client.put(
                f"/api/panels/{hall['id']}",
                json={"name": "Hall", "position": 5},
                params=await site.at(),
            )
        )
        kept = await ok(
            client.put(f"/api/panels/{loft['id']}", json={"name": "Attic"}, params=await site.at())
        )
        assert (moved["position"], kept["position"], kept["name"]) == (2, 1, "Attic")
        assert [r["id"] for r in moved["rows"]] == [top["id"], bottom["id"]]
        raised = await ok(
            client.put(
                f"/api/rows/{bottom['id']}",
                json={"modules": 10, "position": 0},
                params=await site.at(),
            )
        )
        assert (raised["position"], raised["modules"], raised["print"]) == (0, 10, True)
        same = await ok(
            client.put(f"/api/rows/{top['id']}", json={"modules": 12}, params=await site.at())
        )
        assert same["position"] == 1

    async def test_a_panels_cupboard_numbers_its_panels_as_one(self, client, site) -> None:
        left = await site.panel("Left", cupboard="Meter cupboard")
        right = await site.panel("Right", cupboard="Meter cupboard")
        shed = await site.panel("Shed")
        meter = site.cupboards["Meter cupboard"]
        assert (left["cupboard_id"], right["cupboard_id"]) == (meter["id"], meter["id"])
        assert (left["position"], right["position"], shed["position"]) == (0, 1, 0)
        whole = await site.get()
        assert [(c["name"], c["panel_ids"]) for c in whole["cupboards"]] == [
            ("Meter cupboard", [left["id"], right["id"]]),
            ("Shed", [shed["id"]]),
        ]
        made = {}
        for panel in (left, right, shed):
            row = await site.row(panel["id"])
            made[panel["name"]] = [
                await site.device(row["id"], 0, "rcd", span=2),
                await site.device(row["id"], 2),
            ]
        whole = await site.get()
        numbers = {device["id"]: device["number"] for device in whole["devices"]}
        assert [numbers[d["id"]] for name in ("Left", "Right", "Shed") for d in made[name]] == [
            "RCD 1", "1", "RCD 2", "2", "RCD 1", "1",
        ]  # fmt: skip

        # Moved to another cupboard, the panel goes last there and numbers with it.
        url = f"/api/panels/{right['id']}"
        body = {"name": "Right", "cupboard_id": shed["cupboard_id"]}
        moved = await ok(client.put(url, json=body, params=await site.at()))
        assert (moved["cupboard_id"], moved["position"]) == (shed["cupboard_id"], 1)
        whole = await site.get()
        numbers = {device["id"]: device["number"] for device in whole["devices"]}
        assert [numbers[d["id"]] for d in made["Right"]] == ["RCD 2", "2"]
        # The meter cupboard keeps its left panel, and stays when a move empties it.
        assert [(c["name"], c["panel_ids"]) for c in whole["cupboards"]] == [
            ("Meter cupboard", [left["id"]]),
            ("Shed", [shed["id"], right["id"]]),
        ]

        unknown = {"name": "Right", "cupboard_id": 999}
        response = await client.put(url, json=unknown, params=await site.at())
        assert (response.status_code, response.json()["detail"]) == (422, "unknown_cupboard")

    async def test_a_panel_or_row_that_is_not_there(self, client, site) -> None:
        await refused(
            client.post("/api/sites/99/panels", json={"name": "x"}, params=ANY_REVISION),
            404,
            "not_found",
        )
        await refused(
            client.put("/api/panels/99", json={"name": "x"}, params=ANY_REVISION), 404, "not_found"
        )
        await refused(client.delete("/api/panels/99", params=ANY_REVISION), 404, "not_found")
        await refused(
            client.post("/api/panels/99/rows", json={"modules": 1}, params=ANY_REVISION),
            404,
            "not_found",
        )
        await refused(
            client.put("/api/rows/99", json={"modules": 1}, params=ANY_REVISION), 404, "not_found"
        )
        await refused(client.delete("/api/rows/99", params=ANY_REVISION), 404, "not_found")

    async def test_a_row_cannot_shrink_past_a_device(self, client, site) -> None:
        row = await site.row((await site.panel())["id"], 12)
        await site.device(row["id"], 8, span=2)

        await refused(
            client.put(f"/api/rows/{row['id']}", json={"modules": 9}, params=await site.at()),
            422,
            "device_outside_row",
        )
        await ok(client.put(f"/api/rows/{row['id']}", json={"modules": 10}, params=await site.at()))

    async def test_deleting_a_panel_takes_its_rows_and_devices_and_cuts_their_feeds(
        self, client, site
    ) -> None:
        hall, loft = await site.panel("Hall", "Main"), await site.panel("Loft", "Main")
        hall_row = await site.row(hall["id"])
        loft_row = await site.row(loft["id"])
        main = await site.device(hall_row["id"], 0, "isolator", span=2)
        rcd = await site.device(hall_row["id"], 2, "rcd", span=2, supply_device_id=main["id"])
        circuit = await site.device(hall_row["id"], 4, supply_device_id=rcd["id"])
        crossed = {"L1": "L3", "L2": "L2", "L3": "L1"}
        sub = await site.device(
            loft_row["id"], 0, "isolator", supply_device_id=main["id"], supply_phase_map=crossed
        )
        backup = await site.node("backup_unit", supply_device_id=rcd["id"])

        await ok(client.delete(f"/api/panels/{hall['id']}", params=await site.at()), 204)

        whole = await site.get()
        assert [(p["name"], p["position"]) for p in whole["panels"]] == [("Loft", 0)]
        [left] = whole["devices"]
        assert (left["id"], left["supply_device_id"], left["supply_phase_map"]) == (
            sub["id"],
            None,
            None,
        )
        [node] = whole["nodes"]
        assert (node["id"], node["supply_device_id"]) == (backup["id"], None)
        assert [(c["entity"], c["action"]) for c in (await site.changes())[:8]] == [
            ("panel", "delete"),
            ("row", "delete"),
            ("device", "delete"),
            ("device", "delete"),
            ("device", "delete"),
            ("node", "update"),
            ("device", "update"),
            ("panel", "update"),
        ]

        # One undo puts all of it back, feeds and positions included.
        undone = await site.undo()
        assert len(undone) == 8
        whole = await site.get()
        assert [(p["name"], p["position"]) for p in whole["panels"]] == [("Hall", 0), ("Loft", 1)]
        by_id = {d["id"]: d for d in whole["devices"]}
        assert by_id[sub["id"]]["supply_device_id"] == main["id"]
        assert by_id[sub["id"]]["supply_phase_map"] == crossed
        assert by_id[rcd["id"]]["protects"] == [circuit["id"]]
        assert whole["nodes"][0]["supply_device_id"] == rcd["id"]

    async def test_deleting_a_row_takes_its_devices(self, client, site) -> None:
        panel = await site.panel()
        top, bottom = await site.row(panel["id"]), await site.row(panel["id"])
        rcd = await site.device(top["id"], 0, "rcd", span=2)
        fed = await site.device(bottom["id"], 0, supply_device_id=rcd["id"])

        await ok(client.delete(f"/api/rows/{top['id']}", params=await site.at()), 204)

        whole = await site.get()
        assert [r["id"] for r in whole["panels"][0]["rows"]] == [bottom["id"]]
        assert [(d["id"], d["supply_device_id"]) for d in whole["devices"]] == [(fed["id"], None)]
        await site.undo()
        assert len((await site.get())["devices"]) == 2

    async def test_undoing_a_panels_creation(self, client, site) -> None:
        await site.panel()
        await site.undo()
        assert (await site.get())["panels"] == []


class TestPositions:
    """A cupboard's panels, and a panel's rows, are numbered 0, 1, 2… in order through every
    write and every undo, so no two share a position."""

    async def test_a_position_inserts_there_and_moves_the_rest_along(self, client, site) -> None:
        a, b, c = [await site.panel(name, "Main") for name in "ABC"]
        main = site.cupboards["Main"]["id"]

        async def write(request) -> list[tuple[str, int]]:
            """Make the write as one change, and answer the panels and their positions."""
            revision = (await site.get())["revision"]
            await request
            whole = await site.get()
            assert whole["revision"] == revision + 1
            return [(panel["name"], panel["position"]) for panel in whole["panels"]]

        url = f"/api/sites/{site.site_id}/panels"
        body = {"name": "D", "cupboard_id": main, "position": 1}
        made = client.post(url, json=body, params=await site.at())
        assert await write(made) == [("A", 0), ("D", 1), ("B", 2), ("C", 3)]
        moved = client.put(
            f"/api/panels/{c['id']}", json={"name": "C", "position": 0}, params=await site.at()
        )
        assert await write(moved) == [("C", 0), ("A", 1), ("D", 2), ("B", 3)]
        deleted = client.delete(f"/api/panels/{a['id']}", params=await site.at())
        assert await write(deleted) == [("C", 0), ("D", 1), ("B", 2)]
        assert [change["action"] for change in await site.changes()][:2] == ["delete", "update"]

        for expected in (
            [("C", 0), ("A", 1), ("D", 2), ("B", 3)],
            [("A", 0), ("D", 1), ("B", 2), ("C", 3)],
            [("A", 0), ("B", 1), ("C", 2)],
        ):
            await site.undo()
            panels = (await site.get())["panels"]
            assert [(panel["name"], panel["position"]) for panel in panels] == expected
        assert b["position"] == 1

    @pytest.mark.parametrize("seed", range(3))
    @pytest.mark.parametrize("entity", ["panel", "row"])
    async def test_any_run_of_writes_and_undos_keeps_them_in_order(
        self, client, site, entity: str, seed: int
    ) -> None:
        rng = random.Random(seed)
        holder = (await site.panel("Holder", "Main"))["id"]
        main = site.cupboards["Main"]["id"]
        expected: list[int] = [holder] if entity == "panel" else []
        earlier: list[list[int]] = []
        body = {"name": "P", "cupboard_id": main} if entity == "panel" else {"modules": 12}
        made = (
            f"/api/sites/{site.site_id}/panels"
            if entity == "panel"
            else f"/api/panels/{holder}/rows"
        )
        for _ in range(30):
            revision = (await site.get())["revision"]
            choice = rng.choice(["make", "make", "move", "move", "delete", "undo"])
            position = rng.randint(0, len(expected) + 1)
            movable = [ident for ident in expected if ident != holder]
            before = list(expected)
            undoing = choice == "undo" and bool(earlier)
            if undoing:
                await site.undo()
                expected = earlier.pop()
            elif choice == "delete" and movable:
                ident = rng.choice(movable)
                await ok(client.delete(f"/api/{entity}s/{ident}", params=await site.at()), 204)
                expected.remove(ident)
            elif choice == "move" and movable:
                ident = rng.choice(movable)
                url = f"/api/{entity}s/{ident}"
                query = await site.at()
                await ok(client.put(url, json=body | {"position": position}, params=query))
                expected.remove(ident)
                expected.insert(min(position, len(expected)), ident)
            else:
                given = rng.choice([None, position])
                query = await site.at()
                record = await ok(
                    client.post(made, json=body | {"position": given}, params=query), 201
                )
                expected.insert(
                    len(expected) if given is None else min(given, len(expected)), record["id"]
                )
            if not undoing and (await site.get())["revision"] != revision:
                earlier.append(before)

            whole = await site.get()
            records = whole["panels"]
            if entity == "row":
                records = next(panel["rows"] for panel in records if panel["id"] == holder)
            assert [record["id"] for record in records] == expected
            assert [record["position"] for record in records] == list(range(len(expected)))


class TestOrder:
    async def test_panels_are_put_in_a_new_order_as_one_change(self, client, site) -> None:
        a, b, c = [await site.panel(name, "Main") for name in ("A", "B", "C")]
        revision = (await site.get())["revision"]
        url = f"/api/cupboards/{site.cupboards['Main']['id']}/panels/order"
        ordered = await ok(
            client.put(url, json={"ids": [c["id"], a["id"], b["id"]]}, params=await site.at())
        )
        assert [(p["name"], p["position"]) for p in ordered] == [("C", 0), ("A", 1), ("B", 2)]
        whole = await site.get()
        assert [p["name"] for p in whole["panels"]] == ["C", "A", "B"]
        assert whole["revision"] == revision + 1
        assert len({change["batch"] for change in (await site.changes())[:3]}) == 1

        await site.undo()
        assert [p["name"] for p in (await site.get())["panels"]] == ["A", "B", "C"]

    async def test_rows_are_put_in_a_new_order_as_one_change(self, client, site) -> None:
        panel = await site.panel()
        top, middle, bottom = [await site.row(panel["id"], modules) for modules in (4, 6, 8)]
        url = f"/api/panels/{panel['id']}/rows/order"
        ordered = await ok(
            client.put(
                url, json={"ids": [bottom["id"], top["id"], middle["id"]]}, params=await site.at()
            )
        )
        assert [(r["modules"], r["position"]) for r in ordered] == [(8, 0), (4, 1), (6, 2)]
        rows = (await site.get())["panels"][0]["rows"]
        assert [r["id"] for r in rows] == [bottom["id"], top["id"], middle["id"]]

        await site.undo()
        rows = (await site.get())["panels"][0]["rows"]
        assert [r["id"] for r in rows] == [top["id"], middle["id"], bottom["id"]]

    async def test_the_same_order_records_nothing(self, client, site) -> None:
        a, b = await site.panel("A", "Main"), await site.panel("B", "Main")
        revision = (await site.get())["revision"]
        url = f"/api/cupboards/{site.cupboards['Main']['id']}/panels/order"
        await ok(client.put(url, json={"ids": [a["id"], b["id"]]}, params=await site.at()))
        assert (await site.get())["revision"] == revision

    async def test_an_order_must_name_each_one_once(self, client, site) -> None:
        a, b = await site.panel("A", "Main"), await site.panel("B", "Main")
        other = await Builder.new(client, "Other")
        stranger = await other.panel("Elsewhere")
        top = await site.row(a["id"])
        elsewhere = await site.row(b["id"])
        panels = f"/api/cupboards/{site.cupboards['Main']['id']}/panels/order"
        rows = f"/api/panels/{a['id']}/rows/order"
        for ids in ([a["id"]], [a["id"], b["id"], a["id"]], [a["id"], b["id"], stranger["id"]], []):
            await refused(
                client.put(panels, json={"ids": ids}, params=await site.at()), 422, "bad_order"
            )
        await refused(
            client.put(panels, json={"ids": [a["id"], stranger["id"]]}, params=await site.at()),
            422,
            "bad_order",
        )
        await refused(
            client.put(rows, json={"ids": [elsewhere["id"]]}, params=await site.at()),
            422,
            "bad_order",
        )
        await refused(
            client.put(rows, json={"ids": [top["id"], top["id"]]}, params=await site.at()),
            422,
            "bad_order",
        )
        await refused(
            client.put("/api/cupboards/99/panels/order", json={"ids": []}, params=ANY_REVISION),
            404,
            "not_found",
        )
        await refused(
            client.put("/api/panels/99/rows/order", json={"ids": []}, params=ANY_REVISION),
            404,
            "not_found",
        )


class TestDeviceRules:
    @pytest.fixture
    async def row(self, site) -> dict:
        """A row of 12 modules."""
        return await site.row((await site.panel())["id"], 12)

    async def test_devices_stay_inside_their_row_without_overlapping(self, client, site, row):
        first = await site.device(row["id"], 2, span=2)
        url = f"/api/sites/{site.site_id}/devices"
        body = {"row_id": row["id"], "kind": "breaker"}

        await refused(
            client.post(url, json=body | {"position": 3}, params=await site.at()),
            422,
            "device_overlap",
        )
        await refused(
            client.post(url, json=body | {"position": 1, "span": 2}, params=await site.at()),
            422,
            "device_overlap",
        )
        await refused(
            client.post(url, json=body | {"position": 11, "span": 2}, params=await site.at()),
            422,
            "device_outside_row",
        )
        await ok(client.post(url, json=body | {"position": 4}, params=await site.at()), 201)
        await ok(client.post(url, json=body | {"position": 1}, params=await site.at()), 201)
        assert (
            await client.post(url, json=body | {"position": -1}, params=await site.at())
        ).status_code == 422

        await refused(put_device(client, first, position=3), 422, "device_overlap")
        await refused(put_device(client, first, span=3), 422, "device_overlap")
        moved = await ok(put_device(client, first, position=10))
        assert moved["position"] == 10

    async def test_a_device_moves_to_another_row_of_its_site_only(self, client, site, row):
        other = await site.row((await site.panel("Other"))["id"], 4)
        device = await site.device(row["id"], 0)
        elsewhere = await Builder.new(client, "Elsewhere")
        foreign = await elsewhere.row((await elsewhere.panel())["id"])

        assert (await ok(put_device(client, device, row_id=other["id"])))["row_id"] == other["id"]
        await refused(put_device(client, device, row_id=foreign["id"]), 422, "row_other_site")
        await refused(
            put_device(client, device, row_id=other["id"], position=4), 422, "device_outside_row"
        )

    async def test_fields_that_only_some_kinds_carry(self, client, site, row) -> None:
        url = f"/api/sites/{site.site_id}/devices"
        body = {"row_id": row["id"], "position": 0}
        for kind, field, value in [
            ("breaker", "sensitivity_ma", 30),
            ("isolator", "rcd_type", "A"),
            ("breaker", "colour", "#ff0000"),
            ("rcd", "spd_type", "2"),
            ("breaker", "spd_config", "3+1"),
            ("rcbo", "spd_signalling", True),
        ]:
            await refused(
                client.post(url, json=body | {"kind": kind, field: value}, params=await site.at()),
                422,
                "field_not_for_kind",
            )
        rcd = await site.device(
            row["id"], 0, "rcd", span=2, sensitivity_ma=30, rcd_type="A", colour="#ff0000"
        )
        spd = await site.device(
            row["id"], 2, "spd", span=2, spd_type="1+2", spd_config="3+1", spd_signalling=True
        )
        assert (rcd["sensitivity_ma"], rcd["rcd_type"], rcd["colour"]) == (30, "A", "#ff0000")
        assert (spd["spd_type"], spd["spd_config"], spd["spd_signalling"]) == ("1+2", "3+1", True)
        await refused(put_device(client, rcd, kind="breaker"), 422, "field_not_for_kind")
        bad_colour = body | {"kind": "rcd", "position": 6, "colour": "red"}
        assert (await client.post(url, json=bad_colour, params=await site.at())).status_code == 422

    async def test_a_phase_is_one_the_site_knows(self, client, site, row) -> None:
        for phase in ("L1", "L3", "3-phase", None):
            poles = 3 if phase == "3-phase" else 1
            device = await site.device(row["id"], 0, phase=phase, poles=poles)
            assert device["phase"] == phase
            await ok(client.delete(f"/api/devices/{device['id']}", params=await site.at()), 204)
        url = f"/api/sites/{site.site_id}/devices"
        for phase in ("L4", "l1", "", "R"):
            body = {"row_id": row["id"], "position": 0, "kind": "breaker", "phase": phase}
            await refused(client.post(url, json=body, params=await site.at()), 422, "bad_phase")

    async def test_a_phase_suits_the_poles(self, client, site, row) -> None:
        url = f"/api/sites/{site.site_id}/devices"
        body = {"row_id": row["id"], "position": 0, "kind": "breaker"}
        for phase, poles in (("3-phase", 1), ("3-phase", 2), ("L1", 3), ("L2", 4)):
            await refused(
                client.post(
                    url, json=body | {"phase": phase, "poles": poles}, params=await site.at()
                ),
                422,
                "phase_poles",
            )
        device = await site.device(row["id"], 0, phase="3-phase", poles=4)
        await refused(put_device(client, device, poles=2), 422, "phase_poles")
        # Without a phase of its own, any number of poles will do.
        for poles in (1, 4):
            assert (await ok(put_device(client, device, phase=None, poles=poles)))["poles"] == poles
        await site.device(row["id"], 4, phase="L1", poles=2)

    async def test_a_blank_label_is_no_label(self, site, row) -> None:
        assert (await site.device(row["id"], 0, label="  "))["label"] is None
        assert (await site.device(row["id"], 1, label=" 7a "))["label"] == "7a"

    async def test_a_device_that_is_not_there(self, client, site, row) -> None:
        body = {"row_id": row["id"], "position": 0, "kind": "breaker"}
        await refused(
            client.post("/api/sites/99/devices", json=body, params=ANY_REVISION), 404, "not_found"
        )
        await refused(
            client.put("/api/devices/99", json=body, params=ANY_REVISION), 404, "not_found"
        )
        await refused(client.delete("/api/devices/99", params=ANY_REVISION), 404, "not_found")


class TestSupply:
    @pytest.fixture
    async def row(self, site) -> dict:
        """A row of 24 modules."""
        return await site.row((await site.panel())["id"], 24)

    async def test_names_one_device_or_node_of_the_same_site(self, client, site, row) -> None:
        device = await site.device(row["id"], 0, "isolator")
        grid = await site.node("grid")
        elsewhere = await Builder.new(client, "Elsewhere")
        their_row = await elsewhere.row((await elsewhere.panel())["id"])
        their_device = await elsewhere.device(their_row["id"], 0)
        their_node = await elsewhere.node("grid")
        url = f"/api/sites/{site.site_id}/devices"
        body = {"row_id": row["id"], "position": 1, "kind": "breaker"}

        both = {"supply_device_id": device["id"], "supply_node_id": grid["id"]}
        await refused(
            client.post(url, json=body | both, params=await site.at()), 422, "supply_both"
        )
        for supply in (
            {"supply_device_id": their_device["id"]},
            {"supply_node_id": their_node["id"]},
            {"supply_device_id": 999},
        ):
            await refused(
                client.post(url, json=body | supply, params=await site.at()),
                422,
                "supply_other_site",
            )
            node_body = {"kind": "switch", **supply}
            await refused(
                client.post(
                    f"/api/sites/{site.site_id}/nodes", json=node_body, params=await site.at()
                ),
                422,
                "supply_other_site",
            )
        fed = await site.device(row["id"], 1, supply_node_id=grid["id"])
        assert fed["supply_node_id"] == grid["id"]

    async def test_makes_no_cycle(self, client, site, row) -> None:
        a = await site.device(row["id"], 0, "isolator")
        b = await site.device(row["id"], 1, "rcd", supply_device_id=a["id"])
        switch = await site.node("switch", supply_device_id=b["id"])
        c = await site.device(row["id"], 2, supply_node_id=switch["id"])

        await refused(put_device(client, a, supply_device_id=a["id"]), 422, "supply_cycle")
        await refused(put_device(client, a, supply_device_id=c["id"]), 422, "supply_cycle")
        await refused(put_device(client, a, supply_node_id=switch["id"]), 422, "supply_cycle")
        await refused(
            client.put(
                f"/api/nodes/{switch['id']}",
                json={"kind": "switch", "supply_device_id": c["id"]},
                params=await site.at(),
            ),
            422,
            "supply_cycle",
        )
        grid = await site.node("grid")
        assert (await ok(put_device(client, a, supply_node_id=grid["id"])))[
            "supply_node_id"
        ] == grid["id"]

    async def test_nothing_is_fed_from_a_surge_protector(self, client, site, row) -> None:
        spd = await site.device(row["id"], 0, "spd", span=2)
        breaker = await site.device(row["id"], 2)
        url = f"/api/sites/{site.site_id}/devices"
        body = {
            "row_id": row["id"],
            "position": 3,
            "kind": "breaker",
            "supply_device_id": spd["id"],
        }
        await refused(client.post(url, json=body, params=await site.at()), 422, "supply_is_spd")
        await refused(put_device(client, breaker, supply_device_id=spd["id"]), 422, "supply_is_spd")
        node = {"kind": "switch", "supply_device_id": spd["id"]}
        nodes = f"/api/sites/{site.site_id}/nodes"
        await refused(client.post(nodes, json=node, params=await site.at()), 422, "supply_is_spd")
        # A meter or a terminal block feeds what is behind it.
        for kind in ("meter", "terminal"):
            feeder = await ok(put_device(client, spd, kind=kind))
            fed = await ok(put_device(client, breaker, supply_device_id=feeder["id"]))
            assert fed["supply_device_id"] == spd["id"]
            await ok(put_device(client, fed, supply_device_id=None))

    async def test_a_phase_of_its_own_is_its_supplys(self, client, site, row) -> None:
        rcd = await site.device(row["id"], 0, "rcd", span=2, phase="L2")
        middle = await site.device(row["id"], 2, "breaker", supply_device_id=rcd["id"])
        url = f"/api/sites/{site.site_id}/devices"
        body = {"row_id": row["id"], "kind": "breaker", "supply_device_id": rcd["id"]}
        mismatch = body | {"position": 3, "phase": "L3"}
        await refused(client.post(url, json=mismatch, params=await site.at()), 422, MISMATCH)
        # Through a map, the phase is the supply's once mapped.
        rotated = {"L1": "L2", "L2": "L3", "L3": "L1"}
        crossed = await site.device(row["id"], 3, phase="L1", supply_device_id=rcd["id"],
                                    supply_phase_map=rotated)  # fmt: skip
        await refused(put_device(client, crossed, phase="L2"), 422, MISMATCH)
        # A breaker without a phase takes the RCD's, so what it feeds is held to that too.
        below = await site.device(row["id"], 4, phase="L2", supply_device_id=middle["id"])
        await refused(put_device(client, below, phase="L1"), 422, MISMATCH)
        # Changing the RCD would leave what it feeds on another phase.
        await refused(put_device(client, rcd, phase="L1"), 422, MISMATCH)
        # A supply on all three phases, or on none, takes any.
        await ok(put_device(client, rcd, phase="3-phase", poles=4))
        await ok(put_device(client, below, phase="L1"))
        await ok(put_device(client, crossed, phase="L3"))
        await ok(put_device(client, rcd, phase=None, poles=4))
        isolator = await site.device(row["id"], 6, "isolator")
        await site.device(row["id"], 7, phase="L3", supply_device_id=isolator["id"])

    async def test_a_phase_map_permutes_the_sites_phases(self, client, site, row) -> None:
        feeder = await site.device(row["id"], 0, "isolator", span=4)
        url = f"/api/sites/{site.site_id}/devices"
        body = {
            "row_id": row["id"],
            "position": 4,
            "kind": "isolator",
            "supply_device_id": feeder["id"],
        }
        for phase_map in (
            {"L1": "L1", "L2": "L2"},
            {"L1": "L1", "L2": "L1", "L3": "L3"},
            {"L1": "L1", "L2": "L2", "L3": "L4"},
            {"L1": "L1", "L2": "L2", "L4": "L3"},
            {},
        ):
            body_map = body | {"supply_phase_map": phase_map}
            await refused(
                client.post(url, json=body_map, params=await site.at()), 422, "bad_phase_map"
            )
        unfed = {"row_id": row["id"], "position": 4, "kind": "isolator"}
        crossed = {"L1": "L3", "L2": "L2", "L3": "L1"}
        await refused(
            client.post(url, json=unfed | {"supply_phase_map": crossed}, params=await site.at()),
            422,
            "bad_phase_map",
        )
        made = await ok(
            client.post(url, json=body | {"supply_phase_map": crossed}, params=await site.at()), 201
        )
        assert made["supply_phase_map"] == crossed

    async def test_deleting_a_device_or_node_cuts_what_it_fed(self, client, site, row) -> None:
        grid = await site.node("grid")
        meter = await site.node("meter", supply_node_id=grid["id"])
        main = await site.device(row["id"], 0, "isolator", supply_node_id=meter["id"])
        fed = await site.device(row["id"], 1, supply_device_id=main["id"])
        backup = await site.node("backup_unit", supply_device_id=main["id"])

        await ok(client.delete(f"/api/devices/{main['id']}", params=await site.at()), 204)
        whole = await site.get()
        assert [(d["id"], d["supply_device_id"]) for d in whole["devices"]] == [(fed["id"], None)]
        assert {n["id"]: n["supply_device_id"] for n in whole["nodes"]}[backup["id"]] is None

        await ok(client.delete(f"/api/nodes/{grid['id']}", params=await site.at()), 204)
        whole = await site.get()
        assert [(n["id"], n["supply_node_id"]) for n in whole["nodes"]] == [
            (meter["id"], None),
            (backup["id"], None),
        ]

        await site.undo()
        await site.undo()
        whole = await site.get()
        assert {d["id"]: d["supply_device_id"] for d in whole["devices"]}[fed["id"]] == main["id"]
        assert {n["id"]: n["supply_node_id"] for n in whole["nodes"]}[meter["id"]] == grid["id"]

    async def test_a_node_is_made_changed_and_deleted(self, client, site) -> None:
        grid = await site.node("grid", name="Grid", details="3 × 25 A")
        assert (grid["name"], grid["details"], grid["group"]) == ("Grid", "3 × 25 A", None)
        changed = await ok(
            client.put(
                f"/api/nodes/{grid['id']}",
                json={"kind": "grid", "name": "Mains"},
                params=await site.at(),
            )
        )
        assert changed["name"] == "Mains"
        assert (
            await client.post(
                f"/api/sites/{site.site_id}/nodes", json={"kind": "wind"}, params=await site.at()
            )
        ).status_code == 422
        await refused(
            client.post("/api/sites/99/nodes", json={"kind": "grid"}, params=ANY_REVISION),
            404,
            "not_found",
        )
        await refused(
            client.put("/api/nodes/99", json={"kind": "grid"}, params=ANY_REVISION),
            404,
            "not_found",
        )
        await refused(client.delete("/api/nodes/99", params=ANY_REVISION), 404, "not_found")


async def test_the_site_answers_with_every_derived_value(client, site) -> None:
    """A small house: grid → main switch → backup unit (with an inverter) → an RCD on L3 and an
    RCBO; a sub-panel numbered by module, fed from the backup unit with L1 and L3 crossed."""
    grid = await site.node("grid")
    house = await site.panel("House")
    shed = await site.panel("Shed", numbering="module")
    row = await site.row(house["id"], 12)
    shed_top, shed_row = await site.row(shed["id"], 4), await site.row(shed["id"], 6)
    main = await site.device(
        row["id"], 0, "isolator", span=4, poles=4, name="Main", phase="3-phase",
        supply_node_id=grid["id"],
    )  # fmt: skip
    backup = await site.node("backup_unit", supply_device_id=main["id"])
    inverter = await site.node("inverter", supply_node_id=backup["id"])
    rcd = await site.device(row["id"], 4, "rcd", span=2, phase="L3", supply_node_id=backup["id"])
    lights = await site.device(row["id"], 6, name="Lights", supply_device_id=rcd["id"])
    rcbo = await site.device(
        row["id"], 7, "rcbo", name="Oven", phase="L1", supply_node_id=backup["id"]
    )
    crossed = {"L1": "L3", "L2": "L2", "L3": "L1"}
    feed = await site.device(
        shed_top["id"], 0, "isolator", span=4, poles=4, name="Shed feed", phase="3-phase",
        supply_node_id=backup["id"], supply_phase_map=crossed,
    )  # fmt: skip
    pump = await site.device(
        shed_row["id"], 2, name="Pump", phase="L1", supply_device_id=feed["id"]
    )
    unfed = await site.panel("Garage")
    await site.device((await site.row(unfed["id"]))["id"], 0, "breaker", name="Spare")

    whole = await site.get()
    devices = {d["id"]: d for d in whole["devices"]}

    assert [d["display_label"] for d in whole["devices"]] == [
        "Main",
        "RCD 1",
        "1",
        "2",
        "Shed feed",
        "7",
        "1",
    ]
    expected_lights = {
        "number": "1",
        "protecting_device_id": rcd["id"],
        "group": rcd["id"],
        "group_colour": PALETTE[0],
        "printed_phase": "L3",
        "site_phase": "L3",
        "backed_up": True,
        "second_source": False,
        "protects": [],
    }
    assert {key: devices[lights["id"]][key] for key in expected_lights} == expected_lights
    assert devices[rcd["id"]]["protects"] == [lights["id"]]
    assert (devices[rcbo["id"]]["group"], devices[rcbo["id"]]["protecting_device_id"]) == (
        rcbo["id"],
        rcbo["id"],
    )
    assert (devices[pump["id"]]["number"], devices[pump["id"]]["site_phase"]) == ("7", "L3")
    assert devices[main["id"]]["group"] is None and devices[main["id"]]["group_colour"] is None
    # The inverter feeds back through the backup unit and the main switch to the grid
    # connection; what the backup unit supplies is isolated by its own feed.
    assert devices[main["id"]]["second_source"] is True
    assert [p["needs_warning"] for p in whole["panels"]] == [True, False, False]
    assert [p["warning_sources"] for p in whole["panels"]] == [[inverter["id"]], [], []]
    assert [p["backed_up"] for p in whole["panels"]] == [True, True, False]
    assert [p["backup_sourced"] for p in whole["panels"]] == [True, False, False]
    nodes = {n["id"]: n for n in whole["nodes"]}
    assert (nodes[backup["id"]]["backed_up"], nodes[backup["id"]]["second_source"]) == (False, True)
    assert nodes[grid["id"]]["second_source"] is False


async def test_a_panels_backed_up_and_warning_are_answered_apart(site) -> None:
    """Grid → a backup unit with no source in it → the house; grid → the workshop, with a
    generator connected into its breaker."""
    grid = await site.node("grid")
    backup = await site.node("backup_unit", supply_node_id=grid["id"])
    house, workshop = await site.panel("House"), await site.panel("Workshop")
    await site.device((await site.row(house["id"]))["id"], 0, supply_node_id=backup["id"])
    welder = await site.device((await site.row(workshop["id"]))["id"], 0, supply_node_id=grid["id"])
    await site.node("generator", supply_device_id=welder["id"])

    panels = (await site.get())["panels"]

    assert [(p["backed_up"], p["needs_warning"]) for p in panels] == [(True, False), (False, True)]
    assert [p["backup_sourced"] for p in panels] == [False, False]


async def test_the_site_answers_with_each_cupboards_warning(site) -> None:
    """Two enclosures in the meter cupboard: the main switch → a backup unit with an inverter
    and a battery in it → the house switch → the studio's feed; the studio, a cupboard of its
    own between them, fed from that."""
    grid = await site.node("grid")
    meter_a = await site.panel("Meter A", cupboard="Meter cupboard")
    studio = await site.panel("Studio")
    meter_b = await site.panel("Meter B", cupboard="Meter cupboard")
    main = await site.device(
        (await site.row(meter_a["id"]))["id"], 0, "isolator", span=4, supply_node_id=grid["id"]
    )
    backup = await site.node("backup_unit", supply_device_id=main["id"])
    inverter = await site.node("inverter", supply_node_id=backup["id"])
    battery = await site.node("battery", supply_node_id=backup["id"])
    row = await site.row(meter_b["id"])
    house = await site.device(row["id"], 0, "isolator", span=4, supply_node_id=backup["id"])
    feed = await site.device(row["id"], 4, supply_device_id=house["id"])
    await site.device((await site.row(studio["id"]))["id"], 0, supply_device_id=feed["id"])

    whole = await site.get()

    keys = ("name", "panel_ids", "needs_warning", "warning_sources", "backup_sourced")
    assert [{key: cupboard[key] for key in keys} for cupboard in whole["cupboards"]] == [
        {
            "name": "Meter cupboard",
            "panel_ids": [meter_a["id"], meter_b["id"]],
            "needs_warning": True,
            "warning_sources": [inverter["id"], battery["id"]],
            "backup_sourced": True,
        },
        {
            "name": "Studio",
            "panel_ids": [studio["id"]],
            "needs_warning": False,
            "warning_sources": [],
            "backup_sourced": False,
        },
    ]


async def test_numbers_and_switches_given_as_text_are_refused(client, site) -> None:
    panel = await site.panel()
    row = await site.row(panel["id"])
    device = await site.device(row["id"], 0)
    sites, rows, devices = f"/api/sites/{site.site_id}", f"/api/rows/{row['id']}", "/api/devices"
    cupboard = f"/api/cupboards/{panel['cupboard_id']}"
    placed = {"row_id": row["id"], "kind": "breaker", "position": 1}
    supplied = placed | {"supply_device_id": str(device["id"])}
    template = {"name": "T", "page_width_mm": 100, "page_height_mm": 100}
    template |= {"label_width_mm": 50, "label_height_mm": 50, "columns": "2", "rows": 2}
    for method, path, body, loc in (
        ("POST", f"/api/panels/{panel['id']}/rows", {"modules": "12"}, ["modules"]),
        ("PUT", rows, {"modules": 12.0}, ["modules"]),
        ("PUT", rows, {"modules": True}, ["modules"]),
        ("PUT", rows, {"modules": 12, "print": "true"}, ["print"]),
        ("PUT", rows, {"modules": 12, "print": 1}, ["print"]),
        ("POST", f"{sites}/panels", {"name": "P", "module_width_mm": "17.5"}, ["module_width_mm"]),
        ("POST", f"{sites}/devices", placed | {"position": "1"}, ["position"]),
        ("PUT", f"{devices}/{device['id']}", placed | {"spd_signalling": 0}, ["spd_signalling"]),
        ("PUT", f"{devices}/{device['id']}", supplied, ["supply_device_id"]),
        ("PUT", f"{cupboard}/panels/order", {"ids": [str(panel["id"])]}, ["ids", 0]),
        ("PUT", sites, {"name": "S", "revision": "3"}, ["revision"]),
        ("PUT", sites, {"name": "S", "show_phase": "no", "revision": 3}, ["show_phase"]),
        ("POST", "/api/templates", template, ["columns"]),
    ):  # fmt: skip
        response = await client.request(method, path, json=body, params=await site.at())
        assert response.status_code == 422, (method, path, body)
        assert [e["loc"] for e in response.json()["detail"]] == [["body", *loc]], (path, body)
    # A whole number is a number of millimetres too.
    made = await ok(
        client.post(
            f"{sites}/panels", json={"name": "P", "module_width_mm": 18}, params=await site.at()
        ),
        201,
    )
    assert made["module_width_mm"] == 18.0


async def test_numbers_past_the_databases_range_are_refused(client, site) -> None:
    huge = 10**30
    panel = await site.panel()
    row = await site.row(panel["id"])
    device = await site.device(row["id"], 0)
    template = {"name": "S", "default_template_id": huge}
    placed = {"row_id": row["id"], "kind": "breaker", "position": huge}
    devices, nodes = f"/api/sites/{site.site_id}/devices", f"/api/sites/{site.site_id}/nodes"
    elsewhere = placed | {"position": 1, "row_id": huge}
    fed = placed | {"position": 0, "supply_device_id": huge}
    for method, path, body, field in (
        ("POST", f"/api/sites/{site.site_id}/panels", {"name": "P", "position": huge}, "position"),
        ("PUT", f"/api/panels/{panel['id']}", {"name": "P", "position": 2**63}, "position"),
        ("POST", f"/api/panels/{panel['id']}/rows", {"modules": 3, "position": huge}, "position"),
        ("PUT", f"/api/rows/{row['id']}", {"modules": 12, "position": huge}, "position"),
        ("POST", "/api/sites", template, "default_template_id"),
        ("PUT", f"/api/sites/{site.site_id}", template | {"revision": 1}, "default_template_id"),
        ("POST", f"/api/sites/{site.site_id}/devices", placed, "position"),
        ("PUT", f"/api/devices/{device['id']}", placed | {"position": 2**31}, "position"),
        ("POST", devices, elsewhere, "row_id"),
        ("PUT", f"/api/devices/{device['id']}", fed, "supply_device_id"),
        ("POST", nodes, {"kind": "grid", "supply_node_id": 2**31}, "supply_node_id"),
        ("PUT", f"/api/sites/{site.site_id}", {"name": "S", "revision": huge}, "revision"),
    ):  # fmt: skip
        response = await client.request(method, path, json=body, params=await site.at())
        assert response.status_code == 422, (method, path)
        assert [e["loc"] for e in response.json()["detail"]] == [["body", field]], (method, path)
    response = await client.delete(f"/api/panels/{panel['id']}", params={"revision": huge})
    assert response.status_code == 422
    assert [e["loc"] for e in response.json()["detail"]] == [["query", "revision"]]
    response = await client.get(f"/api/sites/{site.site_id}/changes", params={"before": huge})
    assert response.status_code == 422
    assert [e["loc"] for e in response.json()["detail"]] == [["query", "before"]]


async def test_a_site_holds_as_many_devices_and_nodes_as_a_site_can(
    client, site, monkeypatch
) -> None:
    monkeypatch.setattr(validation, "MAX_DEVICES", 2)
    monkeypatch.setattr(validation, "MAX_NODES", 1)
    row = await site.row((await site.panel())["id"])
    first = await site.device(row["id"], 0)
    await site.device(row["id"], 1)
    await site.node("grid")
    body = {"row_id": row["id"], "position": 2, "kind": "breaker"}
    devices, nodes = f"/api/sites/{site.site_id}/devices", f"/api/sites/{site.site_id}/nodes"
    full = await site.at()
    # The revision is checked before the room: a full site written from an outdated copy is
    # refused for being outdated.
    await refused(client.post(devices, json=body, params=ANY_REVISION), 409, "site_changed")
    await refused(client.post(devices, json=body, params=full), 422, "too_many_devices")
    await refused(client.post(nodes, json={"kind": "meter"}, params=full), 422, "too_many_nodes")
    # A full site still takes changes to what it holds.
    assert (await ok(put_device(client, first, name="Lamp")))["name"] == "Lamp"
    await ok(client.delete(f"/api/devices/{first['id']}", params=await site.at()), 204)
    await ok(client.post(devices, json=body, params=await site.at()), 201)


async def test_an_rcd_added_left_of_the_others_takes_the_first_colour(client, site) -> None:
    row = await site.row((await site.panel())["id"], 18)
    rcds = [(await site.device(row["id"], p, "rcd", span=2))["id"] for p in (4, 8, 12)]
    rcds.insert(0, (await site.device(row["id"], 0, "rcd", span=2))["id"])

    colours = {d["id"]: d["group_colour"] for d in (await site.get())["devices"]}
    assert [colours[i] for i in rcds] == list(PALETTE[:4])


async def test_an_empty_phase_map_or_snapshot_is_stored_as_null(client, site, app) -> None:
    row = await site.row((await site.panel())["id"])
    await site.device(row["id"], 0)

    async with app.state.services.sessionmaker() as db:
        unmapped = select(func.count()).where(Device.supply_phase_map.is_(None))
        assert await db.scalar(unmapped) == 1
        # The site, the panel's cupboard, the panel, its row and the device.
        assert await db.scalar(select(func.count()).where(Change.before.is_(None))) == 5


async def test_a_site_holds_as_many_panels_and_a_panel_as_many_rows_as_they_can(
    client, site, monkeypatch
) -> None:
    monkeypatch.setattr(validation, "MAX_PANELS", 2)
    monkeypatch.setattr(validation, "MAX_ROWS", 1)
    first = await site.panel()
    await site.row(first["id"])
    second = await site.panel()
    full = await site.at()
    panels = f"/api/sites/{site.site_id}/panels"
    await refused(client.post(panels, json={"name": "P"}, params=full), 422, "too_many_panels")
    rows = f"/api/panels/{first['id']}/rows"
    await refused(client.post(rows, json={"modules": 12}, params=full), 422, "too_many_rows")
    # Each panel counts its own rows.
    await site.row(second["id"])


async def test_a_site_at_every_limit_exports(client, user) -> None:
    panels = [{"name": f"P{p}"} for p in range(validation.MAX_PANELS)]
    panels[0]["rows"] = [{"modules": 1}] * validation.MAX_ROWS
    cupboards = [{"name": "C", "panels": panels}]
    document = {"format": "fusebox-site", "version": 2, "site": {"name": "Big"}}
    document["cupboards"] = cupboards
    imported = await ok(client.post("/api/sites/import", json=document), 201)
    exported = await ok(client.get(f"/api/sites/{imported['site']['id']}/export"))
    assert len(exported["cupboards"][0]["panels"]) == validation.MAX_PANELS
    assert len(exported["cupboards"][0]["panels"][0]["rows"]) == validation.MAX_ROWS
