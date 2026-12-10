# Stock logos for the board: validate the raw downloads (work/logos-raw, untrusted), re-encode the good ones to
# 96x96 PNG + WebP in web-src/img/logos/ (re-encoding drops anything that is not pixels), write a contact sheet.
# python -I scripts/logos.py <raw_dir> <out_dir> [reject,list]
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

raw, out = Path(sys.argv[1]), Path(sys.argv[2])
reject = set(filter(None, (sys.argv[3] if len(sys.argv) > 3 else "").split(",")))
out.mkdir(parents=True, exist_ok=True)
names = json.loads((raw / "names.json").read_text(encoding="utf8"))
ok, bad, style = [], [], {}
sheet = Image.new("RGB", (10 * 120, ((len(names) + 9) // 10) * 130), (241, 239, 230))
d = ImageDraw.Draw(sheet)
for i, sym in enumerate(names):
    p = raw / f"{sym}.png"
    try:
        if p.read_bytes()[:8] != b"\x89PNG\r\n\x1a\n":
            raise ValueError("not a png")
        im = Image.open(p)
        im.load()
        if im.width < 24 or im.height < 24 or im.width > 2048 or im.height > 2048:
            raise ValueError(f"size {im.size}")
        im = im.convert("RGBA")
        bbox = im.getchannel("A").getbbox()
        if not bbox:
            raise ValueError("empty")
        # fit on a 96 px transparent square, 8 px inset
        im = im.crop(bbox)
        s = 80 / max(im.size)
        im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
        tile = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
        tile.paste(im, ((96 - im.width) // 2, (96 - im.height) // 2), im)
        x, y = (i % 10) * 120 + 12, (i // 10) * 130 + 8
        sheet.paste(tile, (x, y), tile)
        d.text((x, y + 100), sym + (" X" if sym in reject else ""), fill=(29, 35, 64))
        if sym in reject:
            raise ValueError("rejected on the contact sheet (wrong company or unreadable)")
        # chip style: "fill" = the logo brings its own square background (shown as a round crop),
        # "light" = white/pale marks that need the ink chip, else "paper" (cream chip)
        a = im.getchannel("A")
        corners = [a.getpixel((0, 0)), a.getpixel((im.width - 1, 0)), a.getpixel((0, im.height - 1)), a.getpixel((im.width - 1, im.height - 1))]
        px = [c for c in im.getdata() if c[3] > 128]
        lum = sum(0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b, _ in px) / max(1, len(px)) / 255
        style[sym] = "fill" if min(corners) > 200 and 0.85 < im.width / im.height < 1.18 else "light" if lum > 0.82 else "paper"
        # set by eye on the contact sheet: MSFT's squares are the logo, not a background; GME's G is white
        style[sym] = {"MSFT": "paper", "GME": "light"}.get(sym, style[sym])
        tile.save(out / f"{sym}.png", optimize=True)
        tile.save(out / f"{sym}.webp", quality=88, method=6)
        ok.append(sym)
    except Exception as e:  # noqa: BLE001
        bad.append(f"{sym}: {e}")
sheet.save(raw / "contact-sheet.png")
(out / "logos.json").write_text(json.dumps({"have": ok, "style": {k: style[k] for k in ok}, "source": "financialmodelingprep.com/image-stock (public), nominative use to identify each stock"}, indent=1), encoding="utf8")
print("ok", len(ok), "bad", len(bad))
for b in bad:
    print("  ", b)
