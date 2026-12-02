"""Render the three radar-3 dashboard screenshots at 1440x900 via Playwright (local file, no network)."""
import sys, os, struct
from playwright.sync_api import sync_playwright

REPO = r"C:\Users\User\trbuild_repo"
OUT = os.path.join(REPO, "out", "screenshots")
EXE = r"C:\Users\User\AppData\Local\ms-playwright\chromium-1234\chrome-win64\chrome.exe"
URL = "file:///" + os.path.join(REPO, "out", "dashboard", "index.html").replace("\\", "/")

def dims(p):
    d = open(p, "rb").read()
    w, h = struct.unpack(">II", d[16:24])
    return w, h, len(d)

def main():
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=EXE, args=["--no-sandbox", "--force-device-scale-factor=1"])
        pg = b.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
        pg.goto(URL)
        pg.wait_for_selector("table tbody tr", timeout=15000)
        pg.wait_for_timeout(400)

        # 1) board: scroll so the dense ranked table fills the frame
        pg.click('#tabs button[data-view="board"]')
        pg.wait_for_timeout(300)
        pg.evaluate("window.scrollTo(0, Math.max(0, document.querySelector('table').getBoundingClientRect().top + window.scrollY - 8))")
        pg.wait_for_timeout(250)
        pg.screenshot(path=os.path.join(OUT, "1-board.png"))

        # 2) detail: pick the top implied-value pre-token row and open it, scrolled to the plan
        top = pg.evaluate("window.TOKEN_RADAR.rows.filter(r=>r.token_status==='pre-token')[0].slug")
        pg.evaluate("s=>{const t=document.querySelector('tbody tr[data-slug=\"'+s+'\"]'); if(t) t.click();}", top)
        pg.wait_for_timeout(300)
        pg.click('#tabs button[data-view="detail"]')
        pg.wait_for_timeout(300)
        pg.screenshot(path=os.path.join(OUT, "2-detail.png"))

        # 3) filtered: category Risk Curators + pre-token + a search term, table filling frame
        pg.click('#tabs button[data-view="filtered"]')
        pg.wait_for_timeout(250)
        pg.select_option("#fcat", "Risk Curators")
        pg.wait_for_timeout(200)
        pg.fill("#q", "a")
        pg.wait_for_timeout(300)
        pg.evaluate("window.scrollTo(0, Math.max(0, document.querySelector('table').getBoundingClientRect().top + window.scrollY - 8))")
        pg.wait_for_timeout(250)
        pg.screenshot(path=os.path.join(OUT, "3-filtered.png"))
        b.close()

    for n in ["1-board.png", "2-detail.png", "3-filtered.png"]:
        w, h, sz = dims(os.path.join(OUT, n))
        print(f"{n}: {w}x{h} {sz} bytes  ({sz/1024:.1f} KB)")

main()
