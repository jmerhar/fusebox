"""The single-page prototype's data file, read into a site document with a report of what it
could not carry over.

The file is ``window.METERKAST_DATA = {...};``: JavaScript, but the object is JSON, so it is
read as JSON between the assignment and the final semicolon and never run. It holds the
circuits (``id``, ``current``, ``name``, ``details``, ``device``, ``prot``, ``phase``) and the
layout (``cfg.rows``, each a panel's rail with its label height ``h`` and its ``cells``: circuit
ids left to right, ``*n`` for a span of n modules and ``_`` or ``-`` for an empty module).

Panels come from the rows' distinct ``panel`` values, in order, all in one cupboard
(``CUPBOARD``), since the prototype made one door map for them; a row's modules are the sum of
its cells' spans. A device's kind, rating, poles and sensitivity are guessed from its device
text (an RCD has two poles when it gives none, as a single-phase one does), its phase taken
from ``phase``, and its supply from ``prot`` when that names one of the file's RCDs ("RCD 2").
Its label is the circuit's id unless the cupboard's numbering gives it the same. Anything else is
left for the owner to set in the editor, and said in the report.

A file that cannot make a site is refused with where in the file, in its own terms: a line of
its text, a path into its data, or ``["row", n]`` for its nth row, with ``"circuit", id`` after
it for a circuit placed there, or ``["panel", name]``.
"""

import json
import math
import re
from collections.abc import Sequence
from dataclasses import dataclass
from types import SimpleNamespace
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, StringConstraints, ValidationError
from pydantic.fields import FieldInfo

from ..models import DEFAULT_PHASE_NAMES
from ..topology import PROTECTIVE_KINDS, THREE_PHASE, THREE_PHASE_POLES, Topology
from ..validation import Invalid
from .document import FORMAT, VERSION, SiteDocument
from .schemas import DeviceFields, PanelFields, RowFields, SiteFields

#: What precedes the object in the file.
ASSIGNMENT = re.compile(r"window\.METERKAST_DATA\s*=\s*")
#: The most digits a number in the file is read with; a longer one is no RCD's number, rating or
#: sensitivity, and a span that long is wider than any rail.
DIGITS = 6
#: The span given to a cell whose span has more than ``DIGITS`` digits: wider than any rail.
BEYOND_ANY_RAIL = 10**DIGITS
#: The cupboard every panel of the file is put in.
CUPBOARD = "Meter cupboard"
#: The cells that leave a module empty.
GAPS = frozenset({"_", "-"})
#: An RCD's id in the prototype, "RCD 2", and the same at the start of ``prot``.
RCD_ID = re.compile(rf"^RCD\s*(\d{{1,{DIGITS}}})$", re.IGNORECASE)
RCD_PROT = re.compile(rf"^RCD\s*(\d{{1,{DIGITS}}})(?!\d)", re.IGNORECASE)
#: A breaker's curve and rating ("B16"), a plain current ("40 A"), a sensitivity ("30 mA"), and
#: a number of poles ("4-pole", "3P").
CURVE = re.compile(r"\b([BCD])\s?(\d{1,2})\b")
AMPS = re.compile(rf"\b(\d{{1,{DIGITS}}})\s?A\b")
MILLIAMPS = re.compile(rf"\b(\d{{1,{DIGITS}}})\s?mA\b", re.IGNORECASE)
POLES = re.compile(r"\b([1-4])\s?-?\s?pole\b|\b([1-4])P\b", re.IGNORECASE)
#: A surge protector's type ("Type 2", "type 1+2", "T2").
SPD_TYPE = re.compile(r"\b(?:type|t)\s?(1\s?\+\s?2|[123])\b", re.IGNORECASE)
#: What the prototype takes out of ``prot`` before reading it: each bracketed aside.
BRACKETED = re.compile(r"\([^()]*\)")
#: The longest text a circuit's field may hold; the API keeps less, and the rest is cut.
CIRCUIT_TEXT = 10_000
#: Text the prototype writes for "nothing here".
NOTHING = frozenset({"", "-"})
NO_LABEL = "(no label)"
#: A place in a document or in the prototype's file, as a refusal's ``at`` gives it.
type Place = list[str | int]
#: How the report names the fields whose text it cuts to fit.
FIELD_WORDS = {"label": "label", "name": "name", "details": "details", "make_model": "device text"}
#: The kinds of device the report lists when nothing in the file feeds them: those that head
#: the circuits behind them.
HEADS = frozenset({"rcd", "rcbo", "isolator"})


class Lenient(BaseModel):
    """A part of the prototype's file, whose fields the prototype may have left out; fields
    it added later are ignored."""

    model_config = ConfigDict(extra="ignore")


#: One of a circuit's fields.
CircuitText = Annotated[str, StringConstraints(max_length=CIRCUIT_TEXT)]


class Circuit(Lenient):
    """One of the file's circuits."""

    id: CircuitText
    current: CircuitText = ""
    name: CircuitText = ""
    details: CircuitText = ""
    device: CircuitText = ""
    prot: CircuitText = ""
    phase: CircuitText = ""


class RowLayout(Lenient):
    """One rail of a panel, its label height in millimetres, and its cells."""

    panel: str = ""
    name: str = ""
    h: float = RowFields.model_fields["label_height_mm"].default
    cells: str = ""
    print: bool = True


class Config(Lenient):
    """The file's layout and settings."""

    rows: list[RowLayout] = []
    mw: float = PanelFields.model_fields["module_width_mm"].default
    details: bool = True
    warn: bool = False
    offX: float = 0  # noqa: N815 - the file's own name
    offY: float = 0  # noqa: N815 - the file's own name
    colors: dict[str, str] = {}


class Prototype(Lenient):
    """The whole file."""

    circuits: list[Circuit] = []
    cfg: Config = Config()


def parse(text: str) -> Prototype:
    """The file's data; ``prototype_unreadable`` when it is not the prototype's data file, with
    where it is broken when that can be said."""
    assignment = ASSIGNMENT.search(text)
    if assignment is None:
        raise Invalid("prototype_unreadable")
    literal = text[assignment.end() :].rstrip()
    literal = literal.removesuffix(";")
    try:
        data = json.loads(literal)
    except json.JSONDecodeError as failure:
        line = text[: assignment.end()].count("\n") + failure.lineno
        raise Invalid("prototype_unreadable", at=("line", line)) from None
    except RecursionError, ValueError:
        # Nested deeper than the stack, or a number with more digits than Python converts.
        raise Invalid("prototype_unreadable") from None
    try:
        return Prototype.model_validate(data)
    except ValidationError as failure:
        raise Invalid("prototype_unreadable", at=failure.errors()[0]["loc"]) from None


def cells(text: str) -> list[tuple[str, int]]:
    """A row's cells as (id, span), as the prototype reads them: a span of at least 1."""
    return [cell_span(cell) for cell in (part.strip() for part in text.split(",")) if cell]


def cell_span(cell: str) -> tuple[str, int]:
    """One cell as (id, span): a span is the digits after the last star, with spaces around
    them allowed; a cell without one spans a module."""
    ident, star, count = cell.rpartition("*")
    count = count.strip()
    if not star or not count.isdecimal():
        return cell, 1
    span = max(1, int(count)) if len(count) <= DIGITS else BEYOND_ANY_RAIL
    return ident.strip(), span


def guess_kind(ident: str, device: str) -> str:
    """The kind of device the circuit's id and device text suggest: an RCBO when the text says
    so or names both a curve and a sensitivity; an RCD when its id or text says so or it has a
    sensitivity without a curve; a surge protector, a meter or an isolator by name; otherwise a
    breaker."""
    text = device.casefold()
    if "rcbo" in text:
        return "rcbo"
    if RCD_ID.match(ident.strip()) or re.search(r"\b(rcd|rccb)\b", text):
        return "rcd"
    if MILLIAMPS.search(device):
        return "rcbo" if CURVE.search(device) else "rcd"
    if re.search(r"\b(spd|surge)\b", text):
        return "spd"
    if "shelly" in text or "meter" in text:
        return "meter"
    if "switch" in text or "isolator" in text:
        return "isolator"
    return "breaker"


def rating(device: str) -> str:
    """The rating in the device text, as the prototype prints it: "B16", else "40 A"."""
    curve = CURVE.search(device)
    if curve:
        return curve.group(1) + curve.group(2)
    amps = AMPS.search(device)
    return f"{amps.group(1)} A" if amps else ""


def poles(device: str, unless: int = 1) -> int:
    """The number of poles the device text gives, ``unless`` when it gives none."""
    found = POLES.search(device)
    return int(found.group(1) or found.group(2)) if found else unless


def usable(model: type[BaseModel], field: str, value: object) -> bool:
    """Whether ``model`` takes ``value`` for ``field``, within the field's limits."""
    try:
        model.__pydantic_validator__.validate_assignment(model.model_construct(), field, value)
    except ValidationError:
        return False
    return True


def max_length(field: FieldInfo) -> int:
    """The longest text ``field`` takes."""
    return next(rule.max_length for rule in field.metadata if hasattr(rule, "max_length"))


def rcd_number(text: str, pattern: re.Pattern[str]) -> int | None:
    """The RCD number ``pattern`` finds in ``text``, or None."""
    found = pattern.match(text.strip())
    return int(found.group(1)) if found else None


def spd_type(device: str) -> str | None:
    """The surge protector type the device text gives ("Type 2" is "2"), or None."""
    found = SPD_TYPE.search(device)
    return re.sub(r"\s", "", found.group(1)) if found else None


def millimetres(value: float) -> str:
    """A length from the file as the report says it: "18.0 mm", or "not a number" for one that
    is not finite."""
    return f"{value} mm" if math.isfinite(value) else "not a number"


class Mapper:
    """Builds the document for one file, noting in ``report`` what it cannot carry over."""

    def __init__(self, data: Prototype, name: str) -> None:
        self.data = data
        self.name = name
        self.report: list[str] = []
        self.devices = 0
        #: The printer nudge the file's offset gives, by the site's field.
        self.nudge: dict[str, float] = {}
        #: The place in the file each panel, row and device of the document came from.
        self.places: dict[tuple[str | int, ...], Place] = {}
        self.circuits: dict[str, Circuit] = {}
        for circuit in data.circuits:
            folded = circuit.id.strip().casefold()
            if folded in self.circuits:
                self.report.append(
                    f"Circuit {circuit.id} appears twice; the second was not imported."
                )
            else:
                self.circuits[folded] = circuit

    def cut(self, whose: str, field: str, text: str, model: type[BaseModel] = DeviceFields) -> str:
        """``text``, cut to what ``model``'s ``field`` takes, noting it when it was longer."""
        limit = max_length(model.model_fields[field])
        if len(text) <= limit:
            return text
        words = FIELD_WORDS.get(field, field)
        self.report.append(f"{whose}: its {words} was cut to {limit} characters.")
        return text[:limit]

    def document(self) -> SiteDocument:
        """The site document for the file."""
        placed: dict[str, dict[str, Any]] = {}
        panels: dict[str, list[dict[str, Any]]] = {}
        named_rows = False
        for index, layout in enumerate(self.data.cfg.rows, 1):
            named_rows = named_rows or bool(layout.name.strip())
            panels.setdefault(layout.panel.strip(), []).append(self.row(index, layout, placed))
        if named_rows:
            self.report.append(
                "Rows have no names here; the names of the file's rows were not kept."
            )
        for folded, circuit in self.circuits.items():
            if folded not in placed:
                self.report.append(f"{circuit.id} is on no row, so it was not imported.")
        self.supplies(placed)
        self.settings(placed)
        width = self.module_width()
        document = {
            "format": FORMAT,
            "version": VERSION,
            "site": {
                "name": self.name,
                "phase_names": list(DEFAULT_PHASE_NAMES),
                "show_details": self.data.cfg.details,
                **self.nudge,
            },
            "panels": [
                {
                    "name": self.cut(f"Panel {name}", "name", name, PanelFields)
                    if name
                    else "Panel",
                    "module_width_mm": width,
                    "rows": rows,
                }
                for name, rows in panels.items()
            ],
        }
        self.locate(document)
        self.unnumber(document)
        document["cupboards"] = [{"name": CUPBOARD, "panels": document.pop("panels")}]
        try:
            return SiteDocument.model_validate(document)
        except ValidationError as failure:
            at = self.where(failure.errors()[0]["loc"])
            raise Invalid("prototype_unreadable", at=at) from None

    def locate(self, document: dict[str, Any]) -> None:
        """Note where in the file each panel, row and device of ``document`` came from."""
        for p, panel in enumerate(document["panels"]):
            rows = panel["rows"]
            self.places["cupboards", 0, "panels", p] = ["panel", rows[0]["_panel"]]
            for r, row in enumerate(rows):
                self.places["cupboards", 0, "panels", p, "rows", r] = ["row", row["_row"]]
                for d, device in enumerate(row["devices"]):
                    circuit = device["_circuit"].id
                    self.places["cupboards", 0, "panels", p, "rows", r, "devices", d] = [
                        "row", row["_row"], "circuit", circuit
                    ]  # fmt: skip

    def where(self, at: Sequence[str | int] | None) -> Place | None:
        """``at``, a place in the document, as the place in the file it came from: the panel,
        row or circuit it lies in; None for the document as a whole."""
        path = tuple(at or ())
        for end in range(len(path), 0, -1):
            place = self.places.get(path[:end])
            if place is not None:
                return place
        return None

    def module_width(self) -> float:
        """The module width the file gives, if it is one the API takes."""
        width = self.data.cfg.mw
        if usable(PanelFields, "module_width_mm", width):
            return width
        default = PanelFields.model_fields["module_width_mm"].default
        self.report.append(
            f"The module width, {millimetres(width)}, is not usable; panels have {default} mm."
        )
        return default

    def row(self, index: int, layout: RowLayout, placed: dict[str, dict[str, Any]]) -> dict:
        """One row of the document, with the devices its cells place, noting each cell that
        names no circuit or one already placed."""
        devices = []
        position = 0
        for ident, span in cells(layout.cells):
            folded = ident.casefold()
            circuit = self.circuits.get(folded)
            if ident in GAPS:
                pass
            elif not ident:
                self.report.append(
                    f"Row {index}: a cell spanning {span} modules has no circuit's id; "
                    "its place was left empty."
                )
            elif circuit is None:
                self.report.append(
                    f"Row {index}: {ident} is not one of the file's circuits; "
                    "its place was left empty."
                )
            elif folded in placed:
                self.report.append(
                    f"Row {index}: {circuit.id} is placed twice; the second place was left empty."
                )
            else:
                device = self.device(circuit, position, span)
                placed[folded] = device
                devices.append(device)
            position += span
        height = layout.h
        if not usable(RowFields, "label_height_mm", height):
            height = RowFields.model_fields["label_height_mm"].default
            self.report.append(
                f"Row {index}: the label height, {millimetres(layout.h)}, is not usable; "
                f"it has {height} mm."
            )
        return {
            "modules": max(position, 1),
            "label_height_mm": height,
            "print": layout.print,
            "devices": devices,
            "_row": index,
            "_panel": layout.panel.strip(),
        }

    def device(self, circuit: Circuit, position: int, span: int) -> dict[str, Any]:
        """A circuit as a device at ``position``, its kind, rating, poles and sensitivity
        guessed from its device text, and its phase from ``phase``."""
        ident = circuit.id.strip()
        text = circuit.device.strip()
        kind = guess_kind(ident, text)
        name = circuit.name.strip()
        current = circuit.current.strip()
        if not name and current.casefold() != NO_LABEL:
            name = current[:1].upper() + current[1:]
        elif current and current.casefold() not in {NO_LABEL, name.casefold()}:
            self.report.append(f"{ident}: its old label text, “{current}”, was not kept.")
        details = circuit.details.strip()
        if details.casefold() == name.casefold():
            details = ""
        # Text with a sensitivity is always guessed to be an RCD or an RCBO.
        found = MILLIAMPS.search(text)
        sensitivity = int(found.group(1)) if found else None
        if sensitivity is not None and not usable(DeviceFields, "sensitivity_ma", sensitivity):
            self.report.append(f"{ident}: its sensitivity of {sensitivity} mA was not kept.")
            sensitivity = None
        count = poles(text, 2 if kind == "rcd" else 1)
        phase = self.phase(ident, circuit.phase.strip())
        if phase == THREE_PHASE:
            # All three phases take three poles at least, whatever the text says.
            count = max(count, THREE_PHASE_POLES)
        elif phase is not None and count >= THREE_PHASE_POLES:
            self.report.append(
                f"{ident}: its phase {phase} is one phase, but it has {count} poles; "
                "it was left unset."
            )
            phase = None
        self.devices += 1
        return {
            "key": f"d{self.devices}",
            "position": position,
            "span": span,
            "kind": kind,
            "poles": count,
            "rating": rating(text),
            "sensitivity_ma": sensitivity,
            "spd_type": spd_type(text) if kind == "spd" else None,
            "make_model": self.cut(ident, "make_model", text),
            "label": self.cut(ident, "label", ident),
            "name": self.cut(ident, "name", name),
            "details": self.cut(ident, "details", details),
            "phase": phase,
            "_circuit": circuit,
        }

    def phase(self, ident: str, phase: str) -> str | None:
        """The circuit's phase as one of the site's, or None, noting a phase it cannot place."""
        for known in [*DEFAULT_PHASE_NAMES, THREE_PHASE]:
            if phase.casefold() == known.casefold():
                return known
        if phase not in NOTHING:
            self.report.append(
                f"{ident}: its phase “{phase}” is not one of L1, L2, L3 or 3-phase; "
                "it was left unset."
            )
        return None

    def supplies(self, placed: dict[str, dict[str, Any]]) -> None:
        """Feed each device from the RCD its ``prot`` names, noting any other protection it
        names that is not its own, and any link that would close a loop of RCDs feeding each
        other."""
        rcds = self.rcds(placed)
        reported = set()
        for device in placed.values():
            circuit: Circuit = device["_circuit"]
            prot = BRACKETED.sub("", circuit.prot).strip()
            number = rcd_number(prot, RCD_PROT)
            supply = rcds.get(number) if number is not None else None
            if supply is not None and supply is not device and feeds(device, supply):
                self.report.append(
                    f"{circuit.id}: protected by “{circuit.prot}”, which is fed through "
                    f"{circuit.id} itself; set what it is fed from in the editor."
                )
                reported.add(circuit.id)
            elif supply is not None and supply is not device:
                device["supply"] = supply["key"]
                device["_supply"] = supply
            elif prot in NOTHING or (
                prot.casefold().startswith("own") and device["kind"] == "rcbo"
            ):
                pass
            else:
                self.report.append(
                    f"{circuit.id}: protected by “{circuit.prot}”, which is not another "
                    "of the file's RCDs; set what it is fed from in the editor."
                )
                reported.add(circuit.id)
        unfed = [
            device["_circuit"].id
            for device in placed.values()
            if device["kind"] in HEADS and "supply" not in device
            and device["_circuit"].id not in reported
        ]  # fmt: skip
        if unfed:
            each = "it is" if len(unfed) == 1 else "each is"
            self.report.append(
                f"Nothing in the file feeds {words(unfed)}; set what {each} fed from in the editor."
            )
        for device in placed.values():
            self.match_supply_phase(device)

    def rcds(self, placed: dict[str, dict[str, Any]]) -> dict[int, dict[str, Any]]:
        """The file's devices by the RCD number in their id ("RCD 2"), noting each that has the
        number of one before it, which keeps the number."""
        rcds: dict[int, dict[str, Any]] = {}
        for device in placed.values():
            ident = device["_circuit"].id
            number = rcd_number(ident, RCD_ID)
            if number is None:
                continue
            first = rcds.setdefault(number, device)
            if first is not device:
                self.report.append(
                    f"{ident} has the same number as {first['_circuit'].id}; protection and "
                    f"colours naming RCD {number} go to {first['_circuit'].id}."
                )
        return rcds

    def match_supply_phase(self, device: dict[str, Any]) -> None:
        """Leave a device's phase unset, noting it, when it is a single phase other than the
        single phase of the RCD it is fed from, so it takes that one."""
        phase = device["phase"]
        theirs = supply_phase(device.get("_supply"))
        if phase in (None, THREE_PHASE) or theirs in (None, THREE_PHASE) or phase == theirs:
            return
        circuit: Circuit = device["_circuit"]
        supply: Circuit = device["_supply"]["_circuit"]
        self.report.append(
            f"{circuit.id}: its phase {phase} is not that of {supply.id}, {theirs}, which it is "
            f"fed from; it takes {theirs}."
        )
        device["phase"] = None

    def settings(self, placed: dict[str, dict[str, Any]]) -> None:
        """Carry the RCDs' colours over, the "Own RCD" colour to every RCBO and the printer offset
        to the site's nudge, and note the settings and colours that have no place here."""
        by_number = {}
        for device in placed.values():
            number = rcd_number(device["_circuit"].id, RCD_ID)
            if number is not None and device["kind"] in PROTECTIVE_KINDS:
                by_number.setdefault(number, device)
        for group, colour in self.data.cfg.colors.items():
            number = rcd_number(group, RCD_ID)
            if not re.fullmatch(r"#[0-9a-fA-F]{6}", colour):
                self.report.append(
                    f"The colour of {group}, “{colour}”, is not a colour as #rrggbb; "
                    "it was not kept."
                )
            elif number is not None and number in by_number:
                by_number[number]["colour"] = colour
            elif group.strip().casefold() == "own rcd":
                for device in placed.values():
                    if device["kind"] == "rcbo":
                        device["colour"] = colour
            else:
                self.report.append(f"The colour of {group} has no RCD to go on; it was not kept.")
        if self.data.cfg.warn:
            self.report.append(
                "The warning sticker is not a setting here: panels get it when a power source "
                "is connected behind them, so add the sources as supply equipment."
            )
        cfg = self.data.cfg
        for field, way, offset in (
            ("nudge_x_mm", "across", cfg.offX),
            ("nudge_y_mm", "down", cfg.offY),
        ):
            if usable(SiteFields, field, offset):
                self.nudge[field] = offset
            else:
                self.report.append(
                    f"The printer offset {way}, {millimetres(offset)}, is not usable; "
                    "it was left at 0 mm."
                )

    def unnumber(self, document: dict[str, Any]) -> None:
        """Drop each label the cupboard's numbering gives the device anyway, so it keeps its
        number if the cupboard changes; and the working fields."""
        for panel in document["panels"]:
            for row in panel["rows"]:
                del row["_row"], row["_panel"]
        panels, rows, devices = [], [], []
        for p, panel in enumerate(document["panels"]):
            panels.append(SimpleNamespace(id=p, numbering="sequential", cupboard_id=0))
            for r, row in enumerate(panel["rows"]):
                row_id = len(rows)
                rows.append(
                    SimpleNamespace(id=row_id, panel_id=p, position=r, modules=row["modules"])
                )
                for device in row["devices"]:
                    item = SimpleNamespace(
                        id=len(devices),
                        row_id=row_id,
                        position=device["position"],
                        kind=device["kind"],
                    )
                    devices.append((device, item))
        topology = Topology(DEFAULT_PHASE_NAMES, panels, rows, (item for _, item in devices), ())
        for device, item in devices:
            if topology.number(item.id) == device["label"]:
                device["label"] = None
            del device["_circuit"]
            device.pop("_supply", None)


def supply_phase(supply: dict[str, Any] | None) -> str | None:
    """The phase of a device of the document being made, as its own or "3-phase" for three
    poles or more, else as the device it is fed from is on; None when nothing says. The links
    made close no loop."""
    while supply is not None:
        if supply["phase"] is not None:
            return supply["phase"]
        if supply["poles"] >= THREE_PHASE_POLES:
            return THREE_PHASE
        supply = supply.get("_supply")
    return None


def words(items: Sequence[str]) -> str:
    """``items`` as a list in a sentence: "A", "A and B", "A, B and C"."""
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} and {items[-1]}"


def feeds(device: dict[str, Any], supply: dict[str, Any]) -> bool:
    """Whether ``device`` is on the chain ``supply`` is fed through, by the links made so far."""
    current: dict[str, Any] | None = supply
    while current is not None:
        if current is device:
            return True
        current = current.get("_supply")
    return False


@dataclass
class Reading:
    """The prototype's file as a document, the report of what it could not carry over, and the
    mapper that made it, which says where in the file a place in the document came from."""

    document: SiteDocument
    report: list[str]
    mapper: Mapper

    def where(self, at: Sequence[str | int] | None) -> Place | None:
        """``at``, a place in the document, as the place in the file it came from."""
        return self.mapper.where(at)


def read_prototype(text: str, name: str) -> Reading:
    """The prototype's data file as a document for a site called ``name``, with the report of
    what it could not carry over."""
    mapper = Mapper(parse(text), name)
    return Reading(mapper.document(), mapper.report, mapper)
