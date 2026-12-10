# Exports the owner-approved hero art at web sizes (lanczos). python -I scripts/images.py <repo-root>
import sys, os
from PIL import Image
root = sys.argv[1]; src = os.path.join(root, "img"); out = os.path.join(root, "web-src", "img")
os.makedirs(out, exist_ok=True)
hero = Image.open(os.path.join(src, "hero-v2.jpg")).convert("RGB")
close = Image.open(os.path.join(src, "closeup-v3.jpg")).convert("RGB")
def save(im, name, w, q=72):
    h = round(im.height * w / im.width)
    r = im.resize((w, h), Image.LANCZOS)
    r.save(os.path.join(out, name + ".webp"), "WEBP", quality=q, method=6)
    r.save(os.path.join(out, name + ".avif"), "AVIF", quality=max(40, q - 22))
    print(name, w, h)
for w in (2400, 1600, 960): save(hero, f"hero-{w}", w)
for w in (1600, 960): save(close, f"closeup-{w}", w)
# GL textures: hero 2048 wide, closeup 1024 wide (webp)
save(hero, "tex-hero", 2048, 80); save(close, "tex-closeup", 1280, 80)
# mobile story crops (3 stills): full painting centre crop, the woman + hand, the coin close-up
W, H = hero.size
crops = {"m-1": (int(W*0.22), 0, int(W*0.22)+int(H*0.8), H), "m-2": (int(W*0.60), int(H*0.10), int(W*0.60)+int(H*0.62), int(H*0.10)+int(H*0.83))}
for k, box in crops.items(): save(hero.crop(box), k, 780)
cw, ch = close.size
save(close.crop((0, int(ch*0.17), int(ch*0.83/1.1), ch)), "m-3", 780)
# og image 1200x630 from the hero
# the hero is wider than 1200:630, so crop the sides (centred on the river, both figures kept as far as the ratio allows)
cw = min(W, int(H * 1200 / 630)); cx = (W - cw) // 2
og = hero.crop((cx, 0, cx + cw, H)).resize((1200, 630), Image.LANCZOS)
og.save(os.path.join(out, "og.jpg"), "JPEG", quality=82)
