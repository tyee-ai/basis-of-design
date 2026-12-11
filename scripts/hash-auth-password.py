#!/usr/bin/env python3
"""Print a scrypt hash for BOD_AUTH_PASSWORD_HASH or BOD_AUTH_PASSWORD_HASH_2.

Reads one password from stdin. The password is not written anywhere; stdout
receives only the hash.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))

from auth import format_password_hash  # noqa: E402


def main() -> None:
    line = sys.stdin.readline()
    if line.endswith("\n"):
        line = line[:-1]
    if line.endswith("\r"):
        line = line[:-1]
    if not line:
        sys.stderr.write("password was empty\n")
        sys.exit(1)
    sys.stdout.write(format_password_hash(line) + "\n")


if __name__ == "__main__":
    main()
