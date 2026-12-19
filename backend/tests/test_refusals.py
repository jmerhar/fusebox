"""Every refusal code the API can answer with has a sentence in the interface's errors.ts, and
the limits its sentences name are the backend's."""

import re
from pathlib import Path

from jigkit.refusals import NOT_AUTHENTICATED

from fusebox import validation

#: The backend's source, and the interface's table of sentences.
SOURCE = Path(__file__).parents[1] / "src" / "fusebox"
ERRORS_TS = Path(__file__).parents[2] / "frontend" / "src" / "lib" / "errors.ts"
#: The codes that come from jigkit rather than fusebox's own source: the session dependency's,
#: the write guard's, and the interface client's for a body FastAPI could not validate.
FROM_JIGKIT = {NOT_AUTHENTICATED, "missing_write_header", "foreign_origin", "invalid"}


def raised_codes() -> set[str]:
    """Every code fusebox's source raises: ``Invalid("…")`` and ``HTTPException(status, "…")``."""
    codes: set[str] = set()
    for path in SOURCE.rglob("*.py"):
        text = path.read_text()
        codes.update(re.findall(r'Invalid\(\s*"([a-z_]+)"', text))
        codes.update(re.findall(r'HTTPException\(\s*status\.\w+,\s*"([a-z_]+)"', text))
    return codes


def sentence_codes() -> set[str]:
    """The codes errors.ts has a sentence for."""
    table = re.search(r"BY_CODE[^{]*\{(.*?)\n\};", ERRORS_TS.read_text(), re.DOTALL)
    assert table is not None
    return set(re.findall(r"^\s*([a-z_]+):", table.group(1), re.MULTILINE))


def test_every_refusal_code_has_a_sentence() -> None:
    raised = raised_codes()
    # The scan finds the codes of every kind of refusal, so a broken pattern cannot pass empty.
    assert {"supply_cycle", "not_found", "site_changed", "password_too_short"} <= raised
    assert sorted((raised | FROM_JIGKIT) - sentence_codes()) == []


def test_the_limits_the_sentences_name_are_the_backends() -> None:
    text = ERRORS_TS.read_text()
    limits = dict(re.findall(r"^export const (MAX_\w+) = (\d+);$", text, re.MULTILINE))
    names = ("MAX_DEVICES", "MAX_NODES", "MAX_CUPBOARDS", "MAX_PANELS", "MAX_STICKERS", "MAX_ROWS")
    assert limits == {name: str(getattr(validation, name)) for name in names}
    assert all(f"${{{name}}}" in text for name in names)
