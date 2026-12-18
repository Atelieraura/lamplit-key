#!/usr/bin/env python3
"""No-scroll layout check on a real browser (Playwright, Chromium).

Opens every screen and state at several phone sizes and reports any screen whose content is taller than its stage,
which is the thing that would force the player to scroll. Run against a build served by `vite preview`:

    npm run build && npx vite preview &
    python3 tools/qa/layout_check.py                      # http://localhost:4173/lamplit-key/
    python3 tools/qa/layout_check.py http://localhost:4173/lamplit-key/ --shots /tmp/shots
"""
import asyncio, json, sys
from playwright.async_api import async_playwright

URL = next((a for a in sys.argv[1:] if a.startswith("http")), "http://localhost:4173/lamplit-key/")
SHOTS = sys.argv[sys.argv.index("--shots") + 1] if "--shots" in sys.argv else None
SIZES = [("iPhone SE", 375, 667), ("iPhone 14", 390, 844), ("iPhone Pro Max", 430, 932)]
SEED = {
    "v": 1,
    "settings": {"haptics": True, "mode": "both", "toneHz": 620, "volume": 0.9, "keyWpm": 10, "ambience": False, "music": False, "musicVolume": 0.6},
    "primer": {"count": 12, "recent": [], "items": {}},
    "ear": {"count": 14, "recent": [], "items": {}, "skill": 0.05, "tally": [12, 0, 30, 30, 0], "best": [0, 0, 0, 0, 0]},
    "story": {"solved": {f"l{n:02d}": 3 for n in range(1, 10)}},
}

async def overflow(pg):
    return await pg.evaluate("""() => { const m=document.querySelector('.main'); if(!m) return null;
        const r=m.getBoundingClientRect(); const dock=document.querySelector('.dock');
        return {over: m.scrollHeight - m.clientHeight, h: Math.round(m.clientHeight)}; }""")

async def run(pw, name, w, h, shot):
    b = await pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    ctx = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, has_touch=True, is_mobile=True, service_workers="block")
    await ctx.add_init_script(f"localStorage.setItem('lamplit-key:v1', {json.dumps(json.dumps(SEED))});")
    pg = await ctx.new_page()
    await pg.goto(URL); await pg.get_by_text("Light the lamp").click(); await pg.wait_for_timeout(2500)
    results = []
    async def check(label):
        await pg.wait_for_timeout(250)
        o = await overflow(pg)
        results.append((label, o))
        if shot and label in shot: await pg.screenshot(path=f"{SHOTS}/{name.replace(' ','_')}_{label.replace(' ','_').replace(':','')}.png")
    tab = lambda t: pg.locator(".tab", has_text=t).click()
    # Primer
    await tab("Primer")
    for m in ["learn", "send", "read"]:
        await pg.get_by_role("button", name=m, exact=True).click(); await check(f"primer {m}")
    # Ear
    await tab("Ear")
    for i in range(5):
        await pg.locator(".topline .chip").nth(i).click(); await check(f"ear stage {i+1}")
        await pg.locator(".lampbtn").click(); await pg.wait_for_timeout(300)
        if i == 0:
            await pg.get_by_text("Short is no").click()
        else:
            await pg.locator(".kb .tk").nth(12).click(); await pg.wait_for_timeout(120)
            await pg.locator(".tk", has_text="CHECK").click()
        await check(f"ear stage {i+1} answered")
    # Story list and levels
    await tab("The Line"); await check("story list")
    for n in range(10):
        await tab("The Line")
        await pg.locator(".tile").nth(n).click(); await pg.wait_for_timeout(300)
        await check(f"level {n+1} brief")
        await pg.get_by_role("button", name="Begin").click(); await pg.wait_for_timeout(200)
        await pg.locator(".lampbtn").click(); await pg.wait_for_timeout(250)
        # force a wrong answer so the note line is on screen
        if await pg.locator(".opts .chip").count(): await pg.locator(".opts .chip").first.click()
        elif await pg.locator(".row2 .btn").count() and n == 0: await pg.locator(".row2 .btn").first.click()
        await check(f"level {n+1} play")
        for _ in range(2):
            if await pg.locator(".lvbar .back").count(): await pg.locator(".lvbar .back").click(); await pg.wait_for_timeout(150)
    # Desk
    await tab("Desk")
    for k in ["sound", "hand", "more"]:
        await pg.get_by_role("button", name=k, exact=True).click(); await check(f"desk {k}")
    await b.close()
    return results

async def main():
    bad = 0
    async with async_playwright() as pw:
        for name, w, h in SIZES:
            res = await run(pw, name, w, h, set(["primer learn","primer send","primer read","ear stage 2 answered","story list","level 3 play","level 5 play","level 7 play","level 6 play","level 2 play","level 10 play","desk sound"]) if SHOTS else None)
            over = [(l, o) for l, o in res if o and o["over"] > 1]
            bad += len(over)
            print(f"{name:15s} {w}x{h}: {len(res)} screens checked, {len(over)} overflow")
            for l, o in over: print(f"    OVERFLOW {l}: {o['over']}px taller than its {o['h']}px stage")
    print("TOTAL OVERFLOWS:", bad)
asyncio.run(main())
