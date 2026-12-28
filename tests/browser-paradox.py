"""Actual production-rendered game + WebGL, using a local test-only Worker adapter."""
import math
import os
from pathlib import Path
import subprocess
import time
import unittest
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
class ParadoxBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server=subprocess.Popen(["node","tests/serve-rendered.mjs"],cwd=ROOT,stdout=subprocess.PIPE,text=True)
        for _ in range(20):
            line=cls.server.stdout.readline().strip()
            if line.startswith("PORT "):
                cls.origin="http://127.0.0.1:"+line.split()[1];break
        else: raise RuntimeError("Local fixture did not start")
        cls.pw=sync_playwright().start()
        # Use full Chromium's headless browser, not the separate headless
        # shell; CI software WebGL needs a foreground compositor.
        executable=os.getenv("CHROMIUM")
        cls.browser=cls.pw.chromium.launch(
          **({"executable_path": executable} if executable else {"channel":"chromium"}),
          args=["--enable-unsafe-swiftshader","--use-angle=swiftshader",
                "--disable-backgrounding-occluded-windows","--disable-renderer-backgrounding",
                "--disable-background-timer-throttling"])
    @classmethod
    def tearDownClass(cls):
        cls.browser.close();cls.pw.stop()
        cls.server.terminate();cls.server.wait(timeout=10);cls.server.stdout.close()
    def setUp(self):
        self.errors=[]
        self.page=self.browser.new_page(viewport={"width":1100,"height":760},reduced_motion="reduce",service_workers="allow")
        self.page.bring_to_front()
        self.page.set_default_timeout(10000)
        self.page.on("pageerror",lambda e:self.errors.append(str(e)))
        self.page.on("console",lambda m:self.errors.append(m.text) if m.type=="error" and "Echo Arena failed to initialize" in m.text else None)
        self.page.route("**/*",lambda route:route.continue_() if route.request.url.startswith(self.origin+"/") else route.abort())
        self.page.add_init_script("""localStorage.setItem('echo-arena-settings-v1',JSON.stringify({volume:0,screenShake:false,flash:0,haptics:false,highContrast:false,quality:'low',gamepad:false}))""")
        self.page.goto(self.origin+"/",wait_until="domcontentloaded")
        expect(self.page.get_by_role("button",name="Играть",exact=True)).to_be_enabled()
    def tearDown(self):
        self.page.context.close()
        self.assertEqual(self.errors,[])
    def mode(self,name):
        self.page.locator(".paradox-mode").filter(has_text=name).first.click()
    def start(self):
        self.page.locator(".paradox-launch .primary-button").click()
        expect(self.page.locator("canvas")).to_be_visible(timeout=20000)
        self.page.bring_to_front()
        # A visible canvas alone does not establish that the simulation runs.
        initial=self.tick()
        self.page.wait_for_function(
          "initial => Number(document.querySelector('.hud-time strong').textContent) !== initial",
          arg=initial,timeout=45000)
    def tick(self):
        return float(self.page.locator(".hud-time strong").inner_text())
    def move(self,x,y,seconds):
        p=self.page
        box=p.locator("canvas").bounding_box()
        scale=min(box["width"]/960,box["height"]/600)
        target_x=box["x"]+(box["width"]-960*scale)/2+x*scale
        target_y=box["y"]+(box["height"]-600*scale)/2+y*scale
        p.mouse.move(target_x,target_y);p.mouse.down()
        initial=self.tick()
        p.wait_for_function(
          "target => Number(document.querySelector('.hud-time strong').textContent) <= target || !!document.querySelector('.result-overlay')",
          arg=initial-math.ceil(seconds)-1,timeout=60000)
        p.mouse.up()
        # Explicit pulse after moving to the target; no mutation or test cheats.
        p.keyboard.press("Space")
    def test_puzzle_win_real_route(self):
        p=self.page
        self.mode("Головоломка")
        self.start()
        self.move(185,170,1.9)
        self.move(775,170,3.0)
        self.move(480,457,2.4)
        expect(p.locator(".result-overlay")).to_be_visible(timeout=120000)
        expect(p.locator(".result-cause")).to_contain_text("Все три плиты")
        self.assertTrue(p.locator(".echo-replay").count() or p.get_by_text("Тепловая карта",exact=False).count())
        self.assertTrue(p.evaluate("JSON.parse(localStorage.getItem('echo-arena-paradox-v1')).puzzleWon"))
    def test_roguelike_upgrade_freezes(self):
        p=self.page
        self.mode("Рогалик")
        p.locator(".paradox-option").filter(has_text="Хранитель").click()
        self.start()
        # Follow a route around the arena while actually pulsing, until the
        # first level-up interrupts the loop.
        for _ in range(180):
            if p.locator(".paradox-upgrade-dialog").count():break
            if p.locator(".result-overlay").is_visible():self.fail("Roguelike ended before the first offer")
            direction=("d","s","a","w")[_%4]
            p.keyboard.down(direction);p.keyboard.press("Space")
            p.wait_for_timeout(620);p.keyboard.up(direction)
        modal=p.locator(".paradox-upgrade-dialog")
        expect(modal).to_be_visible(timeout=8000)
        before=self.tick()
        p.wait_for_timeout(850)
        self.assertEqual(self.tick(),before)
        modal.get_by_role("button").first.click()
        expect(modal).not_to_be_visible()
        p.wait_for_function("before => Number(document.querySelector('.hud-time strong').textContent) < before",arg=before,timeout=45000)
    def test_bossrush_spawns_named_boss(self):
        p=self.page
        self.mode("Битва с боссами")
        self.start()
        expect(p.locator(".boss-alert")).to_be_visible(timeout=90000)
        expect(p.locator(".boss-alert")).to_contain_text("Сборщик",ignore_case=True)
        expect(p.locator(".paradox-objective")).to_contain_text("0/3")
        p.keyboard.press("Escape")
        expect(p.get_by_role("dialog").filter(has_text="Пауза")).to_be_visible()

    def test_offline_after_online_game(self):
        p=self.page
        p.wait_for_function("navigator.serviceWorker.controller !== null",timeout=20000)
        # Fetch the entry and the dynamically loaded Pixi game through the
        # active service worker once while online.
        p.reload(wait_until="domcontentloaded")
        expect(p.get_by_role("button",name="Играть",exact=True)).to_be_enabled()
        self.mode("Дзен");self.start()
        p.wait_for_timeout(900)
        p.context.set_offline(True)
        p.reload(wait_until="domcontentloaded")
        expect(p.get_by_role("button",name="Играть",exact=True)).to_be_enabled(timeout=15000)
        self.mode("Дзен");self.start()
        before=self.tick()
        p.wait_for_function("before => Number(document.querySelector('.hud-time strong').textContent) > before",arg=before,timeout=45000)

    def test_command_menu_layout_and_navigation(self):
        p=self.page
        launch=p.get_by_role("button",name="Играть",exact=True)
        for width,height in [(1440,900),(1100,760),(390,844),(320,720)]:
            p.set_viewport_size({"width":width,"height":height})
            expect(launch).to_be_enabled()
            self.assertEqual(p.locator(".paradox-mode").count(),9)
            self.assertLessEqual(p.evaluate("document.documentElement.scrollWidth"),width)
            pos=launch.bounding_box()
            self.assertLessEqual(pos["y"]+pos["height"],height+1)
            font=p.locator("#game-title").evaluate("e => getComputedStyle(e).fontFamily")
            self.assertNotIn("Times New Roman",font)
            if width==1440:
                size=p.locator(".command-menu").evaluate("e=>[e.scrollHeight,e.clientHeight]")
                self.assertLessEqual(size[0],size[1]+2)
        p.set_viewport_size({"width":1440,"height":900})
        p.get_by_role("button",name="Кампания",exact=True).first.click()
        expect(p.locator(".campaign-stages")).to_be_visible()
        self.assertEqual(p.locator(".campaign-stages button:disabled").count(),4)
        self.mode("Дзен")
        p.locator(".arena-options button").filter(has_text="Ледяной архив").click()
        expect(p.locator(".arena-card-heading")).to_contain_text("Ледяной архив")
        for label in ["Коллекция","Статистика","Настройки"]:
            p.get_by_role("button",name=label,exact=True).click()
            expect(p.get_by_role("dialog")).to_be_visible()
            p.keyboard.press("Escape")
            expect(p.get_by_role("dialog")).to_have_count(0)
        expect(launch).to_be_enabled()

    def test_mobile_zen_pause_and_legacy_storage(self):
        p=self.page
        p.set_viewport_size({"width":320,"height":720})
        p.evaluate("""localStorage.setItem('echo-arena-progress-v1',JSON.stringify({best:4321,dailyBest:11,dailyDay:'2000-01-01',attempts:3,unlocked:['prism-trail'],recent:[]}))""")
        p.reload(wait_until="domcontentloaded")
        expect(p.get_by_role("button",name="Играть",exact=True)).to_be_enabled()
        self.mode("Дзен")
        p.locator(".paradox-option").filter(has_text="Ледяной архив").click()
        self.start()
        p.wait_for_timeout(1400)
        p.keyboard.press("Escape")
        expect(p.get_by_role("dialog").filter(has_text="Пауза")).to_be_visible()
        before=self.tick();p.wait_for_timeout(750);self.assertEqual(self.tick(),before)
        self.assertLessEqual(p.evaluate("document.documentElement.scrollWidth"),320)
        p.once("dialog",lambda d:d.accept())
        p.get_by_role("button",name="Завершить и показать результат").click()
        expect(p.locator(".result-overlay")).to_be_visible()
        self.assertEqual(p.evaluate("JSON.parse(localStorage.getItem('echo-arena-progress-v1')).best"),4321)
        self.assertEqual(p.evaluate("JSON.parse(localStorage.getItem('echo-arena-paradox-v1')||'{}').attempts||0"),0)

if __name__=="__main__":
    unittest.main(verbosity=2)
