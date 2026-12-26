"""Pictures of what EditorCheck saw: picture.py FROM_FOLDER TO_FOLDER. Needs Pillow and an Arial-like font."""
import json, pathlib, sys
from PIL import Image, ImageDraw, ImageFont

fonts = '/usr/share/fonts/truetype/liberation/LiberationSans-%s.ttf'
other = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'

def picture(page, folder, k=1):
    w, h = page['size']
    image = Image.new('RGB', (round(w * k), round(h * k)))
    for box, clip, rgb, *text in page['drawn']:
        x, y, bw, bh = box
        cx, cy, cw, ch = clip
        if isinstance(rgb, str):
            whole = Image.open(folder / rgb).resize((round(bw * k), round(bh * k)), Image.LANCZOS)
            image.paste(whole.crop((0, max(0, round((cy - y) * k)), whole.width, min(whole.height, round((cy + ch - y) * k)))), (round(x * k), round(max(y, cy) * k)))
            continue
        colour = (rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255)
        l, t, r, b = (round(v * k) for v in (max(x, cx), max(y, cy), min(x + bw, cx + cw), min(y + bh, cy + ch)))
        if not text:
            if r > l and b > t: image.paste(colour, (l, t, r, b))
            continue
        size, align, bold, lines, wrap = text
        part = (max(0, round(cx * k)), max(0, round(cy * k)), round((cx + cw) * k), round((cy + ch) * k))
        if part[2] <= part[0] or part[3] <= part[1]: continue
        piece = image.crop(part)
        draw = ImageDraw.Draw(piece)
        high = -(-size * 6 // 5)
        for i, line in enumerate(lines):
            font = ImageFont.truetype(other if any(ord(c) > 0x2100 for c in line) else fonts % ('Bold' if bold else 'Regular'), round(size * k))
            wide = font.getlength(line) / k
            at = x if align == 0 else x + bw - wide if align == 2 else x + (bw - wide) / 2
            top = y + i * high if wrap else y + (bh - high) / 2
            draw.text((at * k - part[0], top * k - part[1]), line, colour, font)
        image.paste(piece, part[:2])
    return image

for file in sorted(pathlib.Path(sys.argv[1]).glob('*.page.json')):
    picture(json.loads(file.read_text()), file.parent).save(pathlib.Path(sys.argv[2]) / file.name.replace('.page.json', '.png'))
