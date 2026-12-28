"""Vector PDF artwork for KIUT Cyber Competition certificates.

Certificates are rendered as A4 landscape vector documents with embedded
official PNG logos, real text, geometric brand artwork and a vector QR code.
The same payload drives every category so PDFs and browser previews match.
"""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

import qrcode
from PIL import Image
from reportlab.lib.colors import Color, HexColor
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas

from apps.certificates.presentation import (
    CATEGORY_LABELS,
    COMPETITOR_TYPE,
    GUEST_TYPE,
    KICKERS,
    POSITION_UPPER,
    PRESENTATION_LINES,
    WINNER_TYPE,
)

PAGE_WIDTH, PAGE_HEIGHT = landscape(A4)  # 841.89 x 595.28 pt

GREEN = HexColor("#06AC6A")
BLUE = HexColor("#13A9E3")
WHITE = HexColor("#F7FCFA")
BODY = HexColor("#DCEBE3")
MUTED = HexColor("#9CC2B2")
DIM = HexColor("#6E9986")
DARK_QR = HexColor("#031C14")
BG_BOTTOM = HexColor("#021A12")
BG_MIDDLE = HexColor("#052C1F")
BG_TOP = HexColor("#083B29")

ASSET_DIR = Path(__file__).resolve().parent / "assets"
OFFICIAL_LOGO = ASSET_DIR / "kiut-digital-club-logo.png"

# The KIUT institutional lockup is the exact upper portion of the official
# combined logo file: giraffe mark + KIUT wordmark, before DIGITAL CLUB.
KIUT_LOCKUP_CROP = (0, 0, 960, 527)
CLUB_LOGO_CROP = (0, 0, 960, 654)


def _mix(first: Color, second: Color, t: float) -> Color:
    return Color(
        first.red + (second.red - first.red) * t,
        first.green + (second.green - first.green) * t,
        first.blue + (second.blue - first.blue) * t,
    )


def _background(c: canvas.Canvas, certificate_type: str) -> None:
    c.saveState()

    # Sophisticated deep-green vertical gradient built from vector bands.
    steps = 140
    band = PAGE_HEIGHT / steps
    for index in range(steps):
        t = index / (steps - 1)
        if t < 0.58:
            color = _mix(BG_BOTTOM, BG_MIDDLE, t / 0.58)
        else:
            color = _mix(BG_MIDDLE, BG_TOP, (t - 0.58) / 0.42)
        c.setFillColor(color)
        c.rect(0, index * band, PAGE_WIDTH, band + 0.8, fill=1, stroke=0)

    # Restrained geometric atmosphere: off-canvas rings, fine diagonal lines
    # and a small dot matrix. Everything stays inside the brand palette.
    page = c.beginPath()
    page.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
    c.clipPath(page, stroke=0, fill=0)

    c.setFillColor(GREEN)
    c.setFillAlpha(0.055)
    c.circle(PAGE_WIDTH - 110, PAGE_HEIGHT - 55, 150, fill=1, stroke=0)
    c.setFillColor(BLUE)
    c.setFillAlpha(0.045)
    c.circle(60, 20, 125, fill=1, stroke=0)

    c.setStrokeColor(BLUE)
    c.setStrokeAlpha(0.07)
    c.setLineWidth(0.7)
    for radius in (88, 122, 156, 190, 224):
        c.circle(PAGE_WIDTH + 12, PAGE_HEIGHT - 14, radius, fill=0, stroke=1)

    c.setStrokeColor(GREEN)
    c.setStrokeAlpha(0.06)
    for radius in (74, 108, 142, 176):
        c.circle(-6, -4, radius, fill=0, stroke=1)

    c.setStrokeColor(GREEN if certificate_type != GUEST_TYPE else BLUE)
    c.setStrokeAlpha(0.045)
    c.setLineWidth(0.5)
    spacing = 22
    for offset in range(-int(PAGE_HEIGHT), int(PAGE_WIDTH), spacing):
        c.line(offset, 0, offset + PAGE_HEIGHT, PAGE_HEIGHT)

    c.setFillColor(BLUE)
    c.setFillAlpha(0.16)
    for row in range(7):
        for column in range(16):
            c.circle(PAGE_WIDTH - 218 + column * 10.5, 38 + row * 10.5, 0.75, fill=1, stroke=0)

    c.setFillColor(GREEN)
    c.setFillAlpha(0.15)
    for row in range(5):
        for column in range(9):
            c.circle(44 + column * 10.5, PAGE_HEIGHT - 118 - row * 10.5, 0.7, fill=1, stroke=0)

    c.restoreState()


def _frame(c: canvas.Canvas) -> None:
    c.saveState()
    c.setStrokeColor(GREEN)
    c.setStrokeAlpha(0.62)
    c.setLineWidth(0.9)
    c.roundRect(18, 18, PAGE_WIDTH - 36, PAGE_HEIGHT - 36, 6, fill=0, stroke=1)

    c.setStrokeColor(BLUE)
    c.setStrokeAlpha(0.28)
    c.setLineWidth(0.55)
    c.roundRect(24, 24, PAGE_WIDTH - 48, PAGE_HEIGHT - 48, 4, fill=0, stroke=1)

    # Refined corner brackets give the frame a technical, not ornate, finish.
    c.setLineWidth(1.4)
    c.setStrokeColor(GREEN)
    c.setStrokeAlpha(0.92)
    c.line(31, 31, 91, 31)
    c.line(31, 31, 31, 91)
    c.setStrokeColor(BLUE)
    c.setStrokeAlpha(0.9)
    c.line(PAGE_WIDTH - 31, PAGE_HEIGHT - 31, PAGE_WIDTH - 91, PAGE_HEIGHT - 31)
    c.line(PAGE_WIDTH - 31, PAGE_HEIGHT - 31, PAGE_WIDTH - 31, PAGE_HEIGHT - 91)
    c.restoreState()


def _cropped_logo(source: Path, crop: tuple[int, int, int, int], keepalive: list[BytesIO]):
    image = Image.open(source).convert("RGBA")
    if crop:
        image = image.crop(crop)
    bbox = image.getchannel("A").getbbox()
    if bbox:
        image = image.crop(bbox)
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    buffer.seek(0)
    keepalive.append(buffer)
    return ImageReader(buffer), image.width / image.height


def _draw_logo(c: canvas.Canvas, x: float, top_y: float, height: float, *, club: bool, keepalive: list[BytesIO]) -> float:
    reader, ratio = _cropped_logo(
        OFFICIAL_LOGO,
        CLUB_LOGO_CROP if club else KIUT_LOCKUP_CROP,
        keepalive,
    )
    width = height * ratio
    c.drawImage(
        reader,
        x,
        top_y - height,
        width=width,
        height=height,
        mask="auto",
        preserveAspectRatio=True,
        anchor="sw",
    )
    return width


def _fit_size(text: str, font: str, max_size: float, min_size: float, max_width: float) -> float:
    size = max_size
    while size > min_size and stringWidth(text, font, size) > max_width:
        size -= 0.5
    return size


def _draw_text(
    c: canvas.Canvas,
    x: float,
    y: float,
    text: str,
    font: str,
    size: float,
    color: Color,
    *,
    char_space: float = 0.0,
    align: str = "left",
) -> None:
    """Draw text with optional tracking; ReportLab tracks spacing on text objects."""
    if not char_space:
        c.saveState()
        c.setFont(font, size)
        c.setFillColor(color)
        if align == "center":
            c.drawCentredString(x, y, text)
        elif align == "right":
            c.drawRightString(x, y, text)
        else:
            c.drawString(x, y, text)
        c.restoreState()
        return
    width = stringWidth(text, font, size) + max(0, len(text) - 1) * char_space
    if align == "center":
        x -= width / 2
    elif align == "right":
        x -= width
    c.saveState()
    c.setFillColor(color)
    text_object = c.beginText(x, y)
    text_object.setFont(font, size)
    text_object.setCharSpace(char_space)
    text_object.textOut(text)
    c.drawText(text_object)
    c.restoreState()


def _centered_fitted(
    c: canvas.Canvas,
    text: str,
    cx: float,
    y: float,
    font: str,
    max_size: float,
    min_size: float,
    max_width: float,
    color: Color,
    *,
    char_space: float = 0.0,
) -> float:
    size = _fit_size(text, font, max_size, min_size, max_width)
    _draw_text(c, cx, y, text, font, size, color, char_space=char_space, align="center")
    return size


def _accent_rule(c: canvas.Canvas, cx: float, y: float, half_width: float) -> None:
    c.saveState()
    c.setLineWidth(1.4)
    c.setStrokeColor(GREEN)
    c.setStrokeAlpha(0.9)
    c.line(cx - half_width, y, cx - 5, y)
    c.setStrokeColor(BLUE)
    c.setStrokeAlpha(0.95)
    c.line(cx + 5, y, cx + half_width, y)
    c.setFillColor(WHITE)
    c.setFillAlpha(0.95)
    c.rect(cx - 2.2, y - 2.2, 4.4, 4.4, fill=1, stroke=0)
    c.restoreState()


def _header(c: canvas.Canvas, data: dict, keepalive: list[BytesIO]) -> None:
    sample = data.get("mode") == "SAMPLE"
    logo_top = PAGE_HEIGHT - 36
    logo_height = 47

    kiut_width = _draw_logo(c, 48, logo_top, logo_height, club=False, keepalive=keepalive)
    divider_x = 48 + kiut_width + 12
    c.saveState()
    c.setStrokeColor(MUTED)
    c.setStrokeAlpha(0.28)
    c.setLineWidth(0.6)
    c.line(divider_x, logo_top - 43, divider_x, logo_top - 3)
    c.restoreState()
    _draw_logo(c, divider_x + 12, logo_top, logo_height, club=True, keepalive=keepalive)

    _draw_text(
        c,
        48,
        logo_top - 56,
        "KAMPALA INTERNATIONAL UNIVERSITY IN TANZANIA  ·  KIUT DIGITAL CLUB",
        "Helvetica",
        5.3,
        MUTED,
        char_space=0.7,
    )

    event_name = (data.get("event_name") or "KIUT Cyber Competition").upper()
    right_x = PAGE_WIDTH - 48
    header_font_size = _fit_size(event_name, "Helvetica-Bold", 9.2, 6.8, 300)
    _draw_text(c, right_x, logo_top - 8, event_name, "Helvetica-Bold", header_font_size, WHITE, char_space=0.5, align="right")
    _draw_text(
        c,
        right_x,
        logo_top - 23,
        "SAMPLE PREVIEW" if sample else "OFFICIAL CERTIFICATE",
        "Helvetica-Bold",
        7.0,
        BLUE,
        char_space=1.6,
        align="right",
    )
    _draw_text(
        c,
        right_x,
        logo_top - 37,
        data.get("event_date") or "",
        "Helvetica",
        6.1,
        MUTED,
        char_space=0.8,
        align="right",
    )

    c.saveState()
    c.setStrokeColor(GREEN)
    c.setStrokeAlpha(0.28)
    c.setLineWidth(0.5)
    c.line(48, PAGE_HEIGHT - 102, PAGE_WIDTH - 48, PAGE_HEIGHT - 102)
    c.setStrokeColor(BLUE)
    c.setStrokeAlpha(0.5)
    c.setLineWidth(1.0)
    c.line(48, PAGE_HEIGHT - 102, 148, PAGE_HEIGHT - 102)
    c.restoreState()


def _draw_qr(c: canvas.Canvas, value: str, x: float, y: float, size: float) -> None:
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=3)
    qr.add_data(value)
    qr.make(fit=True)
    matrix = qr.get_matrix()
    modules = len(matrix)
    c.saveState()
    c.setFillColor(HexColor("#FFFFFF"))
    c.roundRect(x, y, size, size, 3.2, fill=1, stroke=0)
    cell = size / modules
    c.setFillColor(DARK_QR)
    for row_index, row in enumerate(matrix):
        for column_index, dark in enumerate(row):
            if dark:
                c.rect(
                    x + column_index * cell,
                    y + size - (row_index + 1) * cell,
                    cell + 0.12,
                    cell + 0.12,
                    fill=1,
                    stroke=0,
                )
    c.restoreState()


def _signatures(c: canvas.Canvas, signatories: list[dict]) -> None:
    entries = (signatories or [])[:2]
    if not entries:
        entries = [{"name": "", "role": "Authorised Signatory"}]
    if len(entries) == 1:
        slots = [(500.0, 190.0)]
    else:
        slots = [(450.0, 158.0), (634.0, 158.0)]
    for entry, (x, width) in zip(entries, slots):
        name = (entry.get("name") or "").strip()
        role = (entry.get("role") or "").strip().upper()
        c.saveState()
        c.setStrokeColor(MUTED)
        c.setStrokeAlpha(0.55)
        c.setLineWidth(0.6)
        c.line(x, 94, x + width, 94)
        if name:
            size = _fit_size(name, "Helvetica-Bold", 8.7, 6.4, width)
            c.setFont("Helvetica-Bold", size)
            c.setFillColor(WHITE)
            c.drawCentredString(x + width / 2, 107, name)
        if role:
            size = _fit_size(role, "Helvetica", 6.2, 5.0, width - 18)
            _draw_text(c, x + width / 2, 79, role, "Helvetica", size, MUTED, char_space=0.9, align="center")
        c.restoreState()


def _footer(c: canvas.Canvas, data: dict) -> None:
    sample = data.get("mode") == "SAMPLE"
    signatories = data.get("signatories") or []
    if not signatories:
        signatories = [
            {"name": "", "role": "Authorised Signatory"},
            {"name": "", "role": "Event Coordinator"},
        ]
    if sample:
        signatories = [
            {"name": "Sample Signatory", "role": "Authorised Signatory"},
            {"name": "Sample Coordinator", "role": "Event Coordinator"},
        ]
    verification_url = data.get("verification_url") or ""
    reference = data.get("reference") or ""

    c.saveState()
    c.setStrokeColor(MUTED)
    c.setStrokeAlpha(0.18)
    c.setLineWidth(0.5)
    c.line(48, 158, PAGE_WIDTH - 48, 158)
    c.restoreState()

    # Verification block: real QR code + readable verification ID and URL.
    qr_size = 76
    qr_x, qr_y = 48, 42
    _draw_qr(c, verification_url or reference, qr_x, qr_y, qr_size)

    text_x = 140
    _draw_text(c, text_x, 112, "VERIFY THIS CERTIFICATE", "Helvetica-Bold", 6.9, BLUE, char_space=1.3)
    c.saveState()
    ref_size = _fit_size(reference, "Courier-Bold", 11.2, 7.5, 252)
    c.setFillColor(WHITE)
    c.setFont("Courier-Bold", ref_size)
    c.drawString(text_x, 96, reference)
    c.setFillColor(MUTED)
    c.setFont("Helvetica", 6.4)
    c.drawString(text_x, 80, "Scan the QR code or open the verification page")
    url_lines = simpleSplit(verification_url, "Helvetica", 6.1, 248)[:2]
    c.setFont("Helvetica", 6.1)
    c.setFillColor(BODY)
    for index, line in enumerate(url_lines):
        c.drawString(text_x, 69 - index * 8.5, line)
    c.setFillColor(DIM)
    c.setFont("Helvetica", 6.4)
    c.drawString(text_x, 46, f"Award date  ·  {data.get('event_date') or ''}")
    c.restoreState()

    _signatures(c, signatories)

    footer_text = (
        "SAMPLE PREVIEW  ·  NOT AN OFFICIAL AWARD"
        if sample
        else "KIUT DIGITAL CLUB  ·  OFFICIAL CERTIFICATE  ·  VERIFIABLE CREDENTIAL"
    )
    _draw_text(c, PAGE_WIDTH / 2, 28, footer_text, "Helvetica", 5.9, DIM, char_space=1.0, align="center")


def render_certificate_pdf(data: dict) -> bytes:
    buffer = BytesIO()
    c = canvas.Canvas(buffer, pagesize=(PAGE_WIDTH, PAGE_HEIGHT), pageCompression=1)
    c.setTitle(str(data.get("title") or "KIUT Cyber Competition Certificate"))
    c.setAuthor("KIUT Digital Club")
    c.setSubject(
        f"{data.get('title') or 'Certificate'} — {data.get('participant_name') or ''}".strip()
    )
    c.setCreator("KIUT Cyber Competition")

    certificate_type = data.get("certificate_type") or COMPETITOR_TYPE
    sample = data.get("mode") == "SAMPLE"
    keepalive: list[BytesIO] = []

    _background(c, certificate_type)
    _frame(c)
    _header(c, data, keepalive)

    if sample:
        c.saveState()
        c.translate(PAGE_WIDTH / 2, PAGE_HEIGHT / 2)
        c.rotate(22)
        c.setFont("Helvetica-Bold", 108)
        c.setFillColor(WHITE)
        c.setFillAlpha(0.075)
        c.drawCentredString(0, -36, "SAMPLE")
        c.restoreState()

    cx = PAGE_WIDTH / 2
    kicker = KICKERS.get(certificate_type, KICKERS[COMPETITOR_TYPE])
    _draw_text(c, cx, 460, kicker, "Helvetica-Bold", 7.4, BLUE, char_space=2.0, align="center")

    title = str(data.get("title") or "")
    participant_name = str(data.get("participant_name") or "")
    university = str(data.get("university") or "")
    wording = str(data.get("wording") or "")

    if certificate_type == WINNER_TYPE:
        _centered_fitted(c, title, cx, 426, "Times-Bold", 31, 24, 660, WHITE, char_space=0.2)
        _accent_rule(c, cx, 410, 108)
        position_text = POSITION_UPPER.get(data.get("position")) or str(data.get("position_label") or "").upper()
        if position_text:
            char_space = 2.2
            position_size = _fit_size(position_text, "Helvetica-Bold", 28, 20, 300)
            position_width = stringWidth(position_text, "Helvetica-Bold", position_size) + (len(position_text) - 1) * char_space
            _draw_text(c, cx, 372, position_text, "Helvetica-Bold", position_size, BLUE, char_space=char_space, align="center")
            c.saveState()
            c.setStrokeColor(BLUE)
            c.setStrokeAlpha(0.65)
            c.setLineWidth(0.7)
            half = max(0, position_width / 2 + 12)
            c.line(cx - half - 86, 381, cx - half - 14, 381)
            c.line(cx + half + 14, 381, cx + half + 86, 381)
            c.setFillColor(BLUE)
            c.circle(cx - half - 90, 381, 1.4, fill=1, stroke=0)
            c.circle(cx + half + 90, 381, 1.4, fill=1, stroke=0)
            c.restoreState()
        lead_y = 334
        name_y = 282
        affiliation_y = 256
        body_top = 222
        name_max = 34
    else:
        _centered_fitted(c, title, cx, 424, "Times-Bold", 35, 26, 680, WHITE, char_space=0.2)
        _accent_rule(c, cx, 405, 104)
        lead_y = 373
        name_y = 320
        affiliation_y = 294
        body_top = 260
        name_max = 37

    lead = PRESENTATION_LINES.get(certificate_type, PRESENTATION_LINES[COMPETITOR_TYPE])
    _draw_text(c, cx, lead_y, lead, "Helvetica", 11.2, MUTED, char_space=0.35, align="center")

    _centered_fitted(c, participant_name, cx, name_y, "Times-Bold", name_max, 20, 640, WHITE)

    if certificate_type == GUEST_TYPE:
        role_label = CATEGORY_LABELS["GUEST"]
    else:
        role_label = CATEGORY_LABELS["COMPETITOR"]
    affiliation = role_label + (f"  ·  {university}" if university else "")
    _centered_fitted(c, affiliation, cx, affiliation_y, "Helvetica", 9.6, 7.4, 610, MUTED, char_space=0.3)

    # Body wording wraps cleanly and shrinks if a long event name or name needs it.
    body_size = 10.5
    max_body_width = 606
    lines = simpleSplit(wording, "Helvetica", body_size, max_body_width)
    while len(lines) > 4 and body_size > 8.4:
        body_size -= 0.5
        lines = simpleSplit(wording, "Helvetica", body_size, max_body_width)
    leading = body_size * 1.48
    c.saveState()
    c.setFillColor(BODY)
    c.setFont("Helvetica", body_size)
    for index, line in enumerate(lines[:5]):
        c.drawCentredString(cx, body_top - index * leading, line)
    c.restoreState()

    _footer(c, data)
    c.showPage()
    c.save()
    return buffer.getvalue()
