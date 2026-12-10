import sys, json, time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1].rstrip("/")  # e.g. http://localhost:8765/NutriVibeAI
OUT = sys.argv[2]
combos = [(l, t, d) for l in ("ko", "zh", "en") for t in ("light", "dark") for d in ("desktop", "mobile")]
if len(sys.argv) > 3:
    combos = combos[: int(sys.argv[3])]
ING = {"ko": "달걀, 두부, 양파, 감자", "zh": "鸡蛋, 豆腐, 土豆, 西红柿", "en": "egg, potato, onion, chicken"}
results = []
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    for loc, theme, dev in combos:
        vp = {"width": 1280, "height": 900} if dev == "desktop" else {"width": 390, "height": 844}
        ctx = b.new_context(viewport=vp, device_scale_factor=1 if dev == "desktop" else 2, is_mobile=dev == "mobile", has_touch=dev == "mobile")
        ctx.add_init_script(f"try{{localStorage.setItem('nv-ui-locale','{loc}');localStorage.setItem('nv-ui-theme','{theme}');localStorage.setItem('nutrivibe:onboarding-done','1')}}catch(e){{}}")
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        tag = f"{loc}-{theme}-{dev}"
        r = {"combo": tag}
        try:
            page.goto(BASE + "/", wait_until="networkidle")
            page.fill("#ingredients", ING[loc])
            page.wait_for_selector("[data-testid=hero-stage][data-stage-status=ready]", timeout=30000)
            time.sleep(1.5)
            r["hero"] = True
            page.locator("[data-testid=hero-3d]").screenshot(path=f"{OUT}/{tag}-home-hero.png")
            page.click("[data-testid=generate-recipes]")
            page.wait_for_url("**/recipes/**", timeout=60000)
            page.wait_for_selector("article a[href*='recipes/view']", timeout=30000)
            time.sleep(1.2)
            page.screenshot(path=f"{OUT}/{tag}-cards.png")
            href = page.locator("article a[href*='recipes/view']").first.get_attribute("href")
            r["href"] = href
            page.locator("article a[href*='recipes/view']").first.click()
            page.wait_for_selector("[data-testid=recipe-3d]", timeout=30000)
            mode = page.get_attribute("[data-testid=recipe-3d]", "data-r3d-mode")
            r["mode"] = mode
            page.wait_for_selector("[data-testid=r3d-stage][data-stage-status=ready]", timeout=30000)
            page.locator("[data-testid=recipe-3d]").scroll_into_view_if_needed()
            time.sleep(1.5)
            t0 = page.inner_text("[data-testid=r3d-step-text]")
            page.locator("[data-testid=recipe-3d]").screenshot(path=f"{OUT}/{tag}-steps-1.png")
            page.click("[data-testid=r3d-next]")
            time.sleep(1.5)
            t1 = page.inner_text("[data-testid=r3d-step-text]")
            r["stepChanged"] = t0 != t1
            r["count"] = page.inner_text("[data-testid=r3d-count]")
            r["rowActive"] = page.get_attribute("[data-testid=step-row-1]", "class")
            page.locator("[data-testid=recipe-3d]").screenshot(path=f"{OUT}/{tag}-steps-2.png")
            page.click("[data-testid=r3d-tab-ingredients]")
            page.wait_for_selector("[data-testid=r3d-stage][data-stage-status=ready]", timeout=30000)
            time.sleep(1.2)
            page.locator("[data-testid=r3d-legend] button").first.click()
            time.sleep(0.8)
            page.locator("[data-testid=recipe-3d]").screenshot(path=f"{OUT}/{tag}-ingredients.png")
            # nonblank canvas check
            r["canvasPixels"] = page.evaluate("""() => { const c = document.querySelector('[data-testid=r3d-stage] canvas'); return c ? [c.width, c.height] : null }""")
            r["korHan"] = None
            if loc == "ko":
                txt = page.inner_text("[data-testid=recipe-3d]")
                import re
                r["korHan"] = bool(re.search(r"[\u3400-\u9fff]", txt))
            page.goto(BASE + "/shopping-list/", wait_until="networkidle")
            if page.locator("[data-testid=basket-3d]").count():
                page.locator("input[type=checkbox]").first.check()
                time.sleep(0.9)
                r["basket"] = page.inner_text("[data-testid=basket-3d]")
                page.screenshot(path=f"{OUT}/{tag}-shopping.png")
        except Exception as e:
            r["error"] = str(e)[:300]
            page.screenshot(path=f"{OUT}/{tag}-error.png")
        r["errors"] = [e for e in errs if "favicon" not in e][:5]
        results.append(r)
        print(json.dumps(r, ensure_ascii=False), flush=True)
        ctx.close()
    b.close()
