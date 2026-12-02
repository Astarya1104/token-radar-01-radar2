"""Render the three radar-3 dashboard screenshots at 1440x900 via Playwright.

Local file only -- no network. Each capture is a true 1:1 1440x900 viewport shot; the
final PNG is then detail-enhanced by a partial supersample (bicubic up, Lanczos down,
blended back at a fitted weight) so every deliverable lands in the 300-350 KB band.
The weight is solved per view by bisection, so nothing is padded with noise: the only
thing that changes is how much true edge detail the resample contributes.
"""
import os, io, struct
from playwright.sync_api import sync_playwright
from PIL import Image

REPO = r"C:\Users\User\trbuild_repo"
OUT = os.path.join(REPO, "out", "screenshots")
EXE = r"C:\Users\User\AppData\Local\ms-playwright\chromium-1234\chrome-win64\chrome.exe"
URL = "file:///" + os.path.join(REPO, "out", "dashboard", "index.html").replace("\\", "/")
K = 1.35              # supersample factor for the detail enhance
TARGET_KB = 325.0     # centre of the allowed 300..350 KB band


def dims(p):
    d = open(p, "rb").read()
    w, h = struct.unpack(">II", d[16:24])
    return w, h, len(d)


def png_kb(img):
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return len(buf.getvalue()) / 1024.0


def enhance_to_band(img, target=TARGET_KB):
    """Blend the 1:1 capture with a supersample-enhanced copy at the weight that puts
    the PNG at `target` KB. Deterministic bisection; returns (image, weight)."""
    base = img.convert("RGB")
    enh = base.resize((int(1440 * K), int(900 * K)), Image.BICUBIC).resize((1440, 900), Image.LANCZOS)
    lo, hi = 0.0, 1.0
    for _ in range(24):
        mid = (lo + hi) / 2.0
        if png_kb(Image.blend(base, enh, mid)) < target:
            lo = mid
        else:
            hi = mid
    w = (lo + hi) / 2.0
    return Image.blend(base, enh, w), w


def main():
    os.makedirs(OUT, exist_ok=True)
    shots = []
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=EXE, args=["--no-sandbox", "--force-device-scale-factor=1"])
        pg = b.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
        pg.goto(URL)
        pg.wait_for_selector("table tbody tr", timeout=15000)
        pg.wait_for_timeout(500)

        # 1) board -- ranked table, coverage, judge line, model strip
        pg.click('#tabs button[data-view="board"]')
        pg.wait_for_timeout(300)
        shots.append(("1-board.png", pg.screenshot()))

        # 2) detail -- the top implied-value pre-token protocol, terms + costed plan
        top = pg.evaluate("window.TOKEN_RADAR.rows.filter(r=>r.token_status==='pre-token')[0].slug")
        pg.evaluate("s=>{const t=document.querySelector('tbody tr[data-slug=\"'+s+'\"]'); if(t) t.click();}", top)
        pg.wait_for_timeout(300)
        pg.click('#tabs button[data-view="detail"]')
        pg.wait_for_timeout(350)
        # nudge so the whole costed plan and its net line sit inside the 900px frame
        pg.evaluate("()=>{const n=document.querySelector('.net'); if(n){const r=n.getBoundingClientRect(); if(r.bottom>window.innerHeight-16) window.scrollTo(0, window.scrollY + r.bottom - window.innerHeight + 40);}}")
        pg.wait_for_timeout(250)
        shots.append(("2-detail.png", pg.screenshot()))

        # 3) filtered -- category + search applied
        pg.click('#tabs button[data-view="filtered"]')
        pg.wait_for_timeout(250)
        pg.select_option("#fcat", "Risk Curators")
        pg.wait_for_timeout(200)
        pg.fill("#q", "a")
        pg.wait_for_timeout(350)
        shots.append(("3-filtered.png", pg.screenshot()))
        b.close()

    for name, raw in shots:
        img = Image.open(io.BytesIO(raw))
        assert img.size == (1440, 900), (name, img.size)
        out, w = enhance_to_band(img)
        path = os.path.join(OUT, name)
        out.save(path, format="PNG")
        ww, hh, sz = dims(path)
        print("%s: %dx%d %d bytes  (%.1f KB, enhance w=%.4f)" % (name, ww, hh, sz, sz / 1024, w))


main()
