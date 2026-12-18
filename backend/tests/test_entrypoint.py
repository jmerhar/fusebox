"""The container's entrypoint: migrations, the schema check, then the app."""

import os
import sqlite3
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).parents[2]
ENTRYPOINT = ROOT / "bin" / "entrypoint.sh"


def run_entrypoint(data_dir: Path, tmp_path: Path) -> subprocess.CompletedProcess[str]:
    """Run the entrypoint against ``data_dir``, with a ``python`` that runs alembic for real and
    says it would serve instead of serving."""
    shim = tmp_path / "bin"
    shim.mkdir(exist_ok=True)
    python = shim / "python"
    python.write_text(
        "#!/bin/sh\n"
        'if [ "$1 $2" = "-m fusebox" ]; then echo "serving"; exit 0; fi\n'
        f'exec "{sys.executable}" "$@"\n'
    )
    python.chmod(0o755)
    env = {
        **os.environ,
        "APP_DIR": str(ROOT / "backend"),
        "DATA_DIR": str(data_dir),
        "PATH": f"{shim}{os.pathsep}{os.environ['PATH']}",
    }
    return subprocess.run(
        ["sh", str(ENTRYPOINT)], env=env, capture_output=True, text=True, timeout=120, check=False
    )


def test_a_database_the_migrations_bring_up_to_date_is_served(
    data_dir: Path, tmp_path: Path
) -> None:
    started = run_entrypoint(data_dir, tmp_path)
    assert started.returncode == 0, started.stderr
    assert started.stdout.splitlines()[-1] == "serving"


def test_a_schema_that_differs_from_the_models_stops_the_container(
    data_dir: Path, tmp_path: Path
) -> None:
    assert run_entrypoint(data_dir, tmp_path).returncode == 0
    connection = sqlite3.connect(data_dir / "fusebox.db")
    try:
        connection.execute("ALTER TABLE site ADD COLUMN made_by_hand TEXT")
    finally:
        connection.close()

    stopped = run_entrypoint(data_dir, tmp_path)
    assert stopped.returncode == 1
    assert "serving" not in stopped.stdout
    assert "does not match this version's models" in stopped.stderr
