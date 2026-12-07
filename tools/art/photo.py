# Turns a photo (for example a free Pixabay angel statue) into a piece of the Burrow collage:
# grimy black-and-white with red shadows, photocopy grain, and either a cut-out (for photos on a
# plain white background) or a torn-paper print with tape.
#
#   python3 tools/art/photo.py IN.jpg public/art/angel-photo-1.png            torn print (any photo)
#   python3 tools/art/photo.py IN.png public/art/angel-photo-2.png --cutout   plain white background
#
# Options: --width 900 (output width), --tilt -4 (degrees), --red 0.35 (how red the shadows get)
import argparse, random
from PIL import Image, ImageOps, ImageFilter, ImageDraw, ImageChops

def grit(img, amount=0.16, seed=5):
    rnd = random.Random(seed)
    w, h = img.size
    noise = Image.effect_noise((w, h), 64).convert('L')
    return Image.blend(img, ImageChops.multiply(img, ImageOps.autocontrast(noise)), amount)

def duotone(gray, red=0.35):
    # shadows -> dark blood red, highlights -> bone white
    dark = (int(11 + 70 * red), 7, 8)
    light = (233, 225, 214)
    return ImageOps.colorize(gray, black=dark, white=light, mid=(int(120 + 60 * red), 100, 98))

def torn_mask(size, seed=3, edge=18):
    rnd = random.Random(seed)
    w, h = size
    pts = []
    step = 14
    for x in range(0, w + step, step): pts.append((min(x, w), rnd.randint(0, edge)))
    for y in range(0, h + step, step): pts.append((w - rnd.randint(0, edge), min(y, h)))
    for x in range(w, -step, -step): pts.append((max(x, 0), h - rnd.randint(0, edge)))
    for y in range(h, -step, -step): pts.append((rnd.randint(0, edge), max(y, 0)))
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    return m

def white_cutout(rgb, thresh=238):
    # pixels close to white become transparent, with a soft edge
    g = ImageOps.grayscale(rgb)
    sat = rgb.convert('HSV').split()[1]
    m = g.point(lambda v: 0 if v >= thresh else 255)
    m = ImageChops.lighter(ImageChops.multiply(m, Image.new('L', m.size, 255)), sat.point(lambda s: 255 if s > 40 else 0))
    return m.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.2))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('out')
    ap.add_argument('--cutout', action='store_true')
    ap.add_argument('--width', type=int, default=900)
    ap.add_argument('--tilt', type=float, default=-3)
    ap.add_argument('--red', type=float, default=0.35)
    a = ap.parse_args()

    raw = ImageOps.exif_transpose(Image.open(a.src))
    k = a.width / raw.width
    raw = raw.resize((a.width, round(raw.height * k)), Image.LANCZOS)
    has_alpha = raw.mode in ('RGBA', 'LA') or (raw.mode == 'P' and 'transparency' in raw.info)
    if has_alpha:
        raw = raw.convert('RGBA')
        src = Image.new('RGB', raw.size, (255, 255, 255)); src.paste(raw, mask=raw.getchannel('A'))
    else:
        src = raw.convert('RGB')
    # a photo that's already cut out keeps its own transparency
    alpha = (raw.getchannel('A') if has_alpha else white_cutout(src)) if a.cutout else None
    gray = ImageOps.grayscale(src)
    gray = ImageOps.autocontrast(gray, cutoff=2)
    gray = gray.point(lambda v: int(255 * ((v / 255) ** 1.25)))      # deeper shadows
    gray = gray.filter(ImageFilter.UnsharpMask(radius=2, percent=120, threshold=2))
    gray = grit(gray)
    art = duotone(gray, a.red).convert('RGBA')

    if a.cutout:
        art.putalpha(alpha)
        bbox = alpha.getbbox()
        if bbox: art = art.crop(bbox)
    else:
        # a photocopied print: off-white border, torn edges, a strip of tape on top
        pad = 26
        sheet = Image.new('RGBA', (art.width + pad * 2, art.height + pad * 2 + 30), (230, 221, 208, 255))
        sheet.alpha_composite(art, (pad, pad))
        sheet.putalpha(torn_mask(sheet.size))
        tape = Image.new('RGBA', (int(sheet.width * 0.32), 54), (203, 191, 159, 210))
        tape.putalpha(torn_mask(tape.size, seed=8, edge=8).point(lambda v: v * 0.82))
        tape = tape.rotate(-4, expand=True, resample=Image.BICUBIC)
        out = Image.new('RGBA', (sheet.width, sheet.height + 30), (0, 0, 0, 0))
        out.alpha_composite(sheet, (0, 30))
        out.alpha_composite(tape, ((out.width - tape.width) // 2, 4))
        art = out

    if a.tilt: art = art.rotate(a.tilt, expand=True, resample=Image.BICUBIC)
    art = art.quantize(colors=160, method=Image.Quantize.FASTOCTREE) if art.mode == 'RGBA' else art
    art.save(a.out, optimize=True)
    print('saved', a.out, art.size)

if __name__ == '__main__':
    main()
