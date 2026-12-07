# Renders every piece in pieces.py to public/art/<name>.png (transparent), then shrinks the PNGs.
# Needs Python with Playwright and a local Chrome:  python3 tools/art/render.py
import asyncio, os, sys
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
from pieces import P
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'art')

async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        exe = os.environ.get('CHROME', '/usr/bin/google-chrome')
        b = await p.chromium.launch(executable_path=exe if os.path.exists(exe) else None, args=['--no-sandbox'])
        pg = await b.new_page(device_scale_factor=1.5)
        for name, s in P.items():
            await pg.set_content(f'<html><body style="margin:0;background:transparent">{s}</body></html>')
            el = await pg.query_selector('svg')
            path = os.path.join(OUT, name + '.png')
            await el.screenshot(path=path, omit_background=True)
        await b.close()
    try:
        from PIL import Image
        for f in os.listdir(OUT):
            if f.endswith('.png'):
                fp = os.path.join(OUT, f); im = Image.open(fp).convert('RGBA')
                im.quantize(colors=128, method=Image.Quantize.FASTOCTREE).save(fp, optimize=True)
    except ImportError:
        pass
    print('rendered', len(P), 'pieces to', os.path.abspath(OUT))

asyncio.run(main())
