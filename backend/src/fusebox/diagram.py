"""The single-line wiring diagram of a site, laid out from its supply graph.

Everything the diagram says about the model comes from ``Topology``: what feeds what, which
links are cables between places, which cross phases, what is backed up. This module adds only
geometry, in the same units as the SVG the interface draws (CSS pixels), and nothing in it
depends on ids or on the order records were made in, apart from the last tie-break between two
nodes of the same kind and name.

The layout is a tidy tree, top down from each grid connection:

- every element sits on the row of its depth in the supply graph, in a column (a *slot*) of
  its own; a parent is centred over its first and last child's columns, and sibling subtrees
  take disjoint ranges of columns, so no two boxes or lines from different subtrees meet;
- a parent's *leaves* (children that feed nothing, are wired inside the same panel and cross no
  phases) hang in one column beneath it, one under the other, joined by a spine on their left;
  that keeps a row of circuits behind an RCD one column wide instead of one column each;
- a power source that feeds nothing and crosses no phases is drawn beside what it is connected
  into: the sources of one element stand in a column of their own right of its subtree, from
  its row down, joined to its right side;
- elements whose supply does not lead to a grid connection are not drawn; they are listed apart
  as unconnected.
"""

from __future__ import annotations

import math
import unicodedata
from dataclasses import dataclass, field
from typing import Literal

from .topology import SOURCE_KINDS, Ref, Topology

#: How a box is placed: on its row, hung in its parent's column of leaves, or beside what it is
#: connected into.
type Placement = Literal["tree", "stack", "beside"]
#: What a line stands for: wiring inside a panel, a cable between places, a source's connection.
type EdgeKind = Literal["wire", "cable", "source"]

#: A box's size.
BOX_WIDTH = 184.0
BOX_HEIGHT = 72.0
#: The horizontal distance between two columns' centres, at the least.
SLOT = BOX_WIDTH + 40.0
#: The vertical distance between two leaves hung in one column.
STACK = BOX_HEIGHT + 8.0
#: The vertical distance between two rows' tops, at the least: two leaves' worth. It is always a
#: whole number of ``STACK``, so every box's top lies on one grid of it and the drawing can be
#: cut across between any two lines of it.
ROW = 2 * STACK
#: How far a hung leaf sits right of its column, leaving room for the spine on its left.
INDENT = 16.0
#: Where the spine of hung leaves runs, right of the column's left edge.
SPINE = 4.0
#: The size of a crossed feed's phase label, the width of a character of the interface's
#: monospaced face as a share of its size, and the distance between two lines of the label.
LABEL_FONT = 10.0
CHAR_WIDTH = 0.6
LABEL_LINE = 1.2 * LABEL_FONT
#: The room the left margin keeps for a phase label, at the least.
LABEL_ROOM = BOX_WIDTH / 2 + 8.0
#: The space between a phase label and the lines around it.
LABEL_CLEARANCE = 4.0
#: The space between a line and a phase label beside it.
LABEL_OFFSET = 6.0
#: The empty border around the drawing; the left one also leaves room for a phase label.
MARGIN = 32.0
TOP = MARGIN
#: How far a backed-up region reaches past the boxes it shades.
PAD = 8.0
#: The order nodes are drawn in among their siblings.
NODE_ORDER = (
    "grid",
    "meter",
    "backup_unit",
    "switch",
    "inverter",
    "microinverters",
    "battery",
    "generator",
    "other",
)


#: What joins a character to the one before it in what a reader sees as one: combining marks,
#: emoji skin tones and tag characters, and a zero-width joiner before a symbol (an emoji).
MARKS = frozenset({"Mn", "Mc", "Me"})
SKIN_TONES = ("\U0001f3fb", "\U0001f3ff")
TAGS = ("\U000e0020", "\U000e007f")
JOINER = "\u200d"
#: The emoji selector, and the letters two of which make a flag.
EMOJI_SELECTOR = "\ufe0f"
REGIONAL = ("\U0001f1e6", "\U0001f1ff")
#: The characters from U+1F000 to U+1F2FF drawn as emoji without a selector; the rest of those
#: blocks are drawn as text.
SUPPLEMENT_EMOJI = frozenset(
    {
        0x1F004, 0x1F0CF, 0x1F18E, *range(0x1F191, 0x1F19B), 0x1F201, 0x1F21A, 0x1F22F,
        *range(0x1F232, 0x1F237), *range(0x1F238, 0x1F23B), 0x1F250, 0x1F251,
    }
)  # fmt: skip
#: Wide symbols among the emoji that are drawn as text: the Yijing trigrams and digrams.
TEXT_SYMBOLS = frozenset({*range(0x2630, 0x2638), *range(0x268A, 0x2690)})


def graphemes(text: str) -> list[str]:
    """``text`` as the characters a reader sees, near enough for fitting: a flag's two letters,
    or a character with the marks, skin tones and tags after it and the symbols joined to it;
    anything else one by one. The interface's ``diagram.ts`` splits text the same way."""
    found: list[str] = []
    index = 0
    while index < len(text):
        char = text[index]
        end = index + 1
        if _within(char, REGIONAL) and _within(text[end : end + 1], REGIONAL):
            end += 1
        elif unicodedata.category(char) not in MARKS and char != JOINER:
            while end < len(text):
                follower = text[end]
                if (
                    unicodedata.category(follower) in MARKS
                    or _within(follower, SKIN_TONES)
                    or _within(follower, TAGS)
                ):
                    end += 1
                elif (
                    follower == JOINER
                    and unicodedata.category(text[end + 1 : end + 2] or " ") == "So"
                ):
                    end += 2
                else:
                    break
        found.append(text[index:end])
        index = end
    return found


def cells(text: str) -> float:
    """How many character cells ``text`` takes in a monospaced face, as the interface counts
    them, a seen character (``graphemes``) at a time: two and a half for an emoji, which a
    colour font draws a little wider than two cells (a flag, a character with the emoji
    selector, or one drawn as an emoji without it); two for an East Asian wide or full-width
    character; none for characters that draw nothing (a joiner, a soft hyphen); one for anything
    else."""
    return sum(_grapheme_cells(grapheme) for grapheme in graphemes(text))


def _grapheme_cells(grapheme: str) -> float:
    """How many cells one seen character takes (``cells``)."""
    if all(unicodedata.category(char) == "Cf" for char in grapheme):
        return 0
    if any(
        char == EMOJI_SELECTOR or _within(char, REGIONAL) or _is_emoji(char) for char in grapheme
    ):
        return 2.5
    return 2 if unicodedata.east_asian_width(grapheme[0]) in {"W", "F"} else 1


def _is_emoji(char: str) -> bool:
    """Whether ``char`` is drawn as an emoji without the selector: a wide symbol among the
    emoji, from U+2300 to U+2BFF or from U+1F000 on."""
    point = ord(char)
    if 0x1F000 <= point < 0x1F300:
        return point in SUPPLEMENT_EMOJI
    return (
        point not in TEXT_SYMBOLS
        and (0x2300 <= point <= 0x2BFF or point >= 0x1F300)
        and unicodedata.category(char) in {"So", "Sk", "Sm"}
        and unicodedata.east_asian_width(char) == "W"
    )


def _within(char: str, bounds: tuple[str, str]) -> bool:
    """Whether ``char`` is one character from ``bounds[0]`` to ``bounds[1]``."""
    return len(char) == 1 and bounds[0] <= char <= bounds[1]


def label_size(crossed: list[tuple[str, str]]) -> tuple[float, float]:
    """The size of a crossed feed's phase label: a line for each pair, "supply→own", as wide as
    the longest."""
    widest = max(cells(f"{supply}→{own}") for own, supply in crossed)
    return widest * LABEL_FONT * CHAR_WIDTH, len(crossed) * LABEL_LINE


@dataclass(frozen=True)
class Grid:
    """The spacing of one diagram's columns and rows: wider columns for a wide phase label, and
    rows further apart for a tall one, so a label overlaps nothing."""

    left: float
    slot: float
    row: float

    @property
    def gap(self) -> float:
        """The space between two rows of boxes, where the lines between them run."""
        return self.row - BOX_HEIGHT

    @classmethod
    def around(cls, labels: list[tuple[float, float]]) -> Grid:
        """The spacing that leaves room for labels of these sizes.

        A label stands right-aligned beside the line into its box, under the line it branches
        from, so it reaches left towards the column before: the columns stand far enough apart
        for it to clear a leaf hung in that column, and the left margin far enough out for it to
        clear the edge. It must fit between the two lines of clearance in the lower half of the
        gap; rows move apart by whole leaves until it does.
        """
        width = max((size[0] for size in labels), default=0.0)
        height = max((size[1] for size in labels), default=0.0)
        reach = LABEL_OFFSET + max(width, LABEL_ROOM) - BOX_WIDTH / 2
        slot = max(SLOT, LABEL_OFFSET + width + LABEL_CLEARANCE + INDENT + BOX_WIDTH / 2)
        needed = BOX_HEIGHT + 2 * (height + 2 * LABEL_CLEARANCE)
        return cls(MARGIN + reach, slot, max(ROW, math.ceil(needed / STACK) * STACK))


@dataclass(frozen=True)
class Rect:
    """A rectangle: its top-left corner and size."""

    x: float
    y: float
    width: float
    height: float


@dataclass(frozen=True)
class Box:
    """Where an element is drawn.

    ``placement`` is "tree" for an element on its row, "stack" for a leaf hung under its
    parent, and "beside" for a source drawn beside what it is connected into.
    """

    ref: Ref
    rect: Rect
    placement: Placement


@dataclass(frozen=True)
class Edge:
    """The line of one supply link, from ``parent`` to ``child``, as a polyline.

    ``kind`` is "source" for a source's connection, "cable" for a feed between two places
    (``Topology.is_feed``), and "wire" for wiring inside a panel. ``crossed`` holds the phases
    the link crosses, and ``label`` the room kept for saying so, when there are any.
    """

    child: Ref
    parent: Ref
    kind: EdgeKind
    points: tuple[tuple[float, float], ...]
    crossed: tuple[tuple[str, str], ...]
    label: Rect | None


@dataclass(frozen=True)
class Region:
    """A shaded rectangle over part of what a backup unit keeps supplied."""

    backup_unit: int
    rect: Rect


@dataclass(frozen=True)
class Diagram:
    """A site's diagram: its size, boxes, lines and shaded regions, what is not drawn, and
    whether the site has a power source, which can keep parts of it live with the grid off."""

    width: float
    height: float
    boxes: tuple[Box, ...]
    edges: tuple[Edge, ...]
    regions: tuple[Region, ...]
    unconnected: tuple[Ref, ...]
    power_sources: bool


@dataclass
class _Frame:
    """An element on the layout's walk: where its subtree starts, its children by how they are
    drawn (as subtrees of their own, hung in a column beneath it, or beside it), and its
    branches laid out so far: how many, their centre columns, and the next free column."""

    ref: Ref
    depth: int
    start: float
    branches: list[Ref]
    hung: list[Ref]
    beside: list[Ref]
    next: int = 0
    centres: list[float] = field(default_factory=list)
    cursor: float = field(init=False)

    def __post_init__(self) -> None:
        self.cursor = self.start


@dataclass
class _Spot:
    """An element's place before it is turned into coordinates: its column, row, and for a
    hung leaf its place in the column."""

    slot: float
    depth: int
    placement: Placement
    index: int = 0


class _Layout:
    """One run of the layout over a topology."""

    def __init__(self, topology: Topology) -> None:
        self.t = topology
        self.spots: dict[Ref, _Spot] = {}
        self.grid = Grid.around([])

    def labelled(self) -> list[Ref]:
        """The placed elements whose line carries a phase label: those on a row of their own
        whose link crosses phases (a hung leaf or a source beside its connection crosses none)."""
        return [
            ref
            for ref, spot in self.spots.items()
            if spot.placement == "tree" and self.t.crossed_phases(ref)
        ]

    def order(self, refs: list[Ref]) -> list[Ref]:
        """Siblings in drawing order: nodes by kind, name and id, then devices as given (the
        topology lists them in rail order)."""
        nodes = sorted((ref for ref in refs if ref[0] == "node"), key=self.node_key)
        return [*nodes, *(ref for ref in refs if ref[0] == "device")]

    def node_key(self, ref: Ref) -> tuple[int, str, int]:
        """Where a node sorts among others."""
        node = self.t.nodes[ref[1]]
        rank = NODE_ORDER.index(node.kind) if node.kind in NODE_ORDER else len(NODE_ORDER)
        return (rank, node.name, node.id)

    def is_source(self, ref: Ref) -> bool:
        """Whether ``ref`` is a node that generates or stores power."""
        return ref[0] == "node" and self.t.nodes[ref[1]].kind in SOURCE_KINDS

    def hangs(self, ref: Ref) -> bool:
        """Whether ``ref`` is hung in its parent's column of leaves."""
        return not (
            self.t.children(ref)
            or self.is_source(ref)
            or self.t.is_feed(ref)
            or self.t.crossed_phases(ref)
        )

    def place(self, root: Ref, start: float) -> float:
        """Lay out ``root``'s subtree on the top row from column ``start``, and give the first
        column after it.

        Each element's branches come first, each a subtree of its own, then the column of its
        leaves; the element is centred over them, and the sources beside it take the column
        after them. The walk keeps its own stack, so a chain of any length is laid out.
        """
        stack = [_Frame(root, 0, start, *self.split(root))]
        while True:
            frame = stack[-1]
            if frame.next < len(frame.branches):
                branch = frame.branches[frame.next]
                stack.append(_Frame(branch, frame.depth + 1, frame.cursor, *self.split(branch)))
                continue
            centre, end = self.finish(frame)
            stack.pop()
            if not stack:
                return end
            parent = stack[-1]
            parent.centres.append(centre)
            parent.cursor = end
            parent.next += 1

    def split(self, ref: Ref) -> tuple[list[Ref], list[Ref], list[Ref]]:
        """``ref``'s children in drawing order, as its branches, its hung leaves and the
        sources beside it."""
        children = self.order(self.t.children(ref))
        beside = [child for child in children if self.beside(child)]
        hung = [child for child in children if child not in beside and self.hangs(child)]
        branches = [child for child in children if child not in beside and child not in hung]
        return branches, hung, beside

    def finish(self, frame: _Frame) -> tuple[float, float]:
        """Place an element whose branches are laid out, with its leaves and the sources beside
        it: its centre column, and the first column after its subtree."""
        cursor, centres = frame.cursor, frame.centres
        if frame.hung:
            for index, leaf in enumerate(frame.hung):
                self.spots[leaf] = _Spot(cursor, frame.depth + 1, "stack", index)
            centres.append(cursor)
            cursor += 1
        centre = (centres[0] + centres[-1]) / 2 if centres else frame.start
        self.spots[frame.ref] = _Spot(centre, frame.depth, "tree")
        if frame.beside:
            column = max(cursor, centre + 1)
            for index, source in enumerate(frame.beside):
                self.spots[source] = _Spot(column, frame.depth, "beside", index)
            cursor = column + 1
        return centre, max(cursor, centre + 1)

    def beside(self, ref: Ref) -> bool:
        """Whether ``ref`` is a source drawn beside what it is connected into: one that feeds
        nothing and crosses no phases."""
        return self.is_source(ref) and not self.t.children(ref) and not self.t.crossed_phases(ref)

    def rect(self, spot: _Spot) -> Rect:
        """The box an element at ``spot`` is drawn in: hung leaves and sources beside their
        connection stand indented in their column, one under the other."""
        x = self.grid.left + spot.slot * self.grid.slot
        y = TOP + spot.depth * self.grid.row
        if spot.placement == "tree":
            return Rect(x, y, BOX_WIDTH, BOX_HEIGHT)
        return Rect(x + INDENT, y + spot.index * STACK, BOX_WIDTH, BOX_HEIGHT)


def layout(topology: Topology) -> Diagram:
    """The diagram of the site ``topology`` describes."""
    run = _Layout(topology)
    roots = sorted(
        (
            ("node", node.id)
            for node in topology.nodes.values()
            if node.kind == "grid" and topology.parent(("node", node.id)) is None
        ),
        key=run.node_key,
    )
    cursor = 0.0
    for root in roots:
        cursor = run.place(root, cursor)
    run.grid = Grid.around([label_size(topology.crossed_phases(ref)) for ref in run.labelled()])

    boxes = {ref: Box(ref, run.rect(spot), spot.placement) for ref, spot in run.spots.items()}
    edges = [_edge(topology, run.grid, boxes, ref) for ref in boxes if ref not in roots]
    every: list[Ref] = [
        *(("device", device.id) for device in topology.rail_order()),
        *run.order([("node", ident) for ident in topology.nodes]),
    ]
    order = {ref: index for index, ref in enumerate(every)}
    drawn = sorted(boxes.values(), key=lambda box: order[box.ref])
    regions = _regions(topology, boxes, [box.ref for box in drawn])
    rects = [box.rect for box in drawn] + [edge.label for edge in edges if edge.label]
    return Diagram(
        width=max((rect.x + rect.width for rect in rects), default=0.0) + MARGIN,
        height=max((rect.y + rect.height for rect in rects), default=0.0) + MARGIN,
        boxes=tuple(drawn),
        edges=tuple(sorted(edges, key=lambda edge: order[edge.child])),
        regions=tuple(regions),
        unconnected=tuple(ref for ref in every if ref not in boxes),
        power_sources=topology.has_source(),
    )


def _edge(topology: Topology, grid: Grid, boxes: dict[Ref, Box], ref: Ref) -> Edge:
    """The line from what ``ref`` is fed from to ``ref``, and its phase label, centred in the
    lower half of the gap."""
    parent = topology.parent(ref)
    assert parent is not None  # only a root has no parent, and roots have no edge
    child, above = boxes[ref], boxes[parent].rect
    box = child.rect
    centre, top = box.x + box.width / 2, box.y
    crossed = tuple(topology.crossed_phases(ref))
    label: Rect | None = None
    spine = box.x - INDENT + SPINE
    middle = top + box.height / 2
    if child.placement == "beside":
        level = above.y + above.height / 2
        points = [(above.x + above.width, level), (spine, level), (spine, middle), (box.x, middle)]
    else:
        bus = above.y + above.height + grid.gap / 2
        drop = above.x + above.width / 2
        points = [(drop, above.y + above.height), (drop, bus)]
        if child.placement == "stack":
            points += [(spine, bus), (spine, middle), (box.x, middle)]
        else:
            points += [(centre, bus), (centre, top)]
            if crossed:
                width, height = label_size(list(crossed))
                label = Rect(
                    centre - LABEL_OFFSET - width,
                    bus + (grid.gap / 2 - height) / 2,
                    width,
                    height,
                )
    kind: EdgeKind = "wire"
    if ref[0] == "node" and topology.nodes[ref[1]].kind in SOURCE_KINDS:
        kind = "source"
    elif topology.is_feed(ref):
        kind = "cable"
    return Edge(ref, parent, kind, _simplified(points), crossed, label)


def _simplified(points: list[tuple[float, float]]) -> tuple[tuple[float, float], ...]:
    """A polyline without repeated points or points in the middle of a straight run."""
    kept: list[tuple[float, float]] = []
    for point in points:
        if kept and kept[-1] == point:
            continue
        if len(kept) >= 2:
            (ax, ay), (bx, by) = kept[-2], kept[-1]
            if (ax == bx == point[0]) or (ay == by == point[1]):
                kept[-1] = point
                continue
        kept.append(point)
    return tuple(kept)


def _regions(topology: Topology, boxes: dict[Ref, Box], order: list[Ref]) -> list[Region]:
    """The shaded regions over what each drawn backup unit keeps supplied: one over what hangs
    below it, one over the sources beside it. Columns belong to one subtree each, so neither
    covers anything the unit does not supply."""
    regions: list[Region] = []
    units = [
        ref for ref in order if ref[0] == "node" and topology.nodes[ref[1]].kind == "backup_unit"
    ]
    for unit in units:
        fed = topology.downstream(unit)
        behind = [box for ref, box in boxes.items() if ref in fed]
        beside = [
            box for box in behind if box.placement == "beside" and topology.parent(box.ref) == unit
        ]
        below = [box for box in behind if box not in beside]
        for part in (below, beside):
            if part:
                regions.append(Region(unit[1], _around([box.rect for box in part])))
    return regions


def _around(rects: list[Rect]) -> Rect:
    """The rectangle around ``rects``, ``PAD`` further out on every side."""
    left = min(rect.x for rect in rects) - PAD
    top = min(rect.y for rect in rects) - PAD
    right = max(rect.x + rect.width for rect in rects) + PAD
    bottom = max(rect.y + rect.height for rect in rects) + PAD
    return Rect(left, top, right - left, bottom - top)
