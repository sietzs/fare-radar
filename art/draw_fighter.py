"""Four orthographic views of a pixel fighter jet (TOP, SIDE, FRONT, BACK) for sprite-stacking.
Delta wing, twin canted tails, bubble canopy; gunmetal with orange accents."""
import numpy as np
from PIL import Image

L, W, H = 40, 34, 12
G1, G2, G3 = (168, 178, 192), (128, 139, 156), (88, 98, 116)     # light / mid / dark gunmetal
OR, OR2 = (240, 108, 44), (196, 70, 30)
GL, GLH = (36, 58, 98), (120, 190, 240)                            # canopy glass / highlight
NZ = (40, 42, 50)
INK = (16, 20, 32)
c = W // 2


def canvas(w, h):
    return np.zeros((h, w, 3), np.uint8), np.zeros((h, w), bool)


def put(img, m, ys, xs, col):
    m[ys, xs] = True
    img[ys, xs] = col


def top():
    img, m = canvas(W, L)
    for y in range(L):                      # fuselage, nose at the bottom
        half = 3 if y < L - 8 else max(1, 3 - (y - (L - 8)) // 3)
        put(img, m, slice(y, y + 1), slice(c - half, c + half), G2)
    img[:, c - 1:c + 1][m[:, c - 1:c + 1]] = G1
    for y in range(10, 30):                 # delta wing: widest at the trailing edge (rear = top), apex toward the nose
        half = min(W // 2, 3 + (29 - y) * 14 // 17)
        put(img, m, slice(y, y + 1), slice(c - half, c + half), G2)
        img[y, c - half:c - half + 2] = G3 if y > 11 else OR
        img[y, c + half - 2:c + half] = G3 if y > 11 else OR
    img[10:12, :][m[10:12, :]] = OR2         # orange trailing-edge stripe
    for y in range(2, 9):                   # tailplanes
        put(img, m, slice(y, y + 1), slice(c - 9, c + 9), G2)
    img[2:9, c - 9:c - 7] = OR
    img[2:9, c + 7:c + 9] = OR
    img[0:3, c - 3:c - 1] = NZ              # twin nozzles
    img[0:3, c + 1:c + 3] = NZ
    m[0:3, c - 3:c + 3] = True
    img[L - 14:L - 9, c - 1:c + 1] = GL     # canopy
    img[L - 13, c - 1] = GLH
    return img, m


def side():
    img, m = canvas(L, H)
    for x in range(L):                      # nose at the left
        top_y = 5 if x > 5 else 8 - x // 2
        put(img, m, slice(top_y, 10), slice(x, x + 1), G2)
        img[9, x] = G3
    img[7, :][m[7, :]] = G1
    put(img, m, slice(3, 6), slice(9, 15), GL)   # bubble canopy
    img[3, 10:12] = GLH
    for x in range(31, 39):                 # twin tails (overlapping in side view)
        top_y = max(0, 5 - (x - 31))
        put(img, m, slice(top_y, 5), slice(x, x + 1), G3)
    img[0:2, 36:39] = OR
    put(img, m, slice(6, 9), slice(38, 40), NZ)
    return img, m


def front(back=False):
    img, m = canvas(W, H)
    put(img, m, slice(4, 10), slice(c - 3, c + 3), G2)
    img[9, c - 3:c + 3] = G3
    put(img, m, slice(7, 9), slice(0, W), G2)    # wings, 2px thick
    img[8, 0:W] = G3
    img[7:9, 0:2] = OR
    img[7:9, W - 2:W] = OR
    put(img, m, slice(5, 7), slice(c - 9, c + 9), G2)   # tailplanes
    for i, x in enumerate((c - 6, c + 4)):              # canted twin tails
        for y in range(0, 5):
            dx = (4 - y) // 2 * (-1 if i == 0 else 1)
            put(img, m, slice(y, y + 1), slice(x + dx, x + dx + 2), G3)
    if back:
        img[6:9, c - 3:c - 1] = NZ
        img[6:9, c + 1:c + 3] = NZ
    else:
        put(img, m, slice(3, 5), slice(c - 1, c + 1), GL)
        img[8, c - 3:c - 2] = NZ
        img[8, c + 2:c + 3] = NZ
    return img, m


def outlined(img, m, s=8):
    h, w = m.shape
    out = np.full((h + 2, w + 2, 3), 255, np.uint8)
    mm = np.zeros((h + 2, w + 2), bool)
    mm[1:-1, 1:-1] = m
    ring = np.zeros_like(mm)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            ring |= np.roll(np.roll(mm, dy, 0), dx, 1)
    out[ring & ~mm] = INK
    out[1:-1, 1:-1][m] = img[m]
    return Image.fromarray(out).resize(((w + 2) * s, (h + 2) * s), Image.NEAREST)


views = [outlined(*top()), outlined(*side()), outlined(*front()), outlined(*front(True))]
gap = 48
sheet = Image.new("RGB", (sum(v.width for v in views) + gap * 5, max(v.height for v in views) + gap * 2), "white")
x = gap
for v in views:
    sheet.paste(v, (x, gap))
    x += v.width + gap
sheet.save("fighter_views.png")
print("saved", sheet.size)
