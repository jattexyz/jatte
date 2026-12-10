# Cuts the owner-approved paintings into parallax layers from their ORIGINAL pixels (no regeneration).
#   hero-v2.jpg   -> back (sky, far bank, river, grass; figures filled), grass strip, left (tree + seated man),
#                    right (woman + parasol + arm + coin), plus a water mask for the ripple shader
#   closeup-v3.jpg -> cback (bushes, river; arm filled), hand (glove, coin, sleeve), plus a water mask
# Masks: rembg isnet-general-use on crops (figures, hand) + hand-tuned polygons / colour masks (tree canopy,
# parasol canopy, sleeve) that rembg misses. Holes in the back layers are filled per row by mirroring the
# neighbouring pixels (river and grass are horizontal textures, so the fill keeps real paint dots), then the
# seams are cleaned with cv2.inpaint. Exports full source resolution, cropped to each layer's box, webp + avif.
#   python -I scripts/layers.py <repo-root>
import sys, os, json
import numpy as np, cv2
from PIL import Image, ImageDraw
from rembg import new_session, remove

root = sys.argv[1]
OUT = os.path.join(root, "web-src", "img", "layers"); os.makedirs(OUT, exist_ok=True)
WORK = os.path.join(root, "work", "layers"); os.makedirs(WORK, exist_ok=True)
sess = new_session("isnet-general-use")

def isnet(img, box):
    m = remove(img.crop(box), session=sess, only_mask=True)
    full = Image.new("L", img.size, 0); full.paste(m, box[:2])
    return np.asarray(full).astype(np.float32) / 255

def poly(size, pts):
    m = Image.new("L", size, 0); ImageDraw.Draw(m).polygon(pts, fill=255)
    return np.asarray(m).astype(np.float32) / 255

def soften(m, r):
    k = r * 2 + 1
    return cv2.GaussianBlur(m, (k, k), r / 2)

def close_holes(m, k):
    b = (m > 0.5).astype(np.uint8)
    b = cv2.morphologyEx(b, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    return np.maximum(m, b.astype(np.float32))

def row_fill(rgb, hole):
    """Fill hole pixels row by row by mirroring the nearest NON-hole pixels left and right of each run, crossfaded."""
    out = rgb.copy(); H, W, _ = rgb.shape
    for y in range(H):
        row = hole[y]
        if not row.any(): continue
        free = np.where(~row)[0]
        x = 0
        while x < W:
            if not row[x]: x += 1; continue
            a = x
            while x < W and row[x]: x += 1
            b = x; n = b - a; k = np.arange(n)
            lf = free[free < a][::-1]; rf = free[free >= b]
            L = rgb[y, lf[k % len(lf)]] if len(lf) else None
            R = rgb[y, rf[(n - 1 - k) % len(rf)]] if len(rf) else None
            if L is not None and R is not None:
                t = (k / max(1, n - 1))[:, None]; t = t * t * (3 - 2 * t)
                out[y, a:b] = L * (1 - t) + R * t
            else:
                out[y, a:b] = L if L is not None else R
    return out

def fill_back(rgb, alpha, grow=6, vertical=False):
    hole = cv2.dilate((alpha > 0.04).astype(np.uint8), np.ones((grow * 2 + 1, grow * 2 + 1), np.uint8)) > 0
    if vertical:  # a long horizontal hole (the arm): mirror the bushes down and the river up instead
        f = row_fill(rgb.astype(np.float32).transpose(1, 0, 2), hole.T).transpose(1, 0, 2).copy()
    else:
        f = row_fill(rgb.astype(np.float32), hole)
    # vertical smear of the row fill reads as streaks: soften it a little inside the hole only, then inpaint the seam
    sm = cv2.GaussianBlur(f, (0, 0), sigmaX=2.2 if vertical else 0.6, sigmaY=0.6 if vertical else 2.2)
    f = np.where(hole[..., None], sm, f)
    seam = (cv2.dilate(hole.astype(np.uint8), np.ones((5, 5), np.uint8)) - cv2.erode(hole.astype(np.uint8), np.ones((5, 5), np.uint8)))
    f = cv2.inpaint(np.clip(f, 0, 255).astype(np.uint8), seam, 3, cv2.INPAINT_TELEA)
    return f

def export(rgb, alpha, name, q=86, small=None, window=None):
    """Crop to the alpha box (or full), save webp + avif with alpha; return the box in source uv (y down)."""
    H, W, _ = rgb.shape
    if alpha is None:
        box = (0, 0, W, H); im = Image.fromarray(rgb.astype(np.uint8), "RGB")
    else:
        ys, xs = np.where(alpha > 0.01)
        box = (max(0, xs.min() - 2), max(0, ys.min() - 2), min(W, xs.max() + 3), min(H, ys.max() + 3))
        a8 = (np.clip(alpha, 0, 1) * 255).astype(np.uint8)
        im = Image.fromarray(np.dstack([rgb.astype(np.uint8), a8]), "RGBA").crop(box)
    im.save(os.path.join(OUT, name + ".webp"), "WEBP", quality=q, method=6, exact=True)
    im.save(os.path.join(OUT, name + ".avif"), "AVIF", quality=q - 20)
    print(name, im.size, box)
    if small:  # the same layer for the first paint / smaller screens: whole-image scale factor small/W, lanczos
        s = small / W
        sm = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
        sm.save(os.path.join(OUT, f"{name}-s.webp"), "WEBP", quality=q - 6, method=6, exact=True)
        sm.save(os.path.join(OUT, f"{name}-s.avif"), "AVIF", quality=q - 30)
        print(" ", name + "-s", sm.size)
    if window:  # phone still: the layer clipped to a window of the painting, full source resolution
        x0, x1 = int(window[0] * W), int(window[1] * W)
        full = Image.new(im.mode, (W, H)); full.paste(im, box[:2])
        wc = full.crop((x0, 0, x1, H))
        wc.save(os.path.join(OUT, f"{name}-m.webp"), "WEBP", quality=q - 14, method=6, exact=True)
        wc.save(os.path.join(OUT, f"{name}-m.avif"), "AVIF", quality=q - 38)
        print(" ", name + "-m", wc.size)
    return [round(box[0] / W, 5), round(box[1] / H, 5), round((box[2] - box[0]) / W, 5), round((box[3] - box[1]) / H, 5)]

meta = {}

# ---------------- hero ----------------
img = Image.open(os.path.join(root, "img", "hero-v2.jpg")).convert("RGB")
W, H = img.size
rgb = np.asarray(img).astype(np.float32)
r, g, b = [rgb[..., i] / 255 for i in range(3)]
lum = .299 * r + .587 * g + .114 * b

# right: woman + arm + coin (rembg), parasol shaft (rembg on the top crop), parasol canopy (polygon x warm colour)
woman = np.maximum(isnet(img, (int(W * .70), 0, W, H)), isnet(img, (int(W * .80), 0, W, int(H * .36))))
can_poly = poly((W, H), [(2520, 0), (2885, 0), (2940, 120), (2945, 315), (2895, 318), (2840, 245), (2760, 220), (2700, 145), (2655, 60)])
warm = soften(r - b, 3)
canopy = can_poly * np.clip((warm - 0.02) / 0.05, 0, 1)
canopy = close_holes(canopy, 25) * can_poly
right = np.clip(np.maximum(woman, canopy), 0, 1)
right = np.where(right > 0.5, 1.0, right * 0.9)
right = soften(right, 2)

# left: seated man (rembg) + trunk polygon + canopy (dark or green leaves inside a canopy polygon)
man = isnet(img, (0, 0, int(W * .40), H))
trunk = poly((W, H), [(100, 0), (330, 0), (318, 160), (306, 420), (316, 720), (326, 920), (338, 1090), (390, 1172), (30, 1185), (100, 1010), (116, 720), (108, 320)])
cpoly = poly((W, H), [(0, 0), (1150, 0), (1125, 80), (980, 150), (880, 230), (820, 330), (650, 345), (470, 300), (330, 250), (300, 420), (120, 420), (0, 300)])
green = soften(g - b, 3)
leaf = np.clip(np.maximum((0.66 - soften(lum, 3)) / 0.08, (green - 0.10) / 0.06), 0, 1)
# below y=240 the far bank trees are also green: only darker paint counts as canopy there
low = np.clip((np.arange(H)[:, None] - 230) / 40, 0, 1)
leaf = leaf * (1 - low) + np.clip((0.58 - soften(lum, 3)) / 0.06, 0, 1) * low
canopyL = close_holes(leaf * cpoly, 9) * cpoly
left = np.clip(np.maximum.reduce([man, trunk, canopyL]), 0, 1)
left = soften(left, 2)

back = fill_back(rgb, np.maximum(left, right), grow=7)

# water mask + shoreline: hand-traced on the painting (half-scale points x2), interpolated per column
xs = np.arange(W)
bank = [(0, 240), (300, 236), (420, 230), (520, 222), (900, 218), (1000, 222), (1300, 230), (1493, 232)]
shore = [(0, 430), (200, 432), (400, 440), (560, 462), (700, 466), (900, 478), (1100, 486), (1300, 495), (1493, 505)]
top = np.interp(xs, [p[0] * 2 for p in bank], [p[1] * 2 for p in bank])
bot = np.interp(xs, [p[0] * 2 for p in shore], [p[1] * 2 for p in shore])
yy = np.arange(H)[:, None]
water = np.clip((yy - top[None, :] - 6) / 18, 0, 1) * np.clip((bot[None, :] - yy - 4) / 22, 0, 1)
grass = np.clip((yy - bot[None, :] + 10) / 16, 0, 1).astype(np.float32)
Image.fromarray((water * 255).astype(np.uint8)).resize((1024, round(1024 * H / W)), Image.LANCZOS).save(os.path.join(OUT, "hero-water.png"), optimize=True)

meta["hero"] = {"w": W, "h": H, "layers": {}}
MWIN = (0.04, 0.44)
meta["hero"]["mobileWindow"] = MWIN
meta["hero"]["layers"]["back"] = export(back, None, "hero-back", 84, small=1600, window=MWIN)
meta["hero"]["layers"]["grass"] = export(back, grass, "hero-grass", small=1600, window=MWIN)
meta["hero"]["layers"]["left"] = export(rgb, left, "hero-left", small=1600, window=MWIN)
meta["hero"]["layers"]["right"] = export(rgb, right, "hero-right", small=1600)
for n, a in (("left", left), ("right", right), ("grass", grass), ("water", water)):
    Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).resize((W // 3, H // 3)).save(os.path.join(WORK, f"mask-{n}.png"))
Image.fromarray(back.astype(np.uint8)).resize((W // 2, H // 2)).save(os.path.join(WORK, "back-filled.jpg"), quality=88)

# ---------------- close-up ----------------
cimg = Image.open(os.path.join(root, "img", "closeup-v3.jpg")).convert("RGB")
CW, CH = cimg.size
crgb = np.asarray(cimg).astype(np.float32)
handm = isnet(cimg, (0, 0, CW, CH))
sleeve = poly((CW, CH), [(1280, 792), (1420, 776), (1440, 766), (1500, 770), (1600, 776), (1800, 771), (2000, 746), (2100, 701), (2160, 631), (2210, 531), (2304, 380), (2304, 1112), (2200, 1092), (2100, 1122), (1950, 1132), (1800, 1132), (1600, 1136), (1500, 1146), (1460, 1162), (1440, 1132), (1300, 1100), (1270, 1090)])
hand = soften(np.clip(np.maximum(np.where(handm > 0.45, 1.0, handm * 0.8), sleeve), 0, 1), 2)
cback = fill_back(crgb, hand, grow=8, vertical=True)
cyy = np.arange(CH)[:, None]
cwater = np.clip((cyy - CH * .555) / 40, 0, 1) * np.ones((1, CW))
Image.fromarray((cwater * 255).astype(np.uint8)).resize((768, 576), Image.LANCZOS).save(os.path.join(OUT, "close-water.png"), optimize=True)
meta["close"] = {"w": CW, "h": CH, "layers": {}}
meta["close"]["layers"]["back"] = export(cback, None, "close-back", 84)
meta["close"]["layers"]["hand"] = export(crgb, hand, "close-hand")
Image.fromarray((hand * 255).astype(np.uint8)).resize((CW // 3, CH // 3)).save(os.path.join(WORK, "mask-hand.png"))
Image.fromarray(cback.astype(np.uint8)).resize((CW // 2, CH // 2)).save(os.path.join(WORK, "cback-filled.jpg"), quality=88)

with open(os.path.join(OUT, "layers.json"), "w") as f: json.dump(meta, f, indent=1)
print(json.dumps(meta))
