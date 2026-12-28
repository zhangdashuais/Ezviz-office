#!/usr/bin/env python3
"""Extract red-marked (red font or red fill) cells from an .xlsx workbook."""

import colorsys
import json
import sys
import xml.etree.ElementTree as ET
import zipfile

import openpyxl
from openpyxl.styles.colors import COLOR_INDEX
from openpyxl.utils import get_column_letter

THEME_INDEX_TO_NAME = [
    "lt1", "dk1", "lt2", "dk2",
    "accent1", "accent2", "accent3", "accent4", "accent5", "accent6",
    "hlink", "folHlink",
]


def load_theme_colors(path):
    """Read base hex RGB strings from xl/theme/theme1.xml."""
    theme = {}
    try:
        with zipfile.ZipFile(path, "r") as zf:
            if "xl/theme/theme1.xml" not in zf.namelist():
                return theme
            xml_bytes = zf.read("xl/theme/theme1.xml")
        root = ET.fromstring(xml_bytes)
        ns = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main"}
        clr_scheme = root.find(".//a:clrScheme", ns)
        if clr_scheme is None:
            return theme
        for idx, name in enumerate(THEME_INDEX_TO_NAME):
            node = clr_scheme.find(f"a:{name}", ns)
            if node is None:
                continue
            srgb = node.find("a:srgbClr", ns)
            sys_clr = node.find("a:sysClr", ns)
            if srgb is not None and srgb.attrib.get("val"):
                theme[idx] = srgb.attrib["val"].upper()
            elif sys_clr is not None and sys_clr.attrib.get("lastClr"):
                theme[idx] = sys_clr.attrib["lastClr"].upper()
    except Exception:
        return theme
    return theme


def apply_tint(hex_rgb, tint):
    """Apply OOXML tint (-1..1) to an RRGGBB hex string."""
    if not hex_rgb or len(hex_rgb) != 6:
        return None
    try:
        tint = float(tint or 0)
    except (TypeError, ValueError):
        tint = 0.0
    if tint == 0.0:
        return hex_rgb.upper()
    r = int(hex_rgb[0:2], 16) / 255.0
    g = int(hex_rgb[2:4], 16) / 255.0
    b = int(hex_rgb[4:6], 16) / 255.0
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    if tint < 0:
        l = l * (1.0 + tint)
    else:
        l = l * (1.0 - tint) + tint
    l = max(0.0, min(1.0, l))
    nr, ng, nb = colorsys.hls_to_rgb(h, l, s)
    return f"{round(nr * 255):02X}{round(ng * 255):02X}{round(nb * 255):02X}"


def color_to_hex(color, theme_colors):
    """Resolve an openpyxl Color object to a 6-char uppercase RRGGBB string."""
    if color is None:
        return None
    ctype = getattr(color, "type", None)
    if ctype == "rgb" and isinstance(color.rgb, str):
        val = color.rgb.strip().upper()
        if len(val) == 8:
            # Ignore completely transparent colors (alpha == 00).
            if val[:2] == "00":
                return None
            return apply_tint(val[2:], getattr(color, "tint", 0))
        if len(val) == 6:
            return apply_tint(val, getattr(color, "tint", 0))
        return None
    if ctype == "indexed":
        idx = color.indexed
        if idx is None or idx >= len(COLOR_INDEX) or idx in (64, 65):
            return None
        raw = str(COLOR_INDEX[idx]).upper()
        if len(raw) == 8:
            raw = raw[2:]
        return apply_tint(raw, getattr(color, "tint", 0))
    if ctype == "theme":
        base = theme_colors.get(color.theme)
        if not base:
            return None
        return apply_tint(base, getattr(color, "tint", 0))
    return None


def is_red_hex(hex_rgb):
    """Return True for red / dark-red / light-red highlight colors, excluding yellow/orange/gray."""
    if not hex_rgb or len(hex_rgb) != 6:
        return False
    r = int(hex_rgb[0:2], 16)
    g = int(hex_rgb[2:4], 16)
    b = int(hex_rgb[4:6], 16)
    if r < 110:
        return False
    if r <= g + 25 or r <= b + 25:
        return False
    # Exclude pure yellow / warm orange / tan tones: check HSV hue & saturation.
    h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
    hue_deg = h * 360.0
    # True reds & pinks wrap around 0 deg: [0, 18] or [330, 360].
    in_red_hue = hue_deg <= 18.0 or hue_deg >= 330.0
    if not in_red_hue:
        return False
    # Filter out near-white / near-gray tints.
    return s >= 0.16 and v >= 0.35


def inspect_workbook(path):
    theme_colors = load_theme_colors(path)
    wb = openpyxl.load_workbook(path, data_only=True, read_only=False)
    output = {"sheets": {}}
    try:
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            red_cells = []
            for row in ws.iter_rows():
                for cell in row:
                    reasons = []
                    colors = {}
                    font = cell.font
                    if font is not None and font.color is not None:
                        fhex = color_to_hex(font.color, theme_colors)
                        if is_red_hex(fhex):
                            reasons.append("font")
                            colors["font"] = f"#{fhex}"
                    fill = cell.fill
                    if fill is not None and fill.fill_type and str(fill.fill_type).lower() != "none":
                        fg = color_to_hex(fill.fgColor, theme_colors)
                        bg = color_to_hex(fill.bgColor, theme_colors)
                        fill_hex = fg if is_red_hex(fg) else (bg if is_red_hex(bg) else None)
                        if fill_hex:
                            reasons.append("fill")
                            colors["fill"] = f"#{fill_hex}"
                    if reasons:
                        red_cells.append({
                            "row": cell.row,
                            "col": cell.column,
                            "address": f"{get_column_letter(cell.column)}{cell.row}",
                            "reasons": reasons,
                            "colors": colors,
                            "value": "" if cell.value is None else str(cell.value),
                        })
            red_rows = sorted({item["row"] for item in red_cells})
            output["sheets"][sheet_name] = {
                "redCells": red_cells,
                "redRows": red_rows,
            }
    finally:
        wb.close()
    return output


def main():
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: extract-excel-red-marks.py <workbook.xlsx>\n")
        sys.exit(2)
    result = inspect_workbook(sys.argv[1])
    sys.stdout.write(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
