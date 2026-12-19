"""A whole site exported as a document and imported as a new one: the round trip, the one batch
an import is recorded as, and every way a document is refused without leaving anything behind."""

import copy

import pytest
from helpers import Builder, ok
from pydantic import BaseModel
from sqlalchemy import func, inspect, select

from fusebox.api.document import (
    CupboardDocument,
    DeviceDocument,
    NodeDocument,
    PanelDocument,
    RowDocument,
    SiteSettingsDocument,
    TemplateDocument,
)
from fusebox.api.schemas import StickerFields
from fusebox.models import (
    Change,
    Cupboard,
    Device,
    Node,
    Panel,
    Row,
    Site,
    StickerTemplate,
    WarningSticker,
)
from fusebox.validation import MAX_DEVICES, MAX_PANELS

#: A template no test server has until an import brings it.
POSTCARD = {
    "name": "Postcards",
    "page_width_mm": 148.0,
    "page_height_mm": 105.0,
    "label_width_mm": 70.0,
    "label_height_mm": 50.0,
    "columns": 2,
    "rows": 2,
    "margin_left_mm": 3.0,
    "margin_top_mm": 2.0,
    "gap_x_mm": 2.0,
    "gap_y_mm": 1.0,
}
#: A rotation of the phases, which is not its own inverse.
ROTATION = {"R": "S", "S": "T", "T": "R"}


@pytest.fixture
async def rich(client, user) -> Builder:
    """A made-up site using every part of the model: renamed phases, both numbering schemes, a
    feed between panels with its phases crossed, RCDs with and without their own colour, an
    RCBO, a surge protector, label overrides, and supply equipment with sources behind a
    backup unit."""
    site = await Builder.new(
        client,
        "Lakeside cabin",
        phase_names=["R", "S", "T"],
        show_details=False,
        show_rating=False,
        default_template_id=1,
        nudge_x_mm=-1.5,
        nudge_y_mm=0.5,
    )
    grid = await site.node("grid", name="Grid connection", details="3 × 25 A")
    meter = await site.node("meter", name="Utility meter", supply_node_id=grid["id"])
    backup = await site.node("backup_unit", name="Backup box", supply_node_id=meter["id"])
    main_panel = await site.panel("Hallway", module_width_mm=18, cupboard="Meter cupboard")
    meter_cupboard = main_panel["cupboard_id"]
    await site.sticker(meter_cupboard, title="Second power source", text="Main isolator off.")
    await site.sticker(meter_cupboard, title="Tweede voedingsbron", text="Hoofdschakelaar uit.")
    top = await site.row(main_panel["id"], 12, label_height_mm=50)
    bottom = await site.row(main_panel["id"], 8, print=False)
    main = await site.device(
        bottom["id"],
        4,
        "isolator",
        span=4,
        poles=4,
        rating="63 A",
        name="Incomer",
        supply_node_id=backup["id"],
    )
    await site.node("inverter", name="Roof inverter", supply_device_id=main["id"])
    await site.node("battery", name="Home battery", details="10 kWh", supply_node_id=backup["id"])
    rcd = await site.device(
        top["id"],
        0,
        "rcd",
        span=2,
        poles=2,
        rating="40 A",
        sensitivity_ma=30,
        rcd_type="A",
        supply_device_id=main["id"],
        phase="S",
    )
    await site.device(
        top["id"],
        2,
        name="Scullery",
        details="Worktop",
        rating="B16",
        make_model="Maker B1",
        supply_device_id=rcd["id"],
    )
    await site.device(top["id"], 3, name="Hob", label="HOB", supply_device_id=rcd["id"])
    await site.device(
        top["id"],
        5,
        "rcbo",
        rating="B10",
        sensitivity_ma=30,
        rcd_type="F",
        colour="#123abc",
        name="Washroom",
        phase="T",
        supply_device_id=main["id"],
    )
    await site.device(
        bottom["id"],
        0,
        "spd",
        span=2,
        poles=4,
        spd_type="1+2",
        spd_config="3+1",
        spd_signalling=True,
        supply_device_id=main["id"],
    )
    await site.device(bottom["id"], 2, "meter", name="Sub-meter", supply_device_id=main["id"])
    boathouse = await site.panel("Boathouse", numbering="module")
    boathouse_row = await site.row(boathouse["id"], 6)
    feed = await site.device(
        boathouse_row["id"],
        0,
        "rcd",
        span=4,
        poles=4,
        colour="#ff8800",
        name="Boathouse RCD",
        supply_device_id=main["id"],
        supply_phase_map=ROTATION,
    )
    await site.device(boathouse_row["id"], 4, name="Lamp", phase="R", supply_device_id=feed["id"])
    await site.device(boathouse_row["id"], 5, "terminal", name="Terminals")
    await site.node("other", name="Unconnected thing")
    return site


async def export(client, site_id: int) -> dict:
    """The site's exported document."""
    return await ok(client.get(f"/api/sites/{site_id}/export"))


async def import_document(client, document: dict) -> dict:
    """Import ``document`` and return the import's answer."""
    return await ok(client.post("/api/sites/import", json=document), 201)


async def refused_at(client, document: dict, detail: str, at: list) -> None:
    """Assert importing ``document`` is refused with the rule ``detail`` broken at ``at``."""
    response = await client.post("/api/sites/import", json=document)
    assert response.status_code == 422, response.text
    assert response.json() == {"detail": detail, "at": at}


async def counts(app) -> dict[str, int]:
    """How many rows each table a site and its history are kept in has."""
    async with app.state.services.sessionmaker() as db:
        return {
            model.__tablename__: await db.scalar(select(func.count()).select_from(model))
            for model in (
                Site,
                Cupboard,
                WarningSticker,
                Panel,
                Row,
                Device,
                Node,
                Change,
                StickerTemplate,
            )
        }


def without_ids(site: dict) -> list:
    """What a site answers with for each panel, row, cupboard, device and node, with database
    ids swapped for the place of what they name, so two copies of a site compare equal."""
    panels = {panel["id"]: index for index, panel in enumerate(site["panels"])}
    cupboards = {cupboard["id"]: index for index, cupboard in enumerate(site["cupboards"])}
    devices = {device["id"]: index for index, device in enumerate(site["devices"])}
    nodes = {node["id"]: index for index, node in enumerate(site["nodes"])}
    rows = {row["id"]: index for panel in site["panels"] for index, row in enumerate(panel["rows"])}
    references = {
        "supply_device_id": devices,
        "protecting_device_id": devices,
        "group": devices,
        "supply_node_id": nodes,
        "row_id": rows,
        "cupboard_id": cupboards,
    }

    def clean(record: dict) -> dict:
        """The record with its ids swapped for places."""
        cleaned = {}
        for key, value in record.items():
            if key in {"id", "site_id", "panel_id"}:
                continue
            if key in references and value is not None:
                value = ("at", references[key][value])
            if key == "protects":
                value = [devices[ident] for ident in value]
            if key == "warning_sources":
                value = [nodes[ident] for ident in value]
            if key == "panel_ids":
                value = [panels[ident] for ident in value]
            if key in {"rows", "stickers"}:
                value = [clean(item) for item in value]
            cleaned[key] = value
        return cleaned

    settings = {
        key: site[key]
        for key in (
            "name",
            "phase_names",
            "show_details",
            "show_phase",
            "show_rating",
            "nudge_x_mm",
            "nudge_y_mm",
        )
    }
    return [
        settings,
        [clean(panel) for panel in site["panels"]],
        [clean(cupboard) for cupboard in site["cupboards"]],
        [clean(device) for device in site["devices"]],
        [clean(node) for node in site["nodes"]],
    ]


class TestExport:
    async def test_a_site_exports_without_ids_naming_supplies_by_key(self, client, rich) -> None:
        document = await export(client, rich.site_id)
        assert (document["format"], document["version"]) == ("fusebox-site", 2)
        assert document["site"]["phase_names"] == ["R", "S", "T"]
        assert document["site"]["default_template"]["name"] == "Avery L7168"
        meter, boat = document["cupboards"]
        assert (meter["name"], boat["name"]) == ("Meter cupboard", "Boathouse")
        assert meter["stickers"] == [
            {"title": "Second power source", "text": "Main isolator off.", "print": True},
            {"title": "Tweede voedingsbron", "text": "Hoofdschakelaar uit.", "print": True},
        ]
        assert boat["stickers"] == []
        [hallway], [boathouse] = meter["panels"], boat["panels"]
        assert (hallway["name"], hallway["module_width_mm"], boathouse["numbering"]) == (
            "Hallway",
            18.0,
            "module",
        )
        top, bottom = hallway["rows"]
        assert [device["key"] for device in top["devices"]] == ["d1", "d2", "d3", "d4"]
        assert [device["key"] for device in bottom["devices"]] == ["d5", "d6", "d7"]
        main = bottom["devices"][2]
        assert (main["name"], main["supply"]) == ("Incomer", "n3")
        assert [node["key"] for node in document["nodes"]] == [f"n{i}" for i in range(1, 7)]
        inverter = document["nodes"][3]
        assert (inverter["name"], inverter["supply"]) == ("Roof inverter", "d7")
        feed = boathouse["rows"][0]["devices"][0]
        assert (feed["supply"], feed["supply_phase_map"]) == ("d7", ROTATION)
        assert top["devices"][2]["label"] == "HOB"
        assert not any(name == "id" or name.endswith("_id") for name in names(document))

    async def test_an_empty_site_and_one_without_a_template(self, client, user) -> None:
        site = await Builder.new(client, "Empty")
        await ok(site.put(name="Empty", default_template_id=None))
        assert await export(client, site.site_id) == {
            "format": "fusebox-site",
            "version": 2,
            "site": {
                "name": "Empty",
                "phase_names": ["L1", "L2", "L3"],
                "show_details": True,
                "show_phase": True,
                "show_rating": True,
                "nudge_x_mm": 0.0,
                "nudge_y_mm": 0.0,
                "default_template": None,
            },
            "cupboards": [],
            "nodes": [],
        }

    async def test_a_missing_site_is_not_found(self, client, user) -> None:
        response = await client.get("/api/sites/99/export")
        assert (response.status_code, response.json()["detail"]) == (404, "not_found")

    @pytest.mark.parametrize(
        ("model", "document", "kept_apart", "added"),
        [
            (Site, SiteSettingsDocument, {"id", "created_at", "updated_at", "revision"}, set()),
            (Cupboard, CupboardDocument, {"id", "site_id", "position"}, {"stickers", "panels"}),
            (WarningSticker, StickerFields, {"id", "cupboard_id", "position"}, set()),
            (Panel, PanelDocument, {"id", "site_id", "cupboard_id", "position"}, {"rows"}),
            (Row, RowDocument, {"id", "panel_id", "position"}, {"devices"}),
            (Device, DeviceDocument, {"id", "site_id", "row_id"}, {"key"}),
            (Node, NodeDocument, {"id", "site_id"}, {"key"}),
            (StickerTemplate, TemplateDocument, {"id"}, set()),
        ],
    )
    def test_every_stored_column_travels(
        self, model: type, document: type[BaseModel], kept_apart: set[str], added: set[str]
    ) -> None:
        # A column added to a table without a place in the document would be lost on the way;
        # ids travel as positions, keys and the template's dimensions instead.
        columns = {column.key for column in inspect(model).mapper.column_attrs}
        renamed = {
            "default_template_id": "default_template",
            "supply_device_id": "supply",
            "supply_node_id": "supply",
        }
        travelling = {renamed.get(column, column) for column in columns - kept_apart}
        assert travelling == set(document.model_fields) - added


class TestRoundTrip:
    async def test_export_import_export_gives_the_same_document(self, client, rich) -> None:
        document = await export(client, rich.site_id)
        imported = await import_document(client, document)
        assert imported["report"] == []
        assert imported["site"]["id"] != rich.site_id
        assert imported["site"]["name"] == "Lakeside cabin"

        assert await export(client, imported["site"]["id"]) == document

    async def test_the_copy_derives_the_same_values(self, client, rich) -> None:
        document = await export(client, rich.site_id)
        imported = await import_document(client, document)
        copy_ = await ok(client.get(f"/api/sites/{imported['site']['id']}"))
        original = await rich.get()

        assert without_ids(copy_) == without_ids(original)
        # The parts most easily lost: the crossed feed, the RCBO's group, the module numbering.
        lamp = next(device for device in copy_["devices"] if device["name"] == "Lamp")
        assert (lamp["printed_phase"], lamp["site_phase"]) == ("R", "S")
        assert lamp["number"] == "5"
        assert any(device["second_source"] for device in copy_["devices"])

    async def test_a_supply_chain_as_deep_as_a_site_holds(self, client, user) -> None:
        # Every device fed from the one before, over ten panels of ten full rows: as deep as a
        # site's supply chain runs, imported, answered, drawn and exported.
        def device(index: int) -> dict:
            supply = {"supply": f"d{index - 1}"} if index else {"supply": "grid"}
            kind = {"kind": "rcd", "phase": "L2"} if index == 0 else {"kind": "breaker"}
            return {"key": f"d{index}", "position": index % 20, **kind, **supply}

        rows = [
            {"modules": 20, "devices": [device(r * 20 + i) for i in range(20)]}
            for r in range(MAX_DEVICES // 20)
        ]
        panels = [{"name": f"Board {p}", "rows": rows[p * 10 : p * 10 + 10]} for p in range(10)]
        document = {
            "format": "fusebox-site",
            "version": 2,
            "site": {"name": "Long chain"},
            "cupboards": [{"name": "Long", "panels": panels}],
            "nodes": [{"key": "grid", "kind": "grid"}],
        }
        site_id = (await import_document(client, document))["site"]["id"]
        site = await ok(client.get(f"/api/sites/{site_id}"))
        diagram = await ok(client.get(f"/api/sites/{site_id}/diagram"))

        first, last = site["devices"][0], site["devices"][-1]
        assert len(site["devices"]) == len(diagram["boxes"]) - 1 == MAX_DEVICES
        assert (last["protecting_device_id"], last["site_phase"]) == (first["id"], "L2")
        assert devices_of(await export(client, site_id))[-1]["supply"] == f"d{MAX_DEVICES - 1}"

    async def test_a_site_without_a_template_takes_the_first_as_a_new_site_does(
        self, client, user
    ) -> None:
        site = await Builder.new(client, "Empty")
        await ok(site.put(name="Empty", default_template_id=None))
        document = await export(client, site.site_id)
        imported = await import_document(client, document)
        assert imported["site"]["default_template_id"] == 1
        again = await export(client, imported["site"]["id"])
        assert again["site"]["default_template"]["name"] == "Avery L7168"
        assert again["site"] | {"default_template": None} == document["site"]
        assert again | {"site": None} == document | {"site": None}

        await ok(client.delete(f"/api/sites/{site.site_id}"), 204)
        await ok(client.delete(f"/api/sites/{imported['site']['id']}"), 204)
        await ok(client.delete("/api/templates/1"), 204)
        assert (await import_document(client, document))["site"]["default_template_id"] is None

    async def test_keys_need_not_be_the_exported_ones(self, client, rich) -> None:
        document = await export(client, rich.site_id)
        text = str(document)
        renamed = copy.deepcopy(document)
        for item in [
            *devices_of(renamed),
            *renamed["nodes"],
        ]:
            item["key"] = f"thing-{item['key']}"
            if item["supply"]:
                item["supply"] = f"thing-{item['supply']}"
        imported = await import_document(client, renamed)

        assert str(await export(client, imported["site"]["id"])) == text

    async def test_the_import_is_one_batch_that_undo_does_not_take_apart(
        self, client, rich, app
    ) -> None:
        document = await export(client, rich.site_id)
        before = await counts(app)
        imported = await import_document(client, document)
        site_id = imported["site"]["id"]
        changes = await ok(client.get(f"/api/sites/{site_id}/changes", params={"limit": 200}))
        after = await counts(app)

        tables = ("cupboard", "warning_sticker", "panel", "row", "device", "node")
        made = {table: after[table] - before[table] for table in tables}
        assert made == {
            "cupboard": 2, "warning_sticker": 2, "panel": 2, "row": 3, "device": 10, "node": 6
        }  # fmt: skip
        assert len(changes) == 1 + sum(made.values())
        assert {change["batch"] for change in changes} == {changes[0]["batch"]}
        assert {change["action"] for change in changes} == {"create"}
        assert changes[-1]["entity"] == "site"
        assert imported["site"]["revision"] == 1
        # Every record was recorded as it was left, supply links included.
        feeds = [
            c["after"]
            for c in changes
            if c["entity"] == "device" and c["after"]["supply_phase_map"]
        ]
        assert [feed["supply_phase_map"] for feed in feeds] == [ROTATION]
        query = {"revision": imported["site"]["revision"]}
        response = await client.post(f"/api/sites/{site_id}/undo", params=query)
        assert (response.status_code, response.json()["detail"]) == (409, "nothing_to_undo")

    async def test_every_change_of_an_import_carries_its_summary(self, client, rich) -> None:
        document = await export(client, rich.site_id)
        imported = await import_document(client, document)
        url = f"/api/sites/{imported['site']['id']}/changes"

        summary = {"source": "document", "panels": 2, "devices": 10, "nodes": 6}
        # However the changes are paged, each page holds the summary of the batch.
        first = await ok(client.get(url, params={"limit": 5}))
        rest = await ok(client.get(url, params={"limit": 200, "before": first[-1]["id"]}))
        assert {str(change["summary"]) for change in first + rest} == {str(summary)}
        # A change made apart from an import carries none.
        rich_changes = await rich.changes()
        assert {change["summary"] for change in rich_changes} == {None}

    async def test_a_template_on_the_server_is_reused_and_one_that_is_not_added(
        self, client, rich, app
    ) -> None:
        document = await export(client, rich.site_id)
        imported = await import_document(client, document)
        assert imported["site"]["default_template_id"] == 1
        assert (await counts(app))["sticker_template"] == 1

        document["site"]["default_template"] = POSTCARD
        imported = await import_document(client, document)
        templates = await ok(client.get("/api/templates"))
        added = next(template for template in templates if template["name"] == "Postcards")
        assert imported["site"]["default_template_id"] == added["id"]
        again = await import_document(client, document)
        assert again["site"]["default_template_id"] == added["id"]
        assert len(await ok(client.get("/api/templates"))) == 2

        # The same name with other dimensions is another template, and so are the same
        # dimensions under another name.
        document["site"]["default_template"] = POSTCARD | {"columns": 1}
        imported = await import_document(client, document)
        assert imported["site"]["default_template_id"] not in {1, added["id"]}
        document["site"]["default_template"] = POSTCARD | {"name": "Postcards, matt"}
        renamed = await import_document(client, document)
        known = {1, added["id"], imported["site"]["default_template_id"]}
        assert renamed["site"]["default_template_id"] not in known
        assert len(await ok(client.get("/api/templates"))) == 4


def names(value: object) -> set[str]:
    """Every field name anywhere in a document."""
    if isinstance(value, dict):
        return set(value).union(*(names(item) for item in value.values()))
    if isinstance(value, list):
        return set().union(*(names(item) for item in value))
    return set()


def devices_of(document: dict) -> list[dict]:
    """Every device in a document, in rail order."""
    return [
        device
        for cupboard in document["cupboards"]
        for panel in cupboard["panels"]
        for row in panel["rows"]
        for device in row["devices"]
    ]


def device_named(document: dict, name: str) -> dict:
    """The device in ``document`` called ``name``."""
    return next(device for device in devices_of(document) if device["name"] == name)


class TestRefusals:
    """Each broken rule refuses the whole document, says where, and leaves nothing behind."""

    @pytest.fixture
    async def document(self, client, rich) -> dict:
        """The rich site's document, to break."""
        return await export(client, rich.site_id)

    @pytest.fixture(autouse=True)
    async def nothing_is_left_behind(self, app, rich):
        """Each test's refusals leave every table as it was."""
        before = await counts(app)
        yield
        assert await counts(app) == before

    async def test_a_document_of_another_format_or_version(self, client, document) -> None:
        # Only the version as written: no value that merely converts to it.
        for field, value in [
            ("format", "something-else"),
            ("format", ["fusebox-site"]),
            ("version", 1),
            ("version", True),
            ("version", 2.0),
            ("version", "2"),
        ]:
            response = await client.post("/api/sites/import", json=document | {field: value})
            assert response.status_code == 422
            assert [error["loc"] for error in response.json()["detail"]] == [["body", field]]

    async def test_a_field_the_format_does_not_have(self, client, document) -> None:
        device_named(document, "Scullery")["colour_name"] = "red"
        response = await client.post("/api/sites/import", json=document)
        assert response.status_code == 422
        [error] = response.json()["detail"]
        assert (error["type"], error["loc"]) == (
            "extra_forbidden",
            ["body", "cupboards", 0, "panels", 0, "rows", 0, "devices", 1, "colour_name"],
        )

    async def test_a_field_past_its_limit(self, client, document) -> None:
        document["cupboards"][1]["panels"][0]["rows"][0]["modules"] = 0
        response = await client.post("/api/sites/import", json=document)
        assert response.status_code == 422
        assert response.json()["detail"][0]["loc"] == [
            "body",
            "cupboards",
            1,
            "panels",
            0,
            "rows",
            0,
            "modules",
        ]
        # A position past what the database stores is refused before anything is stored.
        document["cupboards"][1]["panels"][0]["rows"][0]["modules"] = 6
        device_named(document, "Lamp")["position"] = 2**63
        response = await client.post("/api/sites/import", json=document)
        assert response.status_code == 422
        assert response.json()["detail"][0]["loc"] == [
            "body", "cupboards", 1, "panels", 0, "rows", 0, "devices", 1, "position"
        ]  # fmt: skip

    async def test_numbers_and_switches_written_as_text(self, client, document) -> None:
        for field, text in (("modules", "6"), ("print", "true"), ("label_height_mm", "40")):
            broken = copy.deepcopy(document)
            broken["cupboards"][1]["panels"][0]["rows"][0][field] = text
            response = await client.post("/api/sites/import", json=broken)
            assert response.status_code == 422, field
            assert response.json()["detail"][0]["loc"] == [
                "body",
                "cupboards",
                1,
                "panels",
                0,
                "rows",
                0,
                field,
            ]

    async def test_a_key_used_twice(self, client, document) -> None:
        device_named(document, "Hob")["key"] = "d2"
        await refused_at(
            client,
            document,
            "duplicate_key",
            ["cupboards", 0, "panels", 0, "rows", 0, "devices", 2, "key"],
        )
        device_named(document, "Hob")["key"] = "n1"
        await refused_at(client, document, "duplicate_key", ["nodes", 0, "key"])

    async def test_a_supply_naming_no_key(self, client, document) -> None:
        document["nodes"][1]["supply"] = "n99"
        await refused_at(client, document, "unknown_key", ["nodes", 1, "supply"])

    async def test_bad_phase_names(self, client, document) -> None:
        document["site"]["phase_names"] = ["R", "S", "r"]
        await refused_at(client, document, "bad_phase_names", ["site", "phase_names"])

    async def test_a_phase_the_site_does_not_have(self, client, document) -> None:
        device_named(document, "Lamp")["phase"] = "L1"
        await refused_at(
            client, document, "bad_phase", ["cupboards", 1, "panels", 0, "rows", 0, "devices", 1]
        )

    async def test_a_phase_that_does_not_suit_the_device(self, client, document) -> None:
        device_named(document, "Hob")["phase"] = "T"
        await refused_at(
            client,
            document,
            "supply_phase_mismatch",
            ["cupboards", 0, "panels", 0, "rows", 0, "devices", 2],
        )
        device_named(document, "Hob")["poles"] = 3
        await refused_at(
            client, document, "phase_poles", ["cupboards", 0, "panels", 0, "rows", 0, "devices", 2]
        )

    async def test_a_device_fed_from_a_surge_protector(self, client, document) -> None:
        spd = next(device for device in devices_of(document) if device["kind"] == "spd")
        device_named(document, "Hob")["supply"] = spd["key"]
        await refused_at(
            client,
            document,
            "supply_is_spd",
            ["cupboards", 0, "panels", 0, "rows", 0, "devices", 2],
        )

    async def test_overlapping_devices(self, client, document) -> None:
        device_named(document, "Hob")["position"] = 2
        await refused_at(
            client,
            document,
            "device_overlap",
            ["cupboards", 0, "panels", 0, "rows", 0, "devices", 1],
        )

    async def test_a_device_past_the_end_of_its_row(self, client, document) -> None:
        device_named(document, "Terminals")["span"] = 2
        await refused_at(
            client,
            document,
            "device_outside_row",
            ["cupboards", 1, "panels", 0, "rows", 0, "devices", 2],
        )

    async def test_a_field_for_another_kind(self, client, document) -> None:
        device_named(document, "Scullery")["sensitivity_ma"] = 30
        await refused_at(
            client,
            document,
            "field_not_for_kind",
            ["cupboards", 0, "panels", 0, "rows", 0, "devices", 1],
        )

    async def test_a_phase_map_that_is_not_a_permutation_or_has_no_supply(
        self, client, document
    ) -> None:
        feed = device_named(document, "Boathouse RCD")
        feed["supply_phase_map"] = {"R": "S", "S": "S", "T": "R"}
        await refused_at(
            client,
            document,
            "bad_phase_map",
            ["cupboards", 1, "panels", 0, "rows", 0, "devices", 0],
        )
        feed["supply_phase_map"], feed["supply"] = ROTATION, None
        await refused_at(
            client,
            document,
            "bad_phase_map",
            ["cupboards", 1, "panels", 0, "rows", 0, "devices", 0],
        )

    async def test_a_supply_cycle(self, client, document) -> None:
        device_named(document, "Incomer")["supply"] = device_named(document, "Scullery")["key"]
        await refused_at(
            client, document, "supply_cycle", ["cupboards", 0, "panels", 0, "rows", 0, "devices", 0]
        )
        device_named(document, "Incomer")["supply"] = "n3"
        document["nodes"][0]["supply"] = "n3"
        await refused_at(client, document, "supply_cycle", ["nodes", 0])

    async def test_the_limits_are_two_thousand_devices_and_two_hundred_nodes(
        self, client, document
    ) -> None:
        devices = [{"key": f"d{i}", "position": i, "kind": "breaker"} for i in range(200)]
        rows = [{"modules": 200, "devices": devices}] * 10
        big = {
            "format": "fusebox-site",
            "version": 2,
            "site": {"name": "Big"},
            "cupboards": [{"name": "C", "panels": [{"name": "P", "rows": rows}]}],
        }
        # 2000 devices, but with their keys repeated row after row: refused for that, not size.
        await refused_at(
            client,
            big,
            "duplicate_key",
            ["cupboards", 0, "panels", 0, "rows", 1, "devices", 0, "key"],
        )
        one_more = [*rows, {"modules": 1, "devices": devices[:1]}]
        await refused_at(
            client,
            big | {"cupboards": [{"name": "C", "panels": [{"name": "P", "rows": one_more}]}]},
            "too_many_devices",
            ["cupboards"],
        )
        # A site's panels are counted over all its cupboards.
        half = [{"name": f"P{p}"} for p in range(MAX_PANELS // 2 + 1)]
        two = [{"name": "A", "panels": half}, {"name": "B", "panels": half}]
        await refused_at(client, big | {"cupboards": two}, "too_many_panels", ["cupboards"])
        nodes = [{"key": f"n{i}", "kind": "other"} for i in range(201)]
        await refused_at(client, document | {"nodes": nodes}, "too_many_nodes", ["nodes"])
        nodes.pop()
        nodes[-1]["key"] = "n0"
        await refused_at(
            client, document | {"nodes": nodes}, "duplicate_key", ["nodes", 199, "key"]
        )

    async def test_a_template_whose_labels_do_not_fit(self, client, document) -> None:
        document["site"]["default_template"] = POSTCARD | {"columns": 3}
        await refused_at(client, document, "template_does_not_fit", ["site", "default_template"])
