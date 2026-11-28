#!/usr/bin/env python3
"""Theme fixture for tie-dev themeshot: many highlight token kinds."""
import re
from dataclasses import dataclass, field

PATTERN = re.compile(r"^(?P<key>\w+)\s*=\s*(?P<value>.+)$")
LIMIT = 0x40  # hex number


@dataclass
class Entry:
    key: str
    value: float = 0.5
    tags: list[str] = field(default_factory=list)

    def label(self, width: int = 12) -> str:
        # f-string with an escape
        return f"{self.key:<{width}}\t{self.value!r}"


def parse(lines: list[str], strict: bool = True) -> dict[str, Entry]:
    out: dict[str, Entry] = {}
    for n, line in enumerate(lines, start=1):
        if (m := PATTERN.match(line)) is None:
            if strict:
                raise ValueError(f"line {n}: {line!r}")
            continue
        out[m["key"]] = Entry(m["key"], float(m["value"]))
    return out if len(out) < LIMIT else {}


if __name__ == "__main__":
    print(parse(["a = 1", "b = 2.5"], strict=False), None, True)
