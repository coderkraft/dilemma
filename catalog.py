"""Read and validate the Polish source tables shared by the website and printer."""
import csv
from functools import lru_cache
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
ART = ROOT / "graphics"
GROUPS = ("role", "strategy", "phase", "theme", "audiences", "labels")
OPTION_KEYS = tuple(f"option_{letter}" for letter in "abcd")
CARD_COLUMNS = ("id", "title", "scenario", *OPTION_KEYS, "expert_comment", *GROUPS)
RULE_COLUMNS = ("side", "title", "heading_1", "body_1", "heading_2", "body_2")


def read_table(path, columns):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        if not reader.fieldnames or len(reader.fieldnames) != len(columns) or set(reader.fieldnames) != set(columns):
            raise ValueError(f"{path}: expected columns {', '.join(columns)}")
        rows = []
        for row in reader:
            if None in row or any(value is None or not value.strip() for value in row.values()):
                raise ValueError(f"{path}, line {reader.line_num}: missing or extra field")
            rows.append(row)
    if not rows:
        raise ValueError(f"{path}: empty table")
    return rows


@lru_cache(maxsize=1)
def categories():
    result = {family: {} for family in GROUPS[:3]}
    for row in read_table(DATA / "categories.csv", ("family", "name", "icon")):
        family, name, icon = row["family"], row["name"], row["icon"]
        if family not in result or name in result[family]:
            raise ValueError(f"Invalid or duplicate category: {family} / {name}")
        if not re.fullmatch(r"[a-z_]+", icon) or not (ART / "icons" / (icon + ".svg")).is_file():
            raise ValueError(f"Missing category artwork: {icon}")
        result[family][name] = icon
    return result


def members(row, field):
    return row[field].split(" | ")


def read_cards(path=DATA / "cards.csv"):
    cards = read_table(path, CARD_COLUMNS)
    seen = set()
    for card in cards:
        key = card["id"]
        if not re.fullmatch(r"[1-9][0-9]*", key) or key in seen:
            raise ValueError(f"Invalid or duplicate card ID: {key}")
        seen.add(key)
        for family, legend in categories().items():
            if card[family] not in legend:
                raise ValueError(f"Card {key}: unknown {family}: {card[family]}")
        for field in ("audiences", "labels"):
            items = members(card, field)
            if len(set(items)) != len(items) or any(not item or item.strip() != item or "|" in item for item in items):
                raise ValueError(f"Card {key}: malformed {field} list")
        for field in OPTION_KEYS:
            value = card[field]
            if value != value.strip() or (value.startswith('"') != value.endswith('"')):
                raise ValueError(f"Card {key}: check CSV quoting near {field}")
        if len({card[k] for k in OPTION_KEYS}) != len(OPTION_KEYS):
            raise ValueError(f"Card {key}: duplicate answer options")
    return sorted(cards, key=lambda row: int(row["id"]))


def read_rules(path=DATA / "rules.csv"):
    pages = read_table(path, RULE_COLUMNS)
    if len(pages) % 2:
        raise ValueError("Each rule card needs two sides")
    for i, page in enumerate(pages):
        if page["side"] != f"{i // 2 + 1}{'AB'[i % 2]}":
            raise ValueError(f"Rule pages are out of order at {page['side']}")
    return pages
