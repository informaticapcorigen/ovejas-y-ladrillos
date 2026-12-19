import sys, os, glob
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops

SRC = sys.argv[1]
DST = sys.argv[2]
os.makedirs(DST, exist_ok=True)


from collections import deque
def inundar(libre):
    # píxeles 'libres' conectados con el borde de la imagen
    h, w = libre.shape
    vis = np.zeros_like(libre, dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if libre[y, x] and not vis[y, x]: vis[y, x] = True; q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if libre[y, x] and not vis[y, x]: vis[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for yy, xx in ((y+1, x), (y-1, x), (y, x+1), (y, x-1)):
            if 0 <= yy < h and 0 <= xx < w and libre[yy, xx] and not vis[yy, xx]:
                vis[yy, xx] = True; q.append((yy, xx))
    return vis


# Hexágono vertical (pointy-top) a recortar de cada ilustración: (centro_x, centro_y, alto) en píxeles originales.
# Las ilustraciones regulares usan su propio trazo; arcilla y mar (formas irregulares / apaisadas) se usan como textura.
MANUAL = {
    'hex_arcilla.png': (1406, 763, 1170),
    'hex_mar.png': (1401, 760, 1190),
}

def hexagono(nombre):
    full = Image.open(os.path.join(SRC, nombre)).convert('RGB')
    g = np.asarray(full.convert('L'))
    h, w = g.shape
    if nombre in MANUAL:
        cx, cy, H = MANUAL[nombre]
    else:
        oscuros = g < 110
        cols = oscuros[int(h * 0.30):int(h * 0.70)].sum(axis=0)
        mitad = w // 2
        izq = int(np.argmax(cols[:mitad])); der = mitad + int(np.argmax(cols[mitad:]))
        cx = (izq + der) / 2
        ys = np.where(oscuros[:, int(cx) - 40:int(cx) + 40].any(axis=1))[0]
        cy = (ys[0] + ys[-1]) / 2
        H = (ys[-1] - ys[0]) * 0.985   # ligero recorte para quitar el trazo exterior desigual
    W = H * 0.8660254
    print(f'{nombre}: centro=({cx:.0f},{cy:.0f}) H={H:.0f} W={W:.0f}')
    caja = (cx - W / 2, cy - H / 2, cx + W / 2, cy + H / 2)
    sc = 4
    rec = full.crop(tuple(int(round(v)) for v in caja)).resize((256 * sc, 296 * sc), Image.LANCZOS)
    m = Image.new('L', rec.size, 0)
    pw, ph = rec.size
    ImageDraw.Draw(m).polygon([(pw / 2, 0), (pw, ph * 0.25), (pw, ph * 0.75), (pw / 2, ph), (0, ph * 0.75), (0, ph * 0.25)], fill=255)
    rec.putalpha(m)
    rec.resize((256, 296), Image.LANCZOS).save(os.path.join(DST, nombre), optimize=True)


def sprite(nombre, lado=128, trabajo=640, ancho=None, alto=None):
    im = Image.open(os.path.join(SRC, nombre)).convert('RGB').resize((trabajo, trabajo), Image.LANCZOS)
    a = np.asarray(im).astype(int)
    # color de fondo = mediana de las esquinas
    esq = np.concatenate([a[:20, :20].reshape(-1, 3), a[:20, -20:].reshape(-1, 3), a[-20:, :20].reshape(-1, 3), a[-20:, -20:].reshape(-1, 3)])
    bg = np.median(esq, axis=0)
    dist = np.abs(a - bg).max(axis=2)
    cerca = (dist < 26).astype(np.uint8) * 255
    fondo = inundar(cerca > 0)
    alpha = np.where(fondo, 0, 255).astype(np.uint8)
    al = Image.fromarray(alpha, 'L').filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.9))
    rgba = im.copy(); rgba.putalpha(al)
    bbox = al.point(lambda v: 255 if v > 20 else 0).getbbox()
    rgba = rgba.crop(bbox)
    w, h = rgba.size
    if ancho:  # pieza apaisada (carreteras): se ajusta a ancho x alto sin deformar
        k = min(ancho * 0.96 / w, alto * 0.96 / h)
        pieza = rgba.resize((max(1, int(w * k)), max(1, int(h * k))), Image.LANCZOS)
        lienzo = Image.new('RGBA', (ancho, alto), (0, 0, 0, 0))
        lienzo.paste(pieza, ((ancho - pieza.width) // 2, (alto - pieza.height) // 2), pieza)
        lienzo.save(os.path.join(DST, nombre), optimize=True)
        print(f'{nombre}: apaisado {ancho}x{alto}')
        return
    L = max(w, h)
    m = int(L * 0.04)
    lienzo = Image.new('RGBA', (L + 2 * m, L + 2 * m), (0, 0, 0, 0))
    lienzo.paste(rgba, ((L + 2 * m - w) // 2, (L + 2 * m - h) // 2), rgba)
    lienzo.resize((lado, lado), Image.LANCZOS).save(os.path.join(DST, nombre), optimize=True)
    print(f'{nombre}: bg={bg.astype(int).tolist()} contenido={w}x{h}')


def carta(nombre):
    im = Image.open(os.path.join(SRC, nombre)).convert('RGB')
    w, h = im.size
    objetivo = 256 / 180
    if w / h > objetivo:
        nw = int(h * objetivo); x = (w - nw) // 2; im = im.crop((x, 0, x + nw, h))
    else:
        nh = int(w / objetivo); y = (h - nh) // 2; im = im.crop((0, y, w, y + nh))
    im.resize((256, 180), Image.LANCZOS).save(os.path.join(DST, nombre), optimize=True)
    print(f'{nombre}: ok')


for f in sorted(os.listdir(SRC)):
    if not f.endswith('.png'): continue
    if f.startswith('hex_'): hexagono(f)
    elif f.startswith('card_'): carta(f)
    elif f.startswith('carretera'): sprite(f, ancho=256, alto=64, trabajo=1024)
    else: sprite(f)
