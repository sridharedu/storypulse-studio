import hashlib
import os
import subprocess
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
engine = root / "engine"
url = "http://127.0.0.1:43871/?export=1"
flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
with (root / "vite-check.log").open("w") as log:
    server = subprocess.Popen(
        ["node", str(engine / "node_modules/vite/bin/vite.js"), "--host", "127.0.0.1",
         "--port", "43871", "--strictPort"], cwd=engine, stdout=log, stderr=log,
        creationflags=flags,
    )
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(url, timeout=1).close()
                break
            except OSError:
                if server.poll() is not None:
                    raise RuntimeError("Vite exited")
                time.sleep(0.2)
        else:
            raise RuntimeError("Vite did not start")
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=os.environ.get("STORYPULSE_CHROME"),
                headless=True, args=["--use-gl=angle", "--use-angle=swiftshader",
                                     "--enable-unsafe-swiftshader", "--enable-webgl",
                                     "--ignore-gpu-blocklist"],
            )
            page = browser.new_page(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(url, wait_until="networkidle")
            page.wait_for_function("window.__STORYPULSE_READY__ === true", timeout=60000)
            assert page.evaluate("window.__STORYPULSE_RUNTIME__.rafId === 0")
            def frame(index):
                return page.evaluate("""f => {
                  window.renderAtFrame(f);
                  return document.getElementById('studioCanvas').toDataURL('image/png');
                }""", index)
            first = frame(48)
            frame(120)
            assert first == frame(48), "Backward seek changed the canvas"
            output = root / "validation"
            output.mkdir(exist_ok=True)
            page.screenshot(path=str(output / "v31_seek_f048.png"))
            page.evaluate("""() => window.__STORYPULSE_RUNTIME__.compileAndLoadPrompt(
                'A bird and a dog in misty twilight')""")
            frame(24)
            page.screenshot(path=str(output / "v31_prompt_f024.png"))
            assert not errors, errors
            print("Export clock, backward seek and prompt preview passed:",
                  hashlib.sha256(first.encode()).hexdigest()[:16])
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)
