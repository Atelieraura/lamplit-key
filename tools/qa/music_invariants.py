#!/usr/bin/env python3
"""Music behaviour test on a real browser (Playwright, Chromium).

Taps through the game at random speeds (tabs, levels, music toggle) and checks, every 25 ms, the rules of MusicEngine:
  * never two tracks at once, not even while one fades
  * music off means silence
  * the final track matches where the player is (menu theme, or that level's track)
  * a level with no track is silent and the menu theme still stops

    npm run build && npx vite preview &            # serves http://localhost:4173/lamplit-key/
    pip install playwright && playwright install chromium
    python3 tools/qa/music_invariants.py normal 8       # or: slow 4   or: nol01 5
    python3 tools/qa/music_invariants.py normal 8 http://localhost:4173/lamplit-key/
"""
import asyncio, random, sys
from playwright.async_api import async_playwright
SAMPLER = """
(() => { window.__ov=0; window.__samples=0; window.__max=0;
  setInterval(() => { const d=document.documentElement.dataset.music||''; const n=d?d.split(',').length:0; window.__samples++; if(n>1) window.__ov++; window.__max=Math.max(window.__max,n); }, 25); })();
"""
URL=sys.argv[3] if len(sys.argv)>3 else "http://localhost:4173/lamplit-key/"
async def one(pw, seed, slow=False, drop_l01=False):
    rnd=random.Random(seed)
    b=await pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    ctx=await b.new_context(viewport={"width":390,"height":844}, has_touch=True, is_mobile=True, service_workers="block")
    await ctx.add_init_script(SAMPLER)
    pg=await ctx.new_page()
    async def handler(route):
        url=route.request.url
        if drop_l01 and url.endswith("l01.m4a"): return await route.fulfill(status=404, body="no")
        if slow and url.endswith(".m4a"): await asyncio.sleep(rnd.choice([0.4,1.2,2.2]))
        await route.continue_()
    await pg.route("**/*.m4a", handler)
    await pg.goto(URL); await pg.get_by_text("Light the lamp").click(); await pg.wait_for_timeout(rnd.choice([200,1500]))
    async def tab(n):
        # inside a level the tab bar is hidden, so leave through the level's own Exit button first
        for _ in range(2):
            if await pg.locator(".lvbar .back").count():
                await pg.locator(".lvbar .back").click(); await pg.wait_for_timeout(120)
        await pg.locator(".tab", has_text=n).click()
    async def toggle(): await tab("Desk"); await pg.locator(".toggle", has_text="Music").first.locator("button").click()
    async def level(): 
        await tab("The Line")
        if await pg.locator(".tile").count(): await pg.locator(".tile").first.click()
    for _ in range(26):
        r=rnd.random()
        try:
            if r<.22: await toggle()
            elif r<.55: await level()
            else: await tab(rnd.choice(["Primer","Ear","Desk","The Line"]))
        except Exception: pass
        await pg.wait_for_timeout(rnd.choice([30,90,200,500,1000]))
    # finish in a known place with music on
    await tab("Desk")
    chip=(await pg.locator(".toggle", has_text="Music").first.locator("button").inner_text()).strip().lower()
    music_on = chip=="on"
    if rnd.random()<.5: await toggle(); music_on = not music_on
    inlevel = rnd.random()<.5
    if inlevel: await level()
    else: await tab("Primer")
    await pg.wait_for_timeout(9000 if slow else 5000)
    d=await pg.evaluate("document.documentElement.dataset.music||''")
    ov=await pg.evaluate("window.__ov"); mx=await pg.evaluate("window.__max")
    expect = "" if not music_on else ("" if (inlevel and drop_l01) else ("l01" if inlevel else "menu"))
    ok = (d==expect) and ov==0
    await b.close()
    return ok, f"final='{d}' expected='{expect}' overlapSamples={ov} maxAtOnce={mx}"
async def main():
    mode=sys.argv[1]; n=int(sys.argv[2]); bad=0
    async with async_playwright() as pw:
        for seed in range(100,100+n):
            ok,msg=await one(pw,seed, slow=(mode=="slow"), drop_l01=(mode=="nol01"))
            bad+= (not ok); print(("OK  " if ok else "BAD ")+f"{mode} seed {seed}: {msg}")
    print(f"{mode}: failures {bad}/{n}")
asyncio.run(main())
