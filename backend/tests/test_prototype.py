"""The single-page prototype's data file imported as a site: on a made-up cottage in the file's
shape, every circuit placed where its cells say, the guesses made from the device text, the
supply links its RCDs give, and the report of what could not be carried over."""

import json
import time
from pathlib import Path

import pytest
from helpers import ok
from test_exchange import counts

from fusebox.api import prototype
from fusebox.api.prototype import cells, guess_kind, poles, rating
from fusebox.validation import Invalid

#: The made-up cottage, in the shape of the prototype's data.js.
COTTAGE = (Path(__file__).parent / "fixtures" / "example-cottage.js").read_text()


def data_file(circuits: list[dict], rows: list[dict], **settings) -> str:
    """A data file in the prototype's shape holding ``circuits`` and ``rows``."""
    body = {"circuits": circuits, "cfg": {"rows": rows, **settings}}
    return f"window.METERKAST_DATA = {json.dumps(body, indent=2)};\n"


def circuit(ident: str, device: str = "Brightline MB-1 B16", **fields) -> dict:
    """A circuit of the prototype's file."""
    return {"id": ident, "device": device, **fields}


async def import_file(client, text: str, **fields) -> dict:
    """Import a data file and return the import's answer."""
    body = {"text": text, **fields}
    return await ok(client.post("/api/sites/import/prototype", json=body), 201)


async def imported_site(client, text: str, **fields) -> tuple[dict, list[str]]:
    """The whole site a data file imports as, and the import's report."""
    answer = await import_file(client, text, **fields)
    return await ok(client.get(f"/api/sites/{answer['site']['id']}")), answer["report"]


def by_name(site: dict) -> dict[str, dict]:
    """A site's devices by what their label says, each with ``where`` it is: its panel's name,
    its row's index there, its position and its span."""
    rows = {
        row["id"]: (panel["name"], index)
        for panel in site["panels"]
        for index, row in enumerate(panel["rows"])
    }
    return {
        device["display_label"]: {
            **device,
            "where": (*rows[device["row_id"]], device["position"], device["span"]),
        }
        for device in site["devices"]
    }


@pytest.fixture
async def cottage(client, user) -> tuple[dict, list[str]]:
    """The made-up cottage imported, and the import's report."""
    return await imported_site(client, COTTAGE, name="Example Cottage")


class TestCottage:
    async def test_panels_and_rows_come_from_the_layout(self, cottage) -> None:
        site, _ = cottage
        assert site["name"] == "Example Cottage"
        assert site["show_details"] is False
        scullery, boathouse = site["panels"]
        assert (scullery["name"], boathouse["name"]) == ("Scullery", "Boathouse")
        assert {panel["module_width_mm"] for panel in site["panels"]} == {18.0}
        assert [
            (row["modules"], row["label_height_mm"], row["print"])
            for panel in site["panels"]
            for row in panel["rows"]
        ] == [(11, 50.0, True), (14, 40.0, False), (11, 30.0, True)]

    async def test_every_circuit_is_placed_where_its_cells_say(self, cottage) -> None:
        site, _ = cottage
        devices = by_name(site)
        assert {label: device["where"] for label, device in devices.items()} == {
            "K1": ("Scullery", 0, 0, 1),
            "K2": ("Scullery", 0, 1, 1),
            "K3": ("Scullery", 0, 2, 1),
            "K4": ("Scullery", 0, 3, 3),
            "K5": ("Scullery", 0, 7, 2),
            "K6": ("Scullery", 0, 9, 2),
            "RCD 1": ("Scullery", 1, 0, 2),
            "RCD 2": ("Scullery", 1, 2, 4),
            "SW": ("Scullery", 1, 7, 4),
            "EM": ("Scullery", 1, 11, 1),
            "RCD 3": ("Boathouse", 0, 0, 4),
            "1": ("Boathouse", 0, 4, 1),
            "S1": ("Boathouse", 0, 5, 1),
            "S2": ("Boathouse", 0, 6, 1),
            "S3": ("Boathouse", 0, 7, 1),
            "SPD": ("Boathouse", 0, 8, 2),
            "PATH-LAMPS-NORTH-SID": ("Boathouse", 0, 10, 1),
        }

    async def test_kinds_ratings_poles_and_sensitivities_are_guessed(self, cottage) -> None:
        devices = by_name(cottage[0])
        guessed = {
            label: (device["kind"], device["rating"], device["poles"], device["sensitivity_ma"])
            for label, device in devices.items()
        }
        assert guessed == {
            "K1": ("breaker", "B20", 1, None),
            "K2": ("breaker", "B16", 1, None),
            "K3": ("breaker", "C10", 1, None),
            "K4": ("breaker", "C20", 3, None),
            "K5": ("rcbo", "B16", 1, 30),
            "K6": ("rcbo", "C16", 1, 30),
            # An RCD whose text gives no poles has two, as most single-phase RCDs do.
            "RCD 1": ("rcd", "40 A", 2, 30),
            "RCD 2": ("rcd", "63 A", 4, 30),
            "SW": ("isolator", "63 A", 4, None),
            "EM": ("meter", "", 1, None),
            "RCD 3": ("rcd", "40 A", 4, 300),
            "1": ("breaker", "B6", 1, None),
            "S1": ("breaker", "B16", 1, None),
            "S2": ("breaker", "B6", 1, None),
            "S3": ("breaker", "B10", 1, None),
            # A surge protector on all three phases takes three poles at least.
            "SPD": ("spd", "", 3, None),
            "PATH-LAMPS-NORTH-SID": ("breaker", "B6", 1, None),
        }
        assert devices["K4"]["make_model"] == "Brightline MB-3 C20 3-pole"
        assert devices["SPD"]["spd_type"] == "2"
        assert len(devices["S3"]["make_model"]) == 100

    async def test_names_details_and_phases(self, cottage) -> None:
        devices = by_name(cottage[0])
        assert (devices["K1"]["name"], devices["K1"]["details"]) == ("Cooker", "")
        assert (devices["K2"]["name"], devices["K2"]["details"]) == (
            "Worktop sockets",
            "Bread maker and blender",
        )
        assert devices["RCD 3"]["details"] == "Boathouse"
        phases = {label: device["phase"] for label, device in devices.items()}
        assert phases["K2"] == "L1"
        assert phases["K4"] == "3-phase"
        assert phases["K6"] is phases["EM"] is phases["S3"] is None

    async def test_supply_links_follow_the_rcds_named(self, cottage) -> None:
        devices = by_name(cottage[0])
        ids = {device["id"]: label for label, device in devices.items()}
        fed_from = {label: ids.get(device["supply_device_id"]) for label, device in devices.items()}
        assert fed_from == {
            "K1": "RCD 1",
            "K2": "RCD 1",
            "K3": "RCD 2",
            "K4": "RCD 2",
            "K5": None,
            "K6": None,
            "RCD 1": None,
            "RCD 2": None,
            "SW": None,
            "EM": None,
            "RCD 3": "RCD 2",
            "1": "RCD 3",
            "S1": "RCD 3",
            "S2": None,
            "S3": None,
            "SPD": None,
            "PATH-LAMPS-NORTH-SID": "RCD 3",
        }
        # So the topology protects what the prototype's colour bands said.
        assert devices["S1"]["protecting_device_id"] == devices["RCD 3"]["id"]
        assert devices["K5"]["protecting_device_id"] == devices["K5"]["id"]

    async def test_labels_the_numbering_gives_anyway_are_dropped(self, cottage) -> None:
        devices = by_name(cottage[0])
        labels = {label: device["label"] for label, device in devices.items()}
        # Both panels are one cupboard, numbering on from the scullery into the boathouse: its
        # RCD is the cupboard's RCD 3, and its doorbell the seventh circuit, after K1-K6.
        assert labels["RCD 1"] is labels["RCD 2"] is labels["RCD 3"] is None
        assert [devices[label]["number"] for label in ("RCD 1", "RCD 2", "RCD 3")] == [
            "RCD 1",
            "RCD 2",
            "RCD 3",
        ]
        assert (labels["1"], devices["1"]["number"]) == ("1", "7")
        assert (labels["K1"], labels["SW"], labels["S1"]) == ("K1", "SW", "S1")

    async def test_the_import_is_summed_up_as_from_the_earlier_label_maker(
        self, client, cottage
    ) -> None:
        site, _ = cottage
        changes = await ok(client.get(f"/api/sites/{site['id']}/changes"))
        assert changes[0]["summary"] == {
            "source": "prototype",
            "panels": 2,
            "devices": 17,
            "nodes": 0,
        }

    async def test_every_panel_goes_in_one_cupboard(self, cottage) -> None:
        site, _ = cottage
        [cupboard] = site["cupboards"]
        assert cupboard["name"] == "Meter cupboard"
        assert cupboard["panel_ids"] == [panel["id"] for panel in site["panels"]]

    async def test_colours_go_on_the_rcds_and_the_rcbos(self, cottage) -> None:
        devices = by_name(cottage[0])
        colours = {label: d["colour"] for label, d in devices.items() if d["colour"]}
        assert colours == {
            "RCD 1": "#D94F70",
            "RCD 2": "#3a86ff",
            "RCD 3": "#8ac926",
            "K5": "#6a4c93",
            "K6": "#6a4c93",
        }
        assert devices["K2"]["group_colour"] == "#D94F70"

    async def test_the_report_names_everything_left_behind(self, cottage) -> None:
        assert cottage[1] == [
            "Circuit k1 appears twice; the second was not imported.",
            "K3: its old label text, “landing lamps”, was not kept.",
            "K6: its phase “?” is not one of L1, L2, L3 or 3-phase; it was left unset.",
            "Row 2: Q7 is not one of the file's circuits; its place was left empty.",
            "Row 2: K1 is placed twice; the second place was left empty.",
            "S3: its device text was cut to 100 characters.",
            "PATH-LAMPS-NORTH-SIDE: its label was cut to 20 characters.",
            "Rows have no names here; the names of the file's rows were not kept.",
            "X9 is on no row, so it was not imported.",
            "S2: protected by “Main fuse”, which is not another of the file's RCDs; set what it "
            "is fed from in the editor.",
            "S3: protected by “RCD 9”, which is not another of the file's RCDs; set what it is "
            "fed from in the editor.",
            "Nothing in the file feeds K5, K6, RCD 1, RCD 2 and SW; set what each is fed from in "
            "the editor.",
            "The colour of No RCD has no RCD to go on; it was not kept.",
            "The colour of Other, “grey”, is not a colour as #rrggbb; it was not kept.",
            "The colour of RCD 7 has no RCD to go on; it was not kept.",
            "The warning sticker is not a setting here: panels get it when a power source is "
            "connected behind them, so add the sources as supply equipment.",
        ]

    async def test_the_printer_offset_becomes_the_nudge(self, client, cottage) -> None:
        assert (cottage[0]["nudge_x_mm"], cottage[0]["nudge_y_mm"]) == (1.5, 0)
        site, report = await imported_site(client, data_file([], [{}], offX=-20, offY=20.5))
        assert (site["nudge_x_mm"], site["nudge_y_mm"]) == (-20, 0)
        assert report == ["The printer offset down, 20.5 mm, is not usable; it was left at 0 mm."]

    async def test_the_import_exports_like_any_site(self, client, cottage) -> None:
        site, _ = cottage
        document = await ok(client.get(f"/api/sites/{site['id']}/export"))
        again = await ok(client.post("/api/sites/import", json=document), 201)
        assert await ok(client.get(f"/api/sites/{again['site']['id']}/export")) == document


class TestSmallFiles:
    async def test_a_plain_file_takes_the_defaults(self, client, user) -> None:
        text = data_file([circuit("A1")], [{"cells": "A1"}])
        site, report = await imported_site(client, text)
        assert site["name"] == "Imported site"
        assert [panel["name"] for panel in site["panels"]] == ["Panel"]
        assert site["panels"][0]["module_width_mm"] == 17.5
        assert site["panels"][0]["rows"][0]["label_height_mm"] == 57.0
        assert site["show_details"] is True
        assert report == []

    async def test_numbers_and_switches_written_as_text_are_read(self, client, user) -> None:
        # The file is the prototype's, read leniently; only the API's own bodies are strict.
        rows = [{"cells": "A1", "h": "45", "print": "false"}]
        text = data_file([circuit("A1")], rows, mw="18", details="false", offX="2.5")
        site, report = await imported_site(client, text)
        [panel] = site["panels"]
        assert (panel["module_width_mm"], site["show_details"], site["nudge_x_mm"]) == (
            18.0,
            False,
            2.5,
        )
        assert (panel["rows"][0]["label_height_mm"], panel["rows"][0]["print"]) == (45.0, False)
        assert report == []

    async def test_unusable_widths_and_heights_take_the_defaults(self, client, user) -> None:
        text = data_file(
            [circuit("A1")], [{"panel": "P", "h": 0, "cells": "A1"}, {"panel": "P", "h": 301}], mw=0
        )
        site, report = await imported_site(client, text)
        assert site["panels"][0]["module_width_mm"] == 17.5
        assert [row["label_height_mm"] for row in site["panels"][0]["rows"]] == [57.0, 57.0]
        # A row without cells still holds a module, as a rail does.
        assert site["panels"][0]["rows"][1]["modules"] == 1
        assert report == [
            "Row 1: the label height, 0.0 mm, is not usable; it has 57.0 mm.",
            "Row 2: the label height, 301.0 mm, is not usable; it has 57.0 mm.",
            "The module width, 0.0 mm, is not usable; panels have 17.5 mm.",
        ]
        site, report = await imported_site(client, data_file([], [{}], mw=101))
        assert site["panels"][0]["module_width_mm"] == 17.5
        assert report == ["The module width, 101.0 mm, is not usable; panels have 17.5 mm."]

    async def test_a_sensitivity_past_the_limit_is_left_out(self, client, user) -> None:
        text = data_file([circuit("RCD 1", "Brightline RC-2 40 A 20000 mA")], [{"cells": "RCD 1"}])
        site, report = await imported_site(client, text)
        assert (site["devices"][0]["kind"], site["devices"][0]["sensitivity_ma"]) == ("rcd", None)
        assert report == [
            "RCD 1: its sensitivity of 20000 mA was not kept.",
            "Nothing in the file feeds RCD 1; set what it is fed from in the editor.",
        ]

    async def test_numbers_too_long_to_be_one_are_not_read_as_one(self, client, user) -> None:
        huge = "9" * 5000
        text = data_file(
            [
                circuit(f"RCD {huge}", f"Brightline RCD {huge} mA"),
                circuit("A1", prot=f"RCD {huge}"),
                circuit("A2", f"Brightline {huge} A", prot="RCD 1234567"),
            ],
            [{"cells": f"RCD {huge}*2, A1, A2"}],
        )
        site, report = await imported_site(client, text)
        rcd, a1, a2 = site["devices"]
        assert (rcd["kind"], rcd["sensitivity_ma"], a2["rating"]) == ("rcd", None, "")
        assert rcd["label"] == f"RCD {huge}"[:20]
        assert a1["supply_device_id"] is a2["supply_device_id"] is None
        unfed = "which is not another of the file's RCDs; set what it is fed from in the editor."
        assert f"A1: protected by “RCD {huge}”, {unfed}" in report
        assert f"A2: protected by “RCD 1234567”, {unfed}" in report

    async def test_an_rcd_described_as_an_rcbo_keeps_its_colour(self, client, user) -> None:
        text = data_file(
            [circuit("RCD 1", "Brightline B16 30 mA (RCBO)")],
            [{"cells": "RCD 1"}],
            colors={"RCD 1": "#aabbcc"},
        )
        site, report = await imported_site(client, text)
        assert (site["devices"][0]["kind"], site["devices"][0]["colour"]) == ("rcbo", "#aabbcc")
        assert report == ["Nothing in the file feeds RCD 1; set what it is fed from in the editor."]

    async def test_a_panel_name_too_long_is_cut(self, client, user) -> None:
        long = "Workshop " * 15
        site, report = await imported_site(client, data_file([], [{"panel": long}]))
        assert site["panels"][0]["name"] == long[:100].strip()
        assert report == [f"Panel {long.strip()}: its name was cut to 100 characters."]

    async def test_rcds_fed_from_rcds_and_one_naming_itself(self, client, user) -> None:
        text = data_file(
            [
                circuit("RCD 1", "Brightline RC-4 63 A 300 mA"),
                circuit("RCD 2", "Brightline RC-2 40 A 30 mA", prot="rcd1"),
                circuit("RCD 3", "Brightline RC-2 40 A 30 mA", prot="RCD 3"),
                circuit("A1", prot="Own"),
                # The prototype reads protection with anything in brackets taken out.
                circuit("A2", prot="(moved) RCD 2"),
                circuit("A3", prot=" (spare) "),
            ],
            [{"cells": "RCD 1*4, RCD 2*2, RCD 3*2, A1, A2, A3"}],
        )
        site, report = await imported_site(client, text)
        rcd1, rcd2, rcd3, a1, a2, a3 = site["devices"]
        assert rcd2["supply_device_id"] == rcd1["id"]
        assert a2["supply_device_id"] == rcd2["id"]
        assert rcd3["supply_device_id"] is a1["supply_device_id"] is a3["supply_device_id"] is None
        assert report == [
            "RCD 3: protected by “RCD 3”, which is not another of the file's RCDs; set what it "
            "is fed from in the editor.",
            "A1: protected by “Own”, which is not another of the file's RCDs; set what it is fed "
            "from in the editor.",
            "Nothing in the file feeds RCD 1; set what it is fed from in the editor.",
        ]

    async def test_hostile_cells_and_protection_are_read_in_linear_time(self, client, user) -> None:
        # Spaces between an id and something that is not a span, and brackets that never
        # close, are what a pattern that backtracks takes quadratic time over.
        circuits = [circuit(f"A{i}", prot="(" * 10_000) for i in range(20)]
        row = ", ".join([*(f"A{i}" for i in range(20)), "B" + " " * 50_000 + "C"])
        text = data_file(circuits, [{"cells": row}])
        started = time.perf_counter()
        site, _ = await imported_site(client, text)
        assert time.perf_counter() - started < 0.5
        assert len(site["devices"]) == 20

    async def test_rcds_protecting_each_other_keep_the_first_link(self, client, user) -> None:
        text = data_file(
            [
                circuit("RCD 1", "Brightline RC-2 40 A 30 mA", prot="RCD 3"),
                circuit("RCD 2", "Brightline RC-2 40 A 30 mA", prot="RCD 1"),
                circuit("RCD 3", "Brightline RC-2 40 A 30 mA", prot="RCD 2"),
                circuit("A1", prot="RCD 3"),
            ],
            [{"cells": "RCD 1*2, RCD 2*2, RCD 3*2, A1"}],
        )
        site, report = await imported_site(client, text)
        rcd1, rcd2, rcd3, a1 = site["devices"]
        assert rcd1["supply_device_id"] == rcd3["id"]
        assert rcd2["supply_device_id"] == rcd1["id"]
        assert rcd3["supply_device_id"] is None
        assert a1["supply_device_id"] == rcd3["id"]
        assert report == [
            "RCD 3: protected by “RCD 2”, which is fed through RCD 3 itself; set what it is fed "
            "from in the editor."
        ]

    async def test_a_span_without_an_id_leaves_its_modules_empty(self, client, user) -> None:
        text = data_file([circuit("A1"), circuit("*3")], [{"cells": "*3, A1"}])
        site, report = await imported_site(client, text)
        assert [(device["label"], device["position"]) for device in site["devices"]] == [("A1", 3)]
        assert report == [
            "Row 1: a cell spanning 3 modules has no circuit's id; its place was left empty.",
            "*3 is on no row, so it was not imported.",
        ]

    async def test_a_label_that_would_be_its_number_under_the_rules_is_dropped(
        self, client, user
    ) -> None:
        text = data_file(
            [circuit("1"), circuit("3"), circuit("RCD 1", "Brightline RC-2 40 A 30 mA")],
            [{"cells": "RCD 1*2, 1, _, 3"}],
        )
        site, _ = await imported_site(client, text)
        assert [device["label"] for device in site["devices"]] == [None, None, "3"]


class TestWhatIsSetRight:
    async def test_lengths_that_are_not_numbers_are_said_to_be(self, client, user) -> None:
        cfg = '{"mw": NaN, "offX": Infinity, "rows": [{"h": -Infinity}]}'
        text = f'window.METERKAST_DATA = {{"circuits": [], "cfg": {cfg}}};'
        _, report = await imported_site(client, text)
        assert report == [
            "Row 1: the label height, not a number, is not usable; it has 57.0 mm.",
            "The printer offset across, not a number, is not usable; it was left at 0 mm.",
            "The module width, not a number, is not usable; panels have 17.5 mm.",
        ]

    async def test_rcds_of_the_same_number_keep_the_first(self, client, user) -> None:
        text = data_file(
            [
                circuit("RCD 1", "Brightline RC-2 40 A 30 mA"),
                circuit("RCD01", "Brightline RC-2 40 A 30 mA"),
                circuit("A1", prot="RCD 1"),
            ],
            [{"cells": "RCD 1*2, RCD01*2, A1"}],
            colors={"RCD 1": "#aabbcc"},
        )
        site, report = await imported_site(client, text)
        first, second, a1 = site["devices"]
        assert a1["supply_device_id"] == first["id"]
        assert (first["colour"], second["colour"]) == ("#aabbcc", None)
        assert report == [
            "RCD01 has the same number as RCD 1; protection and colours naming RCD 1 go to RCD 1.",
            "Nothing in the file feeds RCD 1 and RCD01; set what each is fed from in the editor.",
        ]

    async def test_phases_that_do_not_suit_the_device(self, client, user) -> None:
        text = data_file(
            [
                circuit("RCD 1", "Brightline RC-2 40 A 30 mA", phase="L2"),
                circuit("A1", prot="RCD 1", phase="L3"),
                circuit("A2", prot="RCD 1", phase="L2"),
                circuit("SW", "Brightline IS-4 63 A 4-pole switch", phase="L1"),
                circuit("SPD", "Brightline surge protector T1+2", phase="3-phase"),
            ],
            [{"cells": "RCD 1*2, A1, A2, SW*4, SPD*4"}],
        )
        site, report = await imported_site(client, text)
        _, a1, a2, switch, spd = site["devices"]
        # A circuit on another phase than its RCD's takes the RCD's.
        assert (a1["phase"], a1["printed_phase"], a2["phase"]) == (None, "L2", "L2")
        assert (switch["phase"], switch["poles"]) == (None, 4)
        assert (spd["phase"], spd["poles"], spd["spd_type"]) == ("3-phase", 3, "1+2")
        assert report == [
            "SW: its phase L1 is one phase, but it has 4 poles; it was left unset.",
            "Nothing in the file feeds RCD 1 and SW; set what each is fed from in the editor.",
            "A1: its phase L3 is not that of RCD 1, L2, which it is fed from; it takes L2.",
        ]

    async def test_a_phase_is_checked_against_the_one_its_rcd_takes(self, client, user) -> None:
        text = data_file(
            [
                circuit("RCD 1", "Brightline RC-4 40 A 30 mA 4P", prot="RCD 4"),
                circuit("RCD 2", "Brightline RC-2 40 A 30 mA", prot="RCD 1"),
                circuit("RCD 3", "Brightline RC-2 40 A 30 mA", prot="RCD 2"),
                circuit("RCD 4", "Brightline RC-2 40 A 30 mA", phase="L1"),
                circuit("A1", prot="RCD 3", phase="L3"),
                circuit("A2", prot="RCD 4", phase="L3"),
            ],
            [{"cells": "RCD 1*4, RCD 2*2, RCD 3*2, RCD 4*2, A1, A2"}],
        )
        site, report = await imported_site(client, text)
        # RCD 3 takes its phase from RCD 2, which takes RCD 1's, all three for its four poles,
        # so A1 may be on any; A2 is fed from RCD 4 itself.
        assert [device["phase"] for device in site["devices"][-2:]] == ["L3", None]
        assert report[-1] == (
            "A2: its phase L3 is not that of RCD 4, L1, which it is fed from; it takes L1."
        )


class TestRefusals:
    """A file that is not the prototype's data, or that does not fit, makes nothing."""

    @pytest.fixture(autouse=True)
    async def nothing_is_left_behind(self, app, user):
        """Each test's refusals leave every table as it was."""
        before = await counts(app)
        yield
        assert await counts(app) == before

    async def refused(self, client, text: str, at: list | None) -> None:
        """Assert ``text`` is refused as unreadable, broken ``at``."""
        response = await client.post("/api/sites/import/prototype", json={"text": text})
        assert response.status_code == 422, response.text
        expected = {"detail": "prototype_unreadable"} | ({"at": at} if at is not None else {})
        assert response.json() == expected

    async def test_a_file_without_the_data(self, client) -> None:
        await self.refused(client, "console.log('hello');", None)
        await self.refused(client, '{"format": "fusebox-site"}', None)

    async def test_data_that_is_not_json(self, client) -> None:
        text = "// The data.\nwindow.METERKAST_DATA = {\n  circuits: []\n};\n"
        await self.refused(client, text, ["line", 3])

    async def test_data_of_another_shape(self, client) -> None:
        await self.refused(client, "window.METERKAST_DATA = [];", [])
        await self.refused(client, data_file([{"name": "No id"}], []), ["circuits", 0, "id"])
        await self.refused(client, data_file([], "A1"), ["cfg", "rows"])

    async def test_a_row_too_long_for_a_rail(self, client) -> None:
        # Refusals say where in the file: its third row, the second of the first panel.
        rows = [{"panel": "A"}, {"panel": "B"}, {"panel": "A", "cells": "A1*201"}]
        await self.refused(client, data_file([circuit("A1")], rows), ["row", 3])

    async def test_too_many_rows_or_panels(self, client) -> None:
        rows = [{"panel": "B"}, *[{"panel": "A"}] * 51]
        await self.refused(client, data_file([], rows), ["panel", "A"])
        rows = [{"panel": f"P{i}"} for i in range(101)]
        await self.refused(client, data_file([], rows), None)

    async def test_more_circuits_than_a_site_holds(self, client) -> None:
        circuits = [circuit(f"A{i}") for i in range(2001)]
        rows = [
            {"panel": f"P{p}", "cells": ", ".join(f"A{i}" for i in range(p * 200, p * 200 + 200))}
            for p in range(11)
        ]
        response = await client.post(
            "/api/sites/import/prototype", json={"text": data_file(circuits, rows)}
        )
        assert response.status_code == 422, response.text
        assert response.json() == {"detail": "too_many_devices"}

    async def test_a_number_too_long_to_read(self, client) -> None:
        text = 'window.METERKAST_DATA = {"cfg": {"mw": ' + "9" * 5000 + "}};"
        await self.refused(client, text, None)

    async def test_a_span_too_long_to_read(self, client) -> None:
        for span in ("9" * 5000, "1000000"):
            text = data_file([circuit("A1")], [{"cells": f"A1*{span}"}])
            await self.refused(client, text, ["row", 1])

    async def test_a_circuit_field_too_long_to_read(self, client) -> None:
        text = data_file([circuit("A1", "M" * 10_001)], [{"cells": "A1"}])
        await self.refused(client, text, ["circuits", 0, "device"])

    async def test_data_nested_too_deep_to_read(self, client, monkeypatch) -> None:
        # How deep the parser gets before giving up depends on the stack it runs on, so the
        # file is refused either where it ends or as too deep, never with an error.
        text = "window.METERKAST_DATA = " + "[" * 1_000_000
        response = await client.post("/api/sites/import/prototype", json={"text": text})
        assert response.status_code == 422
        assert response.json()["detail"] == "prototype_unreadable"

        def too_deep(_text: str) -> object:
            """What the parser raises past the stack's depth."""
            raise RecursionError

        monkeypatch.setattr(prototype.json, "loads", too_deep)
        with pytest.raises(Invalid) as refusal:
            prototype.parse("window.METERKAST_DATA = [[[]]];")
        assert (refusal.value.code, refusal.value.at) == ("prototype_unreadable", None)

    async def test_the_javascript_is_never_run(self, client) -> None:
        text = "window.METERKAST_DATA = (function () { return {circuits: []}; })();"
        await self.refused(client, text, ["line", 1])


@pytest.mark.parametrize(
    ("ident", "device", "kind"),
    [
        ("A1", "Maker X B16", "breaker"),
        ("A1", "", "breaker"),
        ("A1", "Maker X B16 30 mA", "rcbo"),
        ("A1", "Maker X 30 mA (RCBO)", "rcbo"),
        ("RCD 4", "Maker X 40 A 30 mA", "rcd"),
        ("rcd4", "", "rcd"),
        ("A1", "Maker RCCB 40 A", "rcd"),
        ("A1", "Maker residual RCD", "rcd"),
        ("A1", "Maker X 40 A 30 mA", "rcd"),
        ("A1", "Maker surge protector", "spd"),
        ("A1", "Maker SPD T2", "spd"),
        ("A1", "Shelly EM", "meter"),
        ("A1", "Maker kWh meter", "meter"),
        ("A1", "Maker 63 A 4-pole switch", "isolator"),
        ("A1", "Maker isolator", "isolator"),
    ],
)
def test_kinds_are_guessed_from_the_text(ident: str, device: str, kind: str) -> None:
    assert guess_kind(ident, device) == kind


@pytest.mark.parametrize(
    ("device", "expected"),
    [
        ("Maker X B16", "B16"),
        ("Maker X C 10", "C10"),
        ("Maker X D32 3-pole", "D32"),
        ("Maker X 40 A 30 mA", "40 A"),
        ("Maker X 63A", "63 A"),
        ("Maker XB16", ""),
        ("Shelly EM", ""),
    ],
)
def test_ratings_are_read_as_the_prototype_reads_them(device: str, expected: str) -> None:
    assert rating(device) == expected


@pytest.mark.parametrize(
    ("device", "expected"),
    [("Maker 2-pole", 2), ("Maker 4 pole", 4), ("Maker 3P", 3), ("Maker 5-pole", 1), ("Maker", 1)],
)
def test_poles_are_read_from_the_text(device: str, expected: int) -> None:
    assert poles(device) == expected
    assert poles(device, 2) == (2 if expected == 1 else expected)


def test_places_in_the_document_are_told_as_places_in_the_file() -> None:
    text = data_file(
        [circuit("A1"), circuit("B1"), circuit("B2")],
        [{"panel": "Hall", "cells": "A1"}, {"panel": "Shed", "cells": "_, B1, B2"}],
    )
    reading = prototype.read_prototype(text, "Cottage")
    panels = ["cupboards", 0, "panels"]
    devices = [*panels, 1, "rows", 0, "devices"]
    assert reading.where([*devices, 1, "rating"]) == ["row", 2, "circuit", "B2"]
    assert reading.where(devices) == ["row", 2]
    assert reading.where([*panels, 0, "name"]) == ["panel", "Hall"]
    assert reading.where(panels) is reading.where(None) is None


def test_cells_take_spans_and_gaps() -> None:
    assert cells(" A1, B2 * 3 ,,_, -*2, C3*0 , a*b*2, x*, 7") == [
        ("A1", 1),
        ("B2", 3),
        ("_", 1),
        ("-", 2),
        ("C3", 1),
        ("a*b", 2),
        ("x*", 1),
        ("7", 1),
    ]


def test_cells_are_read_in_linear_time() -> None:
    hostile = "A" + " " * 50_000 + "B"
    started = time.perf_counter()
    assert cells(hostile) == [(hostile, 1)]
    assert time.perf_counter() - started < 0.25
