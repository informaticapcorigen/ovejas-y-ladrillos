"""Variantes de color (rojo, azul, naranja, blanco) para poblado.png (tejado de paja) y carretera.png (tela central).
A diferencia de recolor_pieza.py, estas ilustraciones no traen un color de acento, así que la zona a teñir se marca
a mano (polígono del tejado / banda de la tela) y dentro de ella se cambia el tono conservando las luces y sombras.
Uso: python recolor_poblado_carretera.py <carpeta_con_poblado.png_y_carretera.png> <carpeta_salida>"""
import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from collections import deque

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

# (tono destino HSV 0-1, saturación mínima, factor brillo)
DEST = {'rojo': (0.995, 0.78, 0.95), 'azul': (0.60, 0.72, 1.0), 'naranja': (0.075, 0.95, 1.12), 'blanco': (0.10, 0.04, 1.55)}

# Tejado del poblado en coordenadas de la vista de 1932 px (imagen 2048 px / 1.06)
TEJADO = [(455, 890), (560, 780), (700, 600), (735, 590), (850, 525), (1010, 445), (1170, 370), (1260, 470), (1370, 590),
          (1470, 830), (1470, 860), (1440, 885), (1380, 895), (1300, 945), (1255, 975), (1070, 1085), (985, 1088),
          (930, 985), (840, 820), (745, 670), (700, 700), (600, 790), (520, 880), (470, 895)]
VISTA_POBLADO = 1932
# Banda de la tela en carretera.png, en la vista de 2576 px de ancho (imagen 4128 px / 1.6)
TELA_X = (1218, 1432)
VISTA_CARRETERA = 2576


def fondo(im, tol=26):
    a = np.asarray(im).astype(int)
    h, w, _ = a.shape
    esq = np.concatenate([a[:15, :15].reshape(-1, 3), a[:15, -15:].reshape(-1, 3), a[-15:, :15].reshape(-1, 3), a[-15:, -15:].reshape(-1, 3)])
    libre = np.abs(a - np.median(esq, axis=0)).max(axis=2) < tol
    vis = np.zeros_like(libre); q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if libre[y, x] and not vis[y, x]: vis[y, x] = True; q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if libre[y, x] and not vis[y, x]: vis[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= yy < h and 0 <= xx < w and libre[yy, xx] and not vis[yy, xx]:
                vis[yy, xx] = True; q.append((yy, xx))
    alpha = np.where(vis, 0, 255).astype(np.uint8)
    return Image.fromarray(alpha, 'L').filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))


def teñir(im, mascara, th, smin, fv):
    hsv = np.asarray(im.convert('HSV')).astype(float) / 255.0
    H, S, V = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    Hn = np.full_like(H, th); Sn = np.clip(np.maximum(S * 1.15, smin), 0, 1) if smin > 0.2 else np.full_like(S, smin)
    Vn = np.clip(V * fv, 0, 1)
    nuevo = np.asarray(Image.fromarray((np.stack([Hn, Sn, Vn], -1) * 255).astype(np.uint8), 'HSV').convert('RGB'))
    m = mascara[..., None]
    return Image.fromarray((nuevo * m + np.asarray(im) * (1 - m)).astype(np.uint8), 'RGB')


def poblado():
    T = 800
    im = Image.open(os.path.join(SRC, 'poblado.png')).convert('RGB').resize((T, T), Image.LANCZOS)
    al = fondo(im)
    k = T / VISTA_POBLADO
    poly = Image.new('L', (T, T), 0)
    ImageDraw.Draw(poly).polygon([(x * k, y * k) for x, y in TEJADO], fill=255)
    hsv = np.asarray(im.convert('HSV')).astype(float) / 255.0
    paja = (hsv[..., 1] > 0.25) & (hsv[..., 2] > 0.42)           # excluye el trazo oscuro y las vigas muy oscuras
    m = (np.asarray(poly) > 0) & paja
    m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(1.2))).astype(float) / 255.0
    box = al.point(lambda v: 255 if v > 20 else 0).getbbox()
    for nombre, (th, smin, fv) in DEST.items():
        rgba = teñir(im, m, th, smin, fv); rgba.putalpha(al); rgba = rgba.crop(box)
        w, h = rgba.size; L = max(w, h); mg = int(L * 0.04)
        lienzo = Image.new('RGBA', (L + 2 * mg, L + 2 * mg), (0, 0, 0, 0))
        lienzo.paste(rgba, ((L + 2 * mg - w) // 2, (L + 2 * mg - h) // 2), rgba)
        lienzo.resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, f'poblado_{nombre}.png'), optimize=True)
        print('ok poblado_' + nombre)


def carretera():
    img = Image.open(os.path.join(SRC, 'carretera.png')).convert('RGB')
    T = (1032, 256)
    im = img.resize(T, Image.LANCZOS)
    al = fondo(im)
    k = T[0] / VISTA_CARRETERA
    banda = Image.new('L', T, 0)
    ImageDraw.Draw(banda).rectangle((TELA_X[0] * k, 0, TELA_X[1] * k, T[1]), fill=255)
    hsv = np.asarray(im.convert('HSV')).astype(float) / 255.0
    m = (np.asarray(banda) > 0) & (hsv[..., 2] > 0.30)
    m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.0))).astype(float) / 255.0
    box = al.point(lambda v: 255 if v > 20 else 0).getbbox()
    for nombre, (th, smin, fv) in DEST.items():
        rgba = teñir(im, m, th, smin, fv); rgba.putalpha(al); rgba = rgba.crop(box)
        w, h = rgba.size; kk = min(256 * 0.97 / w, 64 * 0.97 / h)
        pieza = rgba.resize((max(1, int(w * kk)), max(1, int(h * kk))), Image.LANCZOS)
        lienzo = Image.new('RGBA', (256, 64), (0, 0, 0, 0))
        lienzo.paste(pieza, ((256 - pieza.width) // 2, (64 - pieza.height) // 2), pieza)
        lienzo.save(os.path.join(OUT, f'carretera_{nombre}.png'), optimize=True)
        print('ok carretera_' + nombre)


poblado()
carretera()
