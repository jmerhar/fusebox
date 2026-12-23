"""Sites, their history and undo, through the API."""

import re

import httpx
from conftest import PASSWORD
from helpers import ANY_REVISION, Builder, ok, refused
from jigkit.auth import hash_password
from jigkit.web.access import route_templates

from fusebox.models import Change, Site, User


class TestSites:
    async def test_a_site_is_made_listed_changed_and_deleted(self, client, user) -> None:
        made = await ok(client.post("/api/sites", json={"name": " Farm "}), 201)
        assert made["name"] == "Farm"
        assert made["phase_names"] == ["L1", "L2", "L3"]
        assert (made["show_details"], made["show_phase"], made["show_rating"]) == (True,) * 3
        # The seeded Avery L7168, the template with the lowest id.
        assert made["default_template_id"] == 1
        await ok(client.post("/api/sites", json={"name": "Barn"}), 201)

        assert [s["name"] for s in await ok(client.get("/api/sites"))] == ["Barn", "Farm"]
        changed = await ok(
            client.put(
                f"/api/sites/{made['id']}",
                json={
                    "name": "Farmhouse",
                    "show_phase": False,
                    "default_template_id": 1,
                    "revision": made["revision"],
                },
            )
        )
        assert (changed["name"], changed["show_phase"], changed["default_template_id"]) == (
            "Farmhouse",
            False,
            1,
        )

        await ok(client.delete(f"/api/sites/{made['id']}"), 204)
        assert [s["name"] for s in await ok(client.get("/api/sites"))] == ["Barn"]
        await refused(client.get(f"/api/sites/{made['id']}"), 404, "not_found")
        await refused(client.delete(f"/api/sites/{made['id']}"), 404, "not_found")

    async def test_deleting_a_site_takes_everything_in_it(self, client, user, app) -> None:
        site = await Builder.new(client)
        row = await site.row((await site.panel())["id"])
        rcd = await site.device(row["id"], 0, "rcd", span=2)
        await site.device(row["id"], 2, supply_device_id=rcd["id"])
        await site.node("grid")

        await ok(client.delete(f"/api/sites/{site.site_id}"), 204)

        async with app.state.services.sessionmaker() as db:
            for table in ("panel", "row", "device", "node", "change", "site"):
                count = (await db.execute(Site.metadata.tables[table].select())).all()
                assert count == [], table

    async def test_a_name_and_three_distinct_phase_names_are_needed(self, client, user) -> None:
        for body in (
            {"name": "  "},
            {"name": "x", "phase_names": ["L1", "L2"]},
            {"name": "x", "phase_names": ["L1", "", "L3"]},
        ):
            assert (await client.post("/api/sites", json=body)).status_code == 422, body
        for names in (
            ["L1", "L1", "L3"],
            ["L1", "3-phase", "L3"],
            ["R", " R ", "T"],
            ["a", "A", "B"],
            ["L1", "3-Phase", "L3"],
        ):
            body = {"name": "x", "phase_names": names}
            await refused(client.post("/api/sites", json=body), 422, "bad_phase_names")

    async def test_the_printer_nudge(self, client, user) -> None:
        site = await Builder.new(client)
        made = await site.get()
        assert (made["nudge_x_mm"], made["nudge_y_mm"]) == (0, 0)

        changed = await ok(site.put(name="Test house", nudge_x_mm=-1.5, nudge_y_mm=2))
        assert (changed["nudge_x_mm"], changed["nudge_y_mm"]) == (-1.5, 2)
        await site.undo()
        assert (await site.get())["nudge_x_mm"] == 0

        for wrong in ({"nudge_x_mm": 20.5}, {"nudge_y_mm": -20.5}):
            assert (await site.put(name="Test house", **wrong)).status_code == 422, wrong
        for nudge in ({"nudge_x_mm": 20}, {"nudge_y_mm": -20}):
            await ok(site.put(name="Test house", **nudge))

    async def test_the_template_must_exist(self, client, user) -> None:
        body = {"name": "x", "default_template_id": 99}
        await refused(client.post("/api/sites", json=body), 422, "template_not_found")
        site = await Builder.new(client)
        await refused(site.put(**body), 422, "template_not_found")

    async def test_renaming_phases_renames_them_everywhere(self, client, user) -> None:
        site = await Builder.new(client)
        row = await site.row((await site.panel())["id"])
        feeder = await site.device(row["id"], 0, "isolator", span=4, poles=4, phase="3-phase")
        crossed = {"L1": "L3", "L2": "L2", "L3": "L1"}
        breaker = await site.device(
            row["id"], 4, phase="L1", supply_device_id=feeder["id"], supply_phase_map=crossed
        )
        grid = await site.node("grid")
        switch = await site.node("switch", supply_node_id=grid["id"], supply_phase_map=crossed)

        body = {"name": "Test house", "phase_names": ["R", "S", "T"]}
        await ok(site.put(**body))

        whole = await site.get()
        by_id = {d["id"]: d for d in whole["devices"]}
        assert by_id[breaker["id"]]["phase"] == "R"
        assert by_id[breaker["id"]]["supply_phase_map"] == {"R": "T", "S": "S", "T": "R"}
        assert by_id[breaker["id"]]["site_phase"] == "T"
        assert by_id[feeder["id"]]["phase"] == "3-phase"
        node = next(n for n in whole["nodes"] if n["id"] == switch["id"])
        assert node["supply_phase_map"] == {"R": "T", "S": "S", "T": "R"}

        # One undo puts the names, the device and the node back together.
        await site.undo()
        whole = await site.get()
        assert whole["phase_names"] == ["L1", "L2", "L3"]
        assert next(d for d in whole["devices"] if d["id"] == breaker["id"])["phase"] == "L1"
        assert next(n for n in whole["nodes"] if n["id"] == switch["id"])["supply_phase_map"] == (
            crossed
        )

    async def test_the_list_shows_when_a_site_last_changed(self, client, user) -> None:
        site = await Builder.new(client)
        first = (await ok(client.get("/api/sites")))[0]["updated_at"]
        await site.panel()
        assert (await ok(client.get("/api/sites")))[0]["updated_at"] > first


class TestRevision:
    async def test_every_batch_of_changes_to_a_site_counts(self, client, user) -> None:
        site = await Builder.new(client)
        assert (await site.get())["revision"] == 1
        panel = await site.panel("Hall")
        assert (await site.get())["revision"] == 2
        await ok(
            client.put(f"/api/panels/{panel['id']}", json={"name": "Hall"}, params=await site.at())
        )
        assert (await site.get())["revision"] == 2
        await site.undo()
        assert (await ok(client.get("/api/sites")))[0]["revision"] == 3
        assert (await ok(site.put(name="Barn")))["revision"] == 4
        assert (await ok(site.put(name="Barn")))["revision"] == 4
        # Deleting a panel with a row and a device on it is three changes in one batch.
        row = await site.row((await site.panel("Loft"))["id"])
        await site.device(row["id"], 0)
        await ok(client.delete(f"/api/panels/{row['panel_id']}", params=await site.at()), 204)
        assert (await site.get())["revision"] == 8

    async def test_a_put_from_an_older_revision_is_refused(self, client, user) -> None:
        site = await Builder.new(client)
        read = await site.get()
        await site.panel()
        url = f"/api/sites/{site.site_id}"

        stale = {"name": "Barn", "phase_names": ["R", "S", "T"], "revision": read["revision"]}
        await refused(client.put(url, json=stale), 409, "site_changed")
        assert (await client.put(url, json={"name": "Barn"})).status_code == 422
        whole = await site.get()
        assert (whole["name"], whole["phase_names"]) == ("Test house", ["L1", "L2", "L3"])

    async def test_a_write_to_a_sites_records_from_an_older_revision_is_refused(
        self, app, client, user
    ) -> None:
        site = await Builder.new(client)
        hall, loft = await site.panel("Hall", "Main"), await site.panel("Loft", "Main")
        cupboard = site.cupboards["Main"]
        sticker = await site.sticker(cupboard["id"], title="Warning")
        row = await site.row(hall["id"])
        device = await site.device(row["id"], 0)
        node = await site.node("grid")
        stale = await site.at()
        await site.row(loft["id"])
        before, history = await site.get(), await site.changes()
        sites, panel = f"/api/sites/{site.site_id}", f"/api/panels/{hall['id']}"
        main, label = f"/api/cupboards/{cupboard['id']}", f"/api/stickers/{sticker['id']}"
        cupboards, stickers = {"ids": [cupboard["id"]]}, {"ids": [sticker["id"]]}
        breaker = {"row_id": row["id"], "position": 4, "kind": "breaker"}
        panels, rows = {"ids": [loft["id"], hall["id"]]}, {"ids": [row["id"]]}
        mains = {"kind": "grid", "name": "Mains"}
        writes = [
            ("POST", "/api/sites/{site_id}/cupboards", f"{sites}/cupboards", {"name": "Shed"}),
            ("PUT", "/api/sites/{site_id}/cupboards/order", f"{sites}/cupboards/order", cupboards),
            ("PUT", "/api/cupboards/{cupboard_id}", main, {"name": "Meter cupboard"}),
            ("DELETE", "/api/cupboards/{cupboard_id}", main, None),
            ("POST", "/api/cupboards/{cupboard_id}/stickers", f"{main}/stickers", {"title": "W"}),
            ("PUT", "/api/cupboards/{cupboard_id}/stickers/order", f"{main}/stickers/order",
             stickers),
            ("PUT", "/api/stickers/{sticker_id}", label, {"title": "Waarschuwing"}),
            ("DELETE", "/api/stickers/{sticker_id}", label, None),
            ("POST", "/api/sites/{site_id}/panels", f"{sites}/panels", {"name": "Shed"}),
            ("PUT", "/api/panels/{panel_id}", panel, {"name": "Hallway"}),
            ("DELETE", "/api/panels/{panel_id}", panel, None),
            ("PUT", "/api/cupboards/{cupboard_id}/panels/order", f"{main}/panels/order", panels),
            ("POST", "/api/panels/{panel_id}/rows", f"{panel}/rows", {"modules": 4}),
            ("PUT", "/api/rows/{row_id}", f"/api/rows/{row['id']}", {"modules": 14}),
            ("DELETE", "/api/rows/{row_id}", f"/api/rows/{row['id']}", None),
            ("PUT", "/api/panels/{panel_id}/rows/order", f"{panel}/rows/order", rows),
            ("POST", "/api/sites/{site_id}/devices", f"{sites}/devices", breaker),
            ("PUT", "/api/devices/{device_id}", f"/api/devices/{device['id']}", breaker),
            ("DELETE", "/api/devices/{device_id}", f"/api/devices/{device['id']}", None),
            ("POST", "/api/sites/{site_id}/nodes", f"{sites}/nodes", {"kind": "meter"}),
            ("PUT", "/api/nodes/{node_id}", f"/api/nodes/{node['id']}", mains),
            ("DELETE", "/api/nodes/{node_id}", f"/api/nodes/{node['id']}", None),
            ("POST", "/api/sites/{site_id}/undo", f"{sites}/undo", None),
            ("POST", "/api/sites/{site_id}/redo", f"{sites}/redo", None),
        ]  # fmt: skip
        for method, _, path, body in writes:
            await refused(
                client.request(method, path, json=body, params=stale), 409, "site_changed"
            )
        assert (await site.get(), await site.changes()) == (before, history)

        # Every write to a site's records is among them: every one under a site, undo and redo
        # included, and every write to a cupboard, sticker, panel, row, device or node.
        records = re.compile(
            r"^/api/(sites/\{site_id\}/|cupboards/|stickers/|panels/|rows/|devices/|nodes/)"
        )
        routes = {
            (m, path) for m, path in route_templates(app) if m != "GET" and records.match(path)
        }
        assert routes == {(method, template) for method, template, _, _ in writes}

    async def test_a_revision_ahead_of_the_sites_is_refused(self, client, user) -> None:
        site = await Builder.new(client)
        ahead = {"revision": (await site.at())["revision"] + 1}
        url = f"/api/sites/{site.site_id}/panels"
        await refused(client.post(url, json={"name": "P"}, params=ahead), 409, "site_changed")
        body = {"name": "Barn", **ahead}
        await refused(client.put(f"/api/sites/{site.site_id}", json=body), 409, "site_changed")

    async def test_undoing_a_site_change_does_not_wind_the_revision_back(self, client, user):
        site = await Builder.new(client)
        await ok(site.put(name="Barn", phase_names=["R", "S", "T"]))
        await site.undo()

        whole = await site.get()
        assert (whole["phase_names"], whole["revision"]) == (["L1", "L2", "L3"], 3)
        stale = {"name": "Barn", "phase_names": ["R", "S", "T"], "revision": 2}
        await refused(client.put(f"/api/sites/{site.site_id}", json=stale), 409, "site_changed")
        assert all("revision" not in (c["after"] or {}) for c in await site.changes())


class TestHistory:
    async def test_every_change_is_recorded_with_who_made_it(self, client, user) -> None:
        site = await Builder.new(client)
        panel = await site.panel("Hall")
        await ok(
            client.put(
                f"/api/panels/{panel['id']}", json={"name": "Hallway"}, params=await site.at()
            )
        )
        await ok(client.delete(f"/api/panels/{panel['id']}", params=await site.at()), 204)

        changes = await site.changes()
        assert [(c["entity"], c["action"]) for c in changes] == [
            ("panel", "delete"),
            ("panel", "update"),
            ("panel", "create"),
            ("cupboard", "create"),
            ("site", "create"),
        ]
        assert {c["user_name"] for c in changes} == {"Ana"}
        update = changes[1]
        assert (update["before"]["name"], update["after"]["name"]) == ("Hall", "Hallway")
        assert changes[0]["after"] is None and changes[2]["before"] is None
        assert "created_at" not in changes[-1]["after"]

    async def test_a_change_that_changes_nothing_is_not_recorded(self, client, user) -> None:
        site = await Builder.new(client)
        panel = await site.panel("Hall")
        changed = (await ok(client.get("/api/sites")))[0]["updated_at"]
        await ok(
            client.put(f"/api/panels/{panel['id']}", json={"name": "Hall"}, params=await site.at())
        )

        # The site, the panel's cupboard and the panel.
        assert len(await site.changes()) == 3
        assert (await ok(client.get("/api/sites")))[0]["updated_at"] == changed

    async def test_changes_come_a_page_at_a_time(self, client, user) -> None:
        site = await Builder.new(client)
        for name in "ABCDE":
            await site.panel(name, "Main")
        url = f"/api/sites/{site.site_id}/changes"

        first = await ok(client.get(url, params={"limit": 2}))
        second = await ok(client.get(url, params={"limit": 2, "before": first[-1]["id"]}))
        rest = await ok(client.get(url, params={"before": second[-1]["id"]}))

        names = [c["after"]["name"] for c in first + second + rest]
        assert names == ["E", "D", "C", "B", "A", "Main", "Test house"]
        await refused(client.get("/api/sites/99/changes"), 404, "not_found")

    async def test_a_deleted_user_leaves_their_changes_unattributed(self, client, user, app):
        site = await Builder.new(client)
        async with app.state.services.sessionmaker.begin() as db:
            await db.delete(await db.get(User, user["id"]))

        async with app.state.services.sessionmaker() as db:
            change = (await db.execute(Change.__table__.select())).one()
        assert (change.site_id, change.user_id) == (site.site_id, None)


class TestRedo:
    async def test_brings_back_what_was_undone_last_in_the_order_it_was_made(self, client, user):
        site = await Builder.new(client)
        panel = await site.panel()
        row = await site.row(panel["id"])
        device = await site.device(row["id"], 0, name="Kitchen")
        url = f"/api/devices/{device['id']}"
        kept = ("row_id", "position", "span", "kind", "poles")
        body = {**{k: device[k] for k in kept}, "name": "Cooker"}
        await ok(client.put(url, params=await site.at(), json=body))
        await ok(client.delete(url, params=await site.at()), 204)
        preview = f"/api/sites/{site.site_id}/redo"
        assert await ok(client.get(preview)) == []

        await site.undo()  # the deletion
        await site.undo()  # the rename
        assert (await site.get())["devices"][0]["name"] == "Kitchen"
        # The rename was undone last, so it comes back first.
        coming = await ok(client.get(preview))
        assert [(c["entity"], c["action"], c["user_name"]) for c in coming] == [
            ("device", "update", "Ana")
        ]
        revision = (await site.get())["revision"]
        redone = await site.redo()
        assert [(c["action"], c["undone"]) for c in redone] == [("update", False)]
        assert (await site.get())["devices"][0]["name"] == "Cooker"
        assert (await site.get())["revision"] == revision + 1
        await site.redo()
        assert (await site.get())["devices"] == []
        assert await ok(client.get(preview)) == []
        await site.redo(409)
        assert [c["undone"] for c in await site.changes()][:2] == [False, False]

    async def test_brings_back_a_creation_and_a_batch_in_order(self, client, user):
        site = await Builder.new(client)
        panel = await site.panel()  # its cupboard and itself, in one batch
        await site.undo()
        assert (await site.get())["panels"] == []
        await site.redo()
        whole = await site.get()
        assert [p["id"] for p in whole["panels"]] == [panel["id"]]
        assert whole["cupboards"][0]["panel_ids"] == [panel["id"]]

    async def test_a_change_made_since_the_undo_ends_redo(self, client, user):
        site = await Builder.new(client)
        await site.panel("A")
        await site.undo()
        await site.panel("C")
        await site.redo(409)
        # C undone too: the A undone before C was made is still past bringing back.
        await site.undo()
        coming = await ok(client.get(f"/api/sites/{site.site_id}/redo"))
        assert {c["after"]["name"] for c in coming} == {"C"}
        await site.redo()
        await site.redo(409)
        assert [p["name"] for p in (await site.get())["panels"]] == ["C"]

    async def test_redo_carries_the_revision_it_read(self, client, user):
        site = await Builder.new(client)
        await site.panel()
        await site.undo()
        url = f"/api/sites/{site.site_id}/redo"
        stale = {"revision": (await site.get())["revision"] - 1}
        await refused(client.post(url, params=stale), 409, "site_changed")
        await refused(client.post("/api/sites/99/redo", params=ANY_REVISION), 404, "not_found")
        await refused(client.get("/api/sites/99/redo"), 404, "not_found")


class TestUndo:
    async def test_undoes_a_create_an_update_and_a_delete(self, client, user) -> None:
        site = await Builder.new(client)
        row = await site.row((await site.panel())["id"])
        device = await site.device(row["id"], 0, name="Kitchen")
        url = f"/api/devices/{device['id']}"
        body = {"row_id": row["id"], "position": 3, "kind": "breaker"}
        await ok(client.put(url, json=body, params=await site.at()))
        await ok(client.delete(url, params=await site.at()), 204)
        assert (await site.get())["devices"] == []

        undone = await site.undo()
        assert [(c["entity"], c["action"], c["undone"]) for c in undone] == [
            ("device", "delete", True)
        ]
        assert [c["user_name"] for c in undone] == ["Ana"]
        restored = (await site.get())["devices"]
        assert [(d["id"], d["position"], d["name"]) for d in restored] == [(device["id"], 3, "")]

        await site.undo()
        restored = (await site.get())["devices"]
        assert [(d["id"], d["position"], d["name"]) for d in restored] == [
            (device["id"], 0, "Kitchen")
        ]

        await site.undo()
        assert (await site.get())["devices"] == []
        changes = await site.changes()
        assert [c["undone"] for c in changes] == [True, True, True, False, False, False, False]

    async def test_stops_at_the_sites_creation(self, client, user) -> None:
        site = await Builder.new(client)
        await site.panel()
        await site.undo()

        await refused(
            site.client.post(f"/api/sites/{site.site_id}/undo", params=await site.at()),
            409,
            "nothing_to_undo",
        )
        assert (await site.get())["name"] == "Test house"
        await refused(client.post("/api/sites/99/undo", params=ANY_REVISION), 404, "not_found")

    async def test_a_site_without_any_history_has_nothing_to_undo(self, client, user, app):
        async with app.state.services.sessionmaker.begin() as db:
            site = Site(name="Unrecorded")
            db.add(site)
        url = f"/api/sites/{site.id}/undo"
        await refused(client.post(url, params={"revision": site.revision}), 409, "nothing_to_undo")

    async def test_says_what_undo_would_revert_next(self, client, user) -> None:
        site = await Builder.new(client)
        url = f"/api/sites/{site.site_id}/undo"
        assert await ok(client.get(url)) == []
        panel = await site.panel()
        await site.row(panel["id"])

        coming = await ok(client.get(url))
        assert [(c["entity"], c["action"], c["user_name"]) for c in coming] == [
            ("row", "create", "Ana")
        ]
        await site.undo()
        coming = await ok(client.get(url, params={"limit": 1}))
        assert [(c["entity"], c["action"], c["undone"]) for c in coming] == [
            ("panel", "create", False)
        ]
        await site.undo()
        assert await ok(client.get(url)) == []
        await refused(client.get("/api/sites/99/undo"), 404, "not_found")

    async def test_undoes_a_site_update(self, client, user) -> None:
        site = await Builder.new(client)
        await ok(site.put(name="Renamed"))

        await site.undo()
        assert (await site.get())["name"] == "Test house"

    async def test_a_template_deleted_since_is_left_unset(self, client, user) -> None:
        template = await ok(client.post("/api/templates", json=SMALL_SHEET), 201)
        site = await Builder.new(client, default_template_id=template["id"])
        await ok(site.put(name="Renamed"))
        await ok(client.delete(f"/api/templates/{template['id']}"), 204)

        await site.undo()
        whole = await site.get()
        assert (whole["name"], whole["default_template_id"]) == ("Test house", None)

    async def test_a_new_change_after_an_undo_is_undone_first(self, client, user) -> None:
        site = await Builder.new(client)
        await site.panel("A")
        await site.panel("B")
        await site.undo()
        await site.panel("C")

        await site.undo()
        assert [p["name"] for p in (await site.get())["panels"]] == ["A"]
        await site.undo()
        assert (await site.get())["panels"] == []


#: A sheet of four labels.
SMALL_SHEET = {
    "name": "Four up",
    "page_width_mm": 100,
    "page_height_mm": 100,
    "label_width_mm": 50,
    "label_height_mm": 50,
    "columns": 2,
    "rows": 2,
}


async def test_sites_are_shared_by_everyone(client: httpx.AsyncClient, user, app, new_client):
    site = await Builder.new(client)
    async with app.state.services.sessionmaker.begin() as db:
        db.add(User(name="Bea", login="bea", password_hash=hash_password(PASSWORD)))
    async with new_client() as bea:
        await ok(bea.post("/api/auth/login", json={"login": "bea", "password": PASSWORD}))
        await ok(site.put(bea, name="Ours"))
        assert [s["name"] for s in await ok(bea.get("/api/sites"))] == ["Ours"]
    assert [c["user_name"] for c in await site.changes()] == ["Bea", "Ana"]


async def test_names_are_counted_without_the_spaces_around_them(client, user) -> None:
    padded = " " + "a" * 200 + " "
    assert (await ok(client.post("/api/sites", json={"name": padded}), 201))["name"] == "a" * 200
    site = await Builder.new(client)
    panel = await site.panel(" " + "p" * 100 + " ")
    assert panel["name"] == "p" * 100
    sticker = await site.sticker(panel["cupboard_id"], title=" " + "t" * 100 + " ")
    assert sticker["title"] == "t" * 100
    for blank in ("", "   "):
        assert (await client.post("/api/sites", json={"name": blank})).status_code == 422


async def test_a_field_a_body_does_not_have_is_refused(client, user) -> None:
    response = await client.post("/api/sites", json={"name": "S", "colour": "red"})
    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert (error["type"], error["loc"]) == ("extra_forbidden", ["body", "colour"])
    response = await client.put("/api/account", json={"name": "Ana", "admin": True})
    assert response.status_code == 422
