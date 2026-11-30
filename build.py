#!/usr/bin/env python3
"""Build the print deck and the complete static GitHub Pages site."""
import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

from jinja2 import Environment, FileSystemLoader, StrictUndefined, select_autoescape
from PIL import Image

from catalog import GROUPS, OPTION_KEYS, ROOT, categories, members, read_cards, read_rules
from export import BLEED, COPY, HEIGHT, PLAYER_CARDS, PLAYER_COLORS, PLAYER_SETS, VOTES, WIDTH, make_index, polish_key

PDF_NAME = "Dilemma_PL_89x127.pdf"
ORIGINAL = "https://www.eur.nl/en/about-university/policy-and-regulations/integrity/research-integrity/dilemma-game"


def polish_noun(number, singular, few, many):
    if number == 1:
        return singular
    if number % 10 in (2, 3, 4) and number % 100 not in (12, 13, 14):
        return few
    return many


def preview(pdf, page, destination):
    """Make a lightweight web preview of the actual trimmed, color-converted page."""
    dpi = 156
    with tempfile.TemporaryDirectory() as directory:
        output = Path(directory) / "preview"
        subprocess.run(["pdftoppm", "-f", str(page), "-l", str(page), "-singlefile",
                        "-r", str(dpi), "-png", str(pdf), str(output)], check=True)
        with Image.open(output.with_suffix(".png")) as image:
            trim = tuple(round(mm * dpi / 25.4) for mm in (BLEED, BLEED, WIDTH - BLEED, HEIGHT - BLEED))
            image.crop(trim).convert("RGB").save(destination, "WEBP", quality=94, method=5)


def normalize_base_url(value):
    url = urlsplit(value)
    if url.scheme not in ("http", "https") or not url.netloc or any(char in value for char in "?#"):
        raise argparse.ArgumentTypeError("Supply the site's absolute base URL, without a query or fragment")
    return value.rstrip("/") + "/"


def build_web(output, base_url):
    base_url = normalize_base_url(base_url)
    cards = read_cards()
    rules = read_rules()
    index_sides = make_index(cards)
    pdf = output / "downloads" / PDF_NAME
    total = len(cards) + (len(rules) + len(index_sides)) // 2 + len(PLAYER_CARDS) * PLAYER_SETS
    page_count = int(subprocess.check_output(["qpdf", "--show-npages", str(pdf)], text=True))
    if page_count != total * 2:
        raise ValueError("The number of print pages differs from the source deck")
    assets = output / "assets"
    shutil.copytree(ROOT / "web" / "assets", assets, dirs_exist_ok=True)
    (assets / "player-colors.css").write_text("".join(
        f'[data-player-card="{card}"] {{ --card-face: {palette.tones[-1]}; '
        f'--card-disc: {palette.disc}; --card-face-ink: {palette.face_ink}; }}\n'
        for card, palette in PLAYER_COLORS.items()
    ), encoding="utf-8")
    shutil.copytree(ROOT / "graphics" / "icons", assets / "icons", dirs_exist_ok=True)
    shutil.copy2(ROOT / "graphics" / "front.svg", assets / "front.svg")
    shutil.copy2(ROOT / "web" / "robots.txt", output / "robots.txt")
    # Remove obsolete generated downloads and images on incremental builds.
    for old in (pdf.parent / "cards.csv", pdf.parent / "rules.csv", pdf.parent / "categories.csv",
                assets / "qr-home.svg", assets / "eur-wordmark.svg"):
        old.unlink(missing_ok=True)
    # A plain external script also works when the downloaded site is opened offline.
    deck = []
    for row in cards:
        deck.append({
            "id": int(row["id"]), "title": row["title"], "scenario": row["scenario"],
            "answers": [row[k] for k in OPTION_KEYS], "comment": row["expert_comment"],
            **{group: members(row, group) for group in GROUPS},
        })
    (assets / "cards.js").write_text(
        "window.DILEMMA_CARDS = " + json.dumps(deck, ensure_ascii=False, separators=(",", ":")) + ";\n"
        + "window.DILEMMA_ICONS = " + json.dumps(categories(), ensure_ascii=False) + ";\n"
        + "window.DILEMMA_GROUPS = " + json.dumps({g: COPY[g] for g in GROUPS}, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )
    sheet_route = "arkusz.html?stol=nowy"
    sheet_url = base_url + sheet_route
    subprocess.run(["qrencode", "-t", "SVG", "-l", "M", "-m", "4", "-o",
                    str(assets / "qr-sheet.svg"), sheet_url], check=True)

    featured = next((row for row in cards if row["id"] == "184"), cards[-1])
    dilemma_page = 2 * cards.index(featured) + 1
    first_index_page = 2 * len(cards) + 1
    first_rule_page = first_index_page + len(index_sides)
    first_player_page = first_rule_page + len(rules)
    index_front = next((i for i in range(0, len(index_sides), 2) if index_sides[i].entries), 0)
    preview_pages = {
        "dilemma": dilemma_page, "dilemma-back": dilemma_page + 1,
        "index": first_index_page + index_front, "rules": first_rule_page,
        "actions-back": first_player_page + 1,
        "votes-back": first_player_page + 2 * PLAYER_CARDS.index(VOTES[0]) + 1,
    }
    for i, choice in enumerate(PLAYER_CARDS):
        # Keep the existing homepage image URL for the affirmative vote.
        name = "vote" if choice == VOTES[0] else choice.lower()
        preview_pages[name] = first_player_page + 2 * i
    for name, page in preview_pages.items():
        preview(pdf, page, assets / f"preview-{name}.webp")

    filters = {g: sorted({name for row in cards for name in members(row, g)}, key=polish_key) for g in GROUPS}
    template_dir = ROOT / "web" / "templates"
    env = Environment(loader=FileSystemLoader(template_dir), undefined=StrictUndefined,
                      autoescape=select_autoescape(["html"]), trim_blocks=True, lstrip_blocks=True)
    env.filters["noun"] = polish_noun
    context = dict(deck_count=len(cards), total=total, page_count=page_count, players=PLAYER_SETS,
                   rule_count=len(rules)//2,
                   index_count=len(index_sides)//2, featured=featured, rules=rules, pdf_name=PDF_NAME,
                   pdf_mb=round(pdf.stat().st_size / 1_000_000),
                   filters=filters, categories=categories(), original=ORIGINAL, sheet_url=sheet_url, sheet_route=sheet_route,
                   base_url=base_url)
    for page in ("index", "karty", "arkusz", "druk"):
        html = env.get_template(page + ".html").render(page=page, **context)
        (output / (page + ".html")).write_text(html + "\n", encoding="utf-8")
    (output / ".nojekyll").touch()
    print(f"Built {len(cards)} digital cards, the tracking sheet and {page_count} print pages in {output}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    parser.add_argument("--base-url", required=True, type=normalize_base_url, metavar="URL",
                        help="Public site root used for shared links and the sheet QR code")
    args = parser.parse_args()
    output = args.output.resolve()
    pdf = output / "downloads" / PDF_NAME
    subprocess.run([sys.executable, str(ROOT / "export.py"), "--pdf", str(pdf)], check=True)
    build_web(output, args.base_url)


if __name__ == "__main__":
    main()
