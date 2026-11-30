#!/usr/bin/env python3
"""Build the Polish Dilemma Game deck as a two-sided, press-ready PDF."""
import argparse
import json
import math
import re
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from collections import defaultdict
from dataclasses import dataclass
from functools import lru_cache
from itertools import groupby
from pathlib import Path

import cairo
from fontTools.pens.cairoPen import CairoPen
from fontTools.svgLib.path import parse_path

from catalog import ART, DATA, OPTION_KEYS, ROOT, categories, members, read_cards, read_rules

COPY = json.loads((DATA / "print.pl.json").read_text(encoding="utf-8"))
MM = 72 / 25.4
WIDTH, HEIGHT = 95, 133        # full page including bleed, in mm
BLEED = 3
LEFT, RIGHT = 9, 86
CONTENT_BOTTOM = 114.8
WHITE, INK = "#ffffff", "#18283e"
MUTED, PAPER = "#495b70", "#f7f6f2"
NAVY, HAIRLINE = "#243e5b", "#c7cfd6"
FAMILIES = (
    ("role", COPY["role"], "#3e627f"),
    ("strategy", COPY["strategy"], "#795f36"),
    ("phase", COPY["phase"], "#625479"),
    ("theme", COPY["theme"], "#40576e"),
    ("audiences", COPY["audiences"], "#745469"),
    ("labels", COPY["labels"], "#4c6265"),
)
VOTES = (COPY["yes"], COPY["no"])
VOTE_FACE_GOLD = "#f2c9a4"
PLAYER_CARDS = ("A", "B", "C", "D", *VOTES)
PLAYER_SETS = 20
MASK_TONES = ("base", "shadow", "middle", "ribbon", "accent")


@dataclass(frozen=True)
class PlayerPalette:
    tones: tuple[str, ...]
    disc: str
    face_ink: str = WHITE
    disc_ink: str = INK


PLAYER_COLORS = {
    "A": PlayerPalette(("#412738", "#502d3e", "#5c354a", "#6b3f53", "#78495d"), "#edd2d9"),
    "B": PlayerPalette(("#3d3928", "#4c4531", "#59503a", "#685c40", "#766845"), "#e6dba7"),
    "C": PlayerPalette(("#302a46", "#3e3454", "#4b4060", "#584b6d", "#65577b"), "#d7cae8"),
    "D": PlayerPalette(("#2b2b2c", "#373738", "#464647", "#545455", "#656566"), "#deddda"),
    VOTES[0]: PlayerPalette(("#0e272d", "#123731", "#17473b", "#1c5948", "#206752"),
                            disc="#99d9bf"),
    VOTES[1]: PlayerPalette(("#593624", "#68402b", "#784a30", "#865135", "#935c3a"), VOTE_FACE_GOLD),
}
PROFILE_CANDIDATES = (
    Path("/usr/share/color/icc/colord/FOGRA39L_coated.icc"),
    Path("/usr/share/color/icc/eci/ISOcoated_v2_eci.icc"),
)
FONT = "Lato"


def color(ctx, value):
    ctx.set_source_rgb(*(int(value[i:i + 2], 16) / 255 for i in (1, 3, 5)))


def rule(ctx, x, y, end, ink, thickness=0.22):
    color(ctx, ink)
    ctx.set_line_width(thickness)
    ctx.move_to(x, y)
    ctx.line_to(end, y)
    ctx.stroke()


@lru_cache(maxsize=None)
def vector(name, palette=(), fill_ink=None):
    """Load SVG paths in their original coordinate system."""
    root = ET.parse(ART / (name + ".svg")).getroot()
    x, y, width, height = map(float, root.attrib["viewBox"].split())
    surface = cairo.RecordingSurface(cairo.CONTENT_COLOR_ALPHA, (0, 0, width, height))
    ctx = cairo.Context(surface)
    ctx.translate(-x, -y)
    joins = {"round": cairo.LINE_JOIN_ROUND, "bevel": cairo.LINE_JOIN_BEVEL}
    caps = {"round": cairo.LINE_CAP_ROUND, "square": cairo.LINE_CAP_SQUARE}
    fills = dict(zip(MASK_TONES, palette))
    for path in root:
        if path.tag.endswith(("}title", "}desc", "}metadata", "}namedview")):
            continue
        if path.tag.endswith("}defs") and len(path) == 0:
            continue
        if not path.tag.endswith("}path"):
            raise ValueError(f"{name}: expected an SVG path, found {path.tag}")
        ctx.save()
        transform = path.get("transform")
        if transform:
            matrix = re.fullmatch(r"matrix\(([^)]+)\)", transform)
            if not matrix:
                raise ValueError(f"{name}: unsupported transform {transform}")
            ctx.transform(cairo.Matrix(*map(float, re.split(r"[,\s]+", matrix[1].strip()))))
        parse_path(path.attrib["d"], CairoPen(None, ctx))
        fill = fills.get(path.get("class"), path.get("fill", "#000000"))
        if fill != "none":
            ctx.set_fill_rule(cairo.FILL_RULE_EVEN_ODD if path.get("fill-rule") == "evenodd" else cairo.FILL_RULE_WINDING)
            color(ctx, fill_ink or fill)
            ctx.fill_preserve()
        stroke = path.get("stroke", "none")
        if stroke != "none":
            color(ctx, stroke)
            ctx.set_line_width(float(path.get("stroke-width", 1)))
            ctx.set_line_join(joins.get(path.get("stroke-linejoin"), cairo.LINE_JOIN_MITER))
            ctx.set_line_cap(caps.get(path.get("stroke-linecap"), cairo.LINE_CAP_BUTT))
            ctx.set_miter_limit(float(path.get("stroke-miterlimit", 4)))
            ctx.stroke()
        ctx.new_path()
        ctx.restore()
    return surface, width, height


def art(ctx, name, x, y, width, palette=(), *, fill_ink=None):
    surface, original_width, _ = vector(name, palette, fill_ink)
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(width / original_width, width / original_width)
    ctx.set_source_surface(surface)
    ctx.paint()
    ctx.restore()


def font_options(ctx):
    options = cairo.FontOptions()
    options.set_hint_metrics(cairo.HINT_METRICS_OFF)
    options.set_hint_style(cairo.HINT_STYLE_NONE)
    ctx.set_font_options(options)


def face(ctx, size, bold):
    ctx.select_font_face(FONT, cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD if bold else cairo.FONT_WEIGHT_NORMAL)
    ctx.set_font_size(size / MM)


MEASURE = cairo.Context(cairo.RecordingSurface(cairo.CONTENT_COLOR_ALPHA, None))
MEASURE.scale(MM, MM)
font_options(MEASURE)


@lru_cache(maxsize=32768)
def measure(value, size, bold=False):
    face(MEASURE, size, bold)
    return MEASURE.text_extents(value).x_advance


def text(ctx, value, x, baseline, size, ink, bold=False, align="left"):
    face(ctx, size, bold)
    if align != "left":
        advance = measure(value, size, bold)
        x -= advance if align == "right" else advance / 2
    # Verify the outline of every text run against the safe area.
    bounds = ctx.text_extents(value)
    x0, y0 = x + bounds.x_bearing, baseline + bounds.y_bearing
    safe = BLEED + 4
    if min(x0, y0, WIDTH - x0 - bounds.width, HEIGHT - y0 - bounds.height) < safe - 0.01:
        raise ValueError(f"Text extends outside the safe area: {value!r}")
    color(ctx, ink)
    ctx.move_to(x, baseline)
    ctx.text_path(value)
    ctx.fill()


def wrap(value, width, size, bold=False):
    """Wrap whole words and keep single-letter Polish prepositions with the next word."""
    lines = []
    for para in value.strip().splitlines():
        para = " ".join(para.split())
        if not para:
            if lines and lines[-1]:
                lines.append("")
            continue
        para = re.sub(r"\b([aAiIoOuUwWzZ]) (?=\S)", r"\1" + "\u00a0", para)
        line = ""
        for word in para.split(" "):
            candidate = f"{line} {word}" if line else word
            if line and measure(candidate, size, bold) > width:
                lines.append(line)
                line = word
            else:
                line = candidate
        if line:
            lines.append(line)
    return lines


def line_block(lines, size, leading=1.26):
    if not lines:
        return 0
    em = size / MM
    return em * (1.12 + sum(leading if line else 0.5 for line in lines[:-1]))


def write_lines(ctx, lines, x, y, size, ink, bold=False, leading=1.26):
    baseline = y + 0.86 * size / MM
    for line in lines:
        if line:
            text(ctx, line, x, baseline, size, ink, bold)
        baseline += (leading if line else 0.5) * size / MM


def sizes(high, low):
    count = round((high - low) * 4)
    return [high - n / 4 for n in range(count + 1)]


def footer(ctx, index=False, divider="#89a5bc", ink=WHITE):
    if index:
        color(ctx, NAVY)
        ctx.rectangle(0, 117, WIDTH, HEIGHT - 117)
        ctx.fill()
    else:
        rule(ctx, LEFT, 117, RIGHT, divider, 0.19)
    credit, size = COPY["credit"], 6
    # The initial E is 0.05 mm from the edge when the wordmark is 41.5 mm wide.
    face(ctx, size, False)
    credit_x = LEFT + 0.05 - ctx.text_extents(credit).x_bearing
    text(ctx, credit, credit_x, 121.60, size, ink)
    art(ctx, "eur-wordmark", LEFT, 123.45, 41.5, fill_ink=ink)


def header(ctx, row, reverse):
    art(ctx, "back" if reverse else "front", 0, 0, WIDTH)
    caption = COPY["answers"] if reverse else COPY["dilemma"]
    text(ctx, caption.upper(), LEFT, 10.5, 8, "#d7e4ef", True)
    text(ctx, row["id"], LEFT, 17.8, 20, WHITE, True)
    size, gap = 8.5, 1.5
    x = RIGHT - 3 * size - 2 * gap
    for field, _, _ in FAMILIES[:3]:
        art(ctx, "icons/" + categories()[field][row[field]], x, 9, size)
        x += size + gap
    rule(ctx, LEFT, 20, RIGHT, "#89a5bc", 0.22)
    footer(ctx)


def dilemma(ctx, row):
    header(ctx, row, False)
    for size in sizes(12.5, 8.5):
        density = max(0, min(1, (11.75 - size) / 1.75))
        x, top = LEFT - density, 26 - 4.5 * density
        width, leading = WIDTH - 2 * x, 1.26 - 0.08 * density
        title_size = min(18.5, size + 6 - density)
        title = wrap(row["title"], width, title_size, True)
        body = wrap(row["scenario"], width, size)
        body_y = top + line_block(title, title_size, 1.08) + 2.5
        if (body_y + line_block(body, size, leading) <= CONTENT_BOTTOM
                and all(measure(s, size) <= width for s in body)
                and all(measure(s, title_size, True) <= width for s in title)):
            write_lines(ctx, title, x, top, title_size, WHITE, True, 1.08)
            write_lines(ctx, body, x, body_y, size, WHITE, leading=leading)
            return size
    raise ValueError(f"Card {row['id']}: scenario does not fit on the front")


def answers(ctx, row):
    header(ctx, row, True)
    for size in sizes(12, 8.5):
        density = max(0, min(1, (10.5 - size) / 0.75))
        top, column = 26 - 4 * density, LEFT + 8.5 - 2 * density
        right, leading = RIGHT + density, 1.23 - 0.05 * density
        width = right - column
        blocks = [wrap(row[k], width, size) for k in OPTION_KEYS]
        heights = [max(line_block(b, size, leading), 4.7) for b in blocks]
        available = CONTENT_BOTTOM - top - sum(heights)
        if available >= 3 * 3.2 and all(measure(line, size) <= width for block in blocks for line in block):
            gap = min(7, available / 3)
            y = top
            for i, (block, height) in enumerate(zip(blocks, heights)):
                text(ctx, chr(65 + i), LEFT, y + 0.86 * size / MM, size + 2, WHITE, True)
                write_lines(ctx, block, column, y, size, WHITE, leading=leading)
                y += height + gap
                if i < 3:
                    rule(ctx, column, y - gap / 2 - 0.25, right, "#849bb0", 0.17)
            return size
    raise ValueError(f"Card {row['id']}: answers do not fit on the back")


@dataclass(frozen=True)
class Entry:
    name: str
    numbers: str
    icon: str = ""


@dataclass
class Side:
    field: str
    title: str
    accent: str
    entries: list


def ranges(numbers):
    runs = []
    for _, items in groupby(enumerate(sorted(numbers)), lambda p: p[1] - p[0]):
        run = [n for _, n in items]
        if len(run) >= 3:
            runs.append(f"{run[0]}–{run[-1]}")
        else:
            runs.extend(map(str, run))
    return ", ".join(runs)


def polish_key(value):
    abc = "aąbcćdeęfghijklłmnńoópqrsśtuvwxyzźż"
    return tuple(abc.find(ch) if ch in abc else -1 for ch in value.lower())


def entries_for(rows, field):
    groups = defaultdict(set)
    for row in rows:
        for name in members(row, field):
            groups[name].add(int(row["id"]))
    legend = categories().get(field, {})
    if field == "theme":
        groups.setdefault(COPY["organisational"], set())
    order = {name: index for index, name in enumerate(legend)}
    names = sorted(groups, key=lambda name: (order.get(name, len(order)), polish_key(name)))
    return [Entry(name, ranges(groups[name]) or COPY["no_cards"], legend.get(name, "")) for name in names]


def index_lines(entry):
    x = LEFT + (8 if entry.icon else 0)
    title = wrap(entry.name, RIGHT - x, 11.2, True)
    numbers = wrap(entry.numbers, RIGHT - x, 10.3)
    height = line_block(title, 11.2, 1.12) + 0.75 + line_block(numbers, 10.3, 1.14)
    return x, title, numbers, height


INDEX_TOP, INDEX_BOTTOM, INDEX_GAP = 32.5, 114.5, 3.35


def paginate(entries):
    """Minimize the page count, then balance the remaining space."""
    costs = [index_lines(e)[3] + INDEX_GAP for e in entries]
    capacity = INDEX_BOTTOM - INDEX_TOP + INDEX_GAP
    if max(costs) > capacity:
        raise ValueError("An index entry does not fit on one page")
    best = [(0, 0, 0)]
    for end in range(1, len(entries) + 1):
        used, choices = 0, []
        for start in range(end - 1, -1, -1):
            used += costs[start]
            if used > capacity:
                break
            pages, ragged, _ = best[start]
            choices.append((pages + 1, ragged + (capacity - used) ** 2, start))
        best.append(min(choices))
    pages, end = [], len(entries)
    while end:
        start = best[end][2]
        pages.append(entries[start:end])
        end = start
    return list(reversed(pages))


def make_index(rows):
    sides = [Side("contents", COPY["contents"], NAVY, [])]
    for field, title, accent in FAMILIES:
        for page in paginate(entries_for(rows, field)):
            sides.append(Side(field, title, accent, page))
    if len(sides) % 2:
        sides.append(Side("legend", COPY["legend"], NAVY, []))
    return sides


def folio(i):
    return f"{i // 2 + 1:02d}{'A' if i % 2 == 0 else 'B'}"


def reference_header(ctx, section, page, title, accent):
    color(ctx, PAPER)
    ctx.paint()
    color(ctx, accent)
    ctx.rectangle(0, 0, WIDTH, 7.2)
    ctx.fill()
    text(ctx, section, LEFT, 12.4, 8.7, accent, True)
    text(ctx, page, RIGHT, 12.4, 10, accent, True, "right")
    text(ctx, title, LEFT, 23.25, 20.3, INK, True)
    rule(ctx, LEFT, 28.4, RIGHT, accent, 0.42)
    footer(ctx, True)


def index_page(ctx, side, i, sides):
    reference_header(ctx, COPY["index_header"], folio(i), side.title, side.accent)
    y = INDEX_TOP
    if side.field == "contents":
        for key, title, accent in FAMILIES:
            places = [j for j, s in enumerate(sides) if s.field == key]
            refs = folio(places[0]) if len(places) == 1 else folio(places[0]) + " – " + folio(places[-1])
            text(ctx, title, LEFT, y + 3.9, 12, INK, True)
            text(ctx, refs, RIGHT, y + 3.9, 10.5, accent, True, "right")
            rule(ctx, LEFT, y + 7, RIGHT, HAIRLINE, 0.18)
            y += 9.4
        note = COPY["index_note"]
        write_lines(ctx, wrap(note, RIGHT - LEFT, 10.4), LEFT, y + 3, 10.4, MUTED)
    elif side.field == "legend":
        items = [
            ("researcher_position_general", COPY["role"]),
            ("research_strategy_general", COPY["strategy"]),
            ("research_phase_general", COPY["phase"]),
        ]
        for icon, title in items:
            art(ctx, "icons/" + icon, LEFT, y, 7.2)
            text(ctx, title, LEFT + 10, y + 5, 12.5, INK, True)
            y += 11
        note = COPY["legend_note"]
        write_lines(ctx, wrap(note, RIGHT - LEFT, 11), LEFT, y + 2, 11, INK)
    else:
        for j, entry in enumerate(side.entries):
            x, title, numbers, height = index_lines(entry)
            if entry.icon:
                art(ctx, "icons/" + entry.icon, LEFT, y + 0.3, 6.4)
            write_lines(ctx, title, x, y, 11.2, INK, True, 1.12)
            numbers_y = y + line_block(title, 11.2, 1.12) + 0.75
            write_lines(ctx, numbers, x, numbers_y, 10.3, INK, leading=1.14)
            y += height
            if j != len(side.entries) - 1:
                rule(ctx, x, y + INDEX_GAP / 2, RIGHT, HAIRLINE, 0.18)
            y += INDEX_GAP
        if y - INDEX_GAP > INDEX_BOTTOM + 0.01:
            raise ValueError(f"Index {folio(i)} exceeds the text area")


def rules_page(ctx, page):
    accent = NAVY
    reference_header(ctx, COPY["rules"], page["side"], page["title"], accent)
    width, top, heading_size, gap = RIGHT - LEFT, 32.5, 13.5, 6
    for size in sizes(12.5, 10):
        sections = []
        for i in (1, 2):
            heading = wrap(page[f"heading_{i}"], width, heading_size, True)
            body = wrap(page[f"body_{i}"], width, size)
            sections.append((heading, body))
        height = sum(line_block(h, heading_size, 1.12) + 1.4 + line_block(b, size, 1.24)
                     for h, b in sections) + gap
        if top + height <= CONTENT_BOTTOM:
            y = top
            for i, (heading, body) in enumerate(sections):
                write_lines(ctx, heading, LEFT, y, heading_size, accent, True, 1.12)
                y += line_block(heading, heading_size, 1.12) + 1.4
                write_lines(ctx, body, LEFT, y, size, INK, leading=1.24)
                y += line_block(body, size, 1.24)
                if i == 0:
                    rule(ctx, LEFT, y + gap / 2, RIGHT, HAIRLINE, 0.2)
                    y += gap
            return
    raise ValueError(f"Rules do not fit on side {page['side']}")


def centered_mark(ctx, value, x, y, size, ink, *, bold=True):
    face(ctx, size, bold)
    bounds = ctx.text_extents(value)
    text(ctx, value, x - bounds.x_bearing - bounds.width / 2,
         y - bounds.y_bearing - bounds.height / 2, size, ink, bold)


def player_face(ctx, choice):
    palette = PLAYER_COLORS[choice]
    art(ctx, "front", 0, 0, WIDTH, palette.tones)
    voting = choice in VOTES
    divider = VOTE_FACE_GOLD if voting else palette.disc
    text(ctx, COPY["decision"] if voting else COPY["action"], LEFT, 17, 14, palette.face_ink, True)
    rule(ctx, LEFT, 21.3, RIGHT, divider, 0.22)
    x, y = WIDTH / 2, 65
    ctx.arc(x, y, 29.5, 0, 2 * math.pi)
    color(ctx, palette.disc)
    ctx.fill()
    centered_mark(ctx, choice, x, y, 72 if voting else 106, palette.disc_ink, bold=not voting)
    if voting:
        gloss = COPY["accept"] if choice == VOTES[0] else COPY["decline"]
        text(ctx, gloss, x, 104.5, 13, palette.face_ink, True, "center")
    footer(ctx, divider=divider, ink=palette.face_ink)


def player_back(ctx, voting):
    art(ctx, "back", 0, 0, WIDTH)
    ring = "#efcd9f" if voting else "#b9d4e7"
    text(ctx, COPY["player"], LEFT, 17, 14, WHITE, True)
    rule(ctx, LEFT, 21.3, RIGHT, ring, 0.22)
    x, y = WIDTH / 2, 65
    ctx.arc(x, y, 29.5, 0, 2 * math.pi)
    color(ctx, ring)
    ctx.set_line_width(1.0)
    ctx.stroke()
    if voting:
        ctx.arc(x, y, 27.7, 0, 2 * math.pi)
        ctx.set_line_width(0.35)
        ctx.stroke()
        for label, offset in zip(VOTES, (-7.5, 7.5)):
            centered_mark(ctx, label, x, y + offset, 40, WHITE)
    else:
        for letter, dx, dy in (("A", -8, -7.6), ("B", 8, -7.6),
                               ("C", -8, 7.6), ("D", 8, 7.6)):
            centered_mark(ctx, letter, x + dx, y + dy, 43, WHITE)
    footer(ctx, divider=ring)


def page_boxes(directory, target):
    # Set the exact trim on every page after CMYK conversion by Ghostscript.
    source = directory / "press.pdf"
    data = json.loads(subprocess.check_output([
        "qpdf", "--json-output", "--json-stream-data=none", str(source)
    ]))["qpdf"]
    media = [0, 0, round(WIDTH * MM, 6), round(HEIGHT * MM, 6)]
    trim = [round(x * MM, 6) for x in (BLEED, BLEED, WIDTH - BLEED, HEIGHT - BLEED)]
    pages = {}
    for ref, obj in data[1].items():
        page = obj.get("value")
        if isinstance(page, dict) and page.get("/Type") == "/Page":
            page.pop("/ArtBox", None)
            page.update({"/MediaBox": media, "/CropBox": media, "/BleedBox": media, "/TrimBox": trim})
            pages[ref] = obj
    if not pages:
        raise ValueError("PDF has no pages to trim")
    patch = directory / "boxes.json"
    patch.write_text(json.dumps({"qpdf": [data[0], pages]}), encoding="ascii")
    result = directory / "final.pdf"
    subprocess.run(["qpdf", str(source), "--update-from-json=" + str(patch), str(result)], check=True)
    result.replace(target)


def print_pdf(directory, profile, target):
    shutil.copyfile(profile, directory / "profile.icc")
    intent = """%!
[ /Title (Dylematy akademickie) /Trapped /False
  /GTS_PDFXVersion (PDF/X-1:2001) /GTS_PDFXConformance (PDF/X-1a:2001) /DOCINFO pdfmark
[/_objdef {icc} /type /stream /OBJ pdfmark
[{icc} << /N 4 >> /PUT pdfmark
[{icc} (profile.icc) (r) file /PUT pdfmark
[/_objdef {intent} /type /dict /OBJ pdfmark
[{intent} << /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier (FOGRA39)
 /OutputCondition (Offset commercial and specialty printing, coated paper, FOGRA39)
 /RegistryName (http://www.color.org) /DestOutputProfile {icc} >> /PUT pdfmark
[{Catalog} << /OutputIntents [ {intent} ] >> /PUT pdfmark
"""
    (directory / "intent.ps").write_text(intent, encoding="ascii")
    subprocess.run([
        "gs", "-q", "-dBATCH", "-dNOPAUSE", "-dSAFER", "-sDEVICE=pdfwrite", "-dPDFX=1",
        "-dAutoRotatePages=/None", "-sColorConversionStrategy=CMYK", "-sOutputICCProfile=profile.icc",
        "--permit-file-read=profile.icc", "-sOutputFile=press.pdf", "-f", "intent.ps", "layout.pdf"
    ], cwd=directory, check=True)
    page_boxes(directory, target)


def export(rows, target, profile):
    sides = make_index(rows)
    rules = read_rules()
    target.parent.mkdir(parents=True, exist_ok=True)
    used = []
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        directory = Path(temp)
        pdf = cairo.PDFSurface(str(directory / "layout.pdf"), WIDTH * MM, HEIGHT * MM)
        ctx = cairo.Context(pdf)
        ctx.scale(MM, MM)
        font_options(ctx)
        for row in rows:
            used.append(dilemma(ctx, row))
            ctx.show_page()
            used.append(answers(ctx, row))
            ctx.show_page()
        for i, side in enumerate(sides):
            index_page(ctx, side, i, sides)
            ctx.show_page()
        for page in rules:
            rules_page(ctx, page)
            ctx.show_page()
        for _ in range(PLAYER_SETS):
            for choice in PLAYER_CARDS:
                player_face(ctx, choice)
                ctx.show_page()
                player_back(ctx, choice in VOTES)
                ctx.show_page()
        pdf.finish()
        print_pdf(directory, profile, target)
    player_count = PLAYER_SETS * len(PLAYER_CARDS)
    cards = len(rows) + (len(sides) + len(rules)) // 2 + player_count
    print(f"{len(rows)} dilemmas, {len(sides) // 2} index cards, "
          f"{len(rules) // 2} rule cards and {player_count} player cards. Total: {cards} cards ({cards * 2} pages).")
    print(f"Minimum scenario/answer type size: {min(used):g} pt. Output: {target}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", type=Path, default=DATA / "cards.csv")
    parser.add_argument("--pdf", type=Path, default=ROOT / "dist" / "downloads" / "Dilemma_PL_89x127.pdf")
    parser.add_argument("--icc", type=Path, help="FOGRA39 CMYK output profile")
    args = parser.parse_args()
    profile = args.icc or next((path for path in PROFILE_CANDIDATES if path.is_file()), None)
    if not profile or not profile.is_file():
        parser.error("Supply a Coated FOGRA39 profile using --icc.")
    if not shutil.which("gs") or not shutil.which("qpdf"):
        parser.error("Ghostscript (gs) and qpdf are required.")
    gs_version = subprocess.check_output(["gs", "--version"], text=True).strip()
    version = re.match(r"(\d+)\.(\d+)", gs_version)
    if not version or tuple(map(int, version.groups())) < (10, 5):
        parser.error(f"PDF/X-1a export requires Ghostscript 10.05.0 or newer (found {gs_version}).")
    if shutil.which("fc-match"):
        match = subprocess.check_output(["fc-match", "-f", "%{family}", FONT], text=True)
        if FONT not in match.split(","):
            parser.error(f"Install the {FONT} typeface used for card layout.")
    export(read_cards(args.csv), args.pdf.resolve(), profile.resolve())


if __name__ == "__main__":
    main()
