"""Genera 4 variantes de color (rojo, azul, naranja, blanco) de una pieza ilustrada a todo color,
recoloreando solo los tejados (tonos rojos y azules saturados). Uso: recolor_pieza.py master.png base salida [lado]"""
import sys, os, colorsys
import numpy as np
from PIL import Image, ImageFilter
from collections import deque

master, base, out = sys.argv[1], sys.argv[2], sys.argv[3]
lado = int(sys.argv[4]) if len(sys.argv) > 4 else 128
os.makedirs(out, exist_ok=True)
T = 800

im = Image.open(master).convert('RGB').resize((T, T), Image.LANCZOS)
a = np.asarray(im).astype(int)
esq = np.concatenate([a[:20, :20].reshape(-1, 3), a[:20, -20:].reshape(-1, 3), a[-20:, :20].reshape(-1, 3), a[-20:, -20:].reshape(-1, 3)])
bg = np.median(esq, axis=0)
libre = np.abs(a - bg).max(axis=2) < 26
h, w = libre.shape
vis = np.zeros_like(libre); q = deque()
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
alpha = np.where(vis, 0, 255).astype(np.uint8)
al = Image.fromarray(alpha, 'L').filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))

# máscara de tejados en HSV
hsv = np.asarray(im.convert('HSV')).astype(float) / 255.0
H, S, V = hsv[..., 0], hsv[..., 1], hsv[..., 2]
rojo = ((H < 0.045) | (H > 0.965)) & (S > 0.28) & (V > 0.22)
azul = (H > 0.55) & (H < 0.70) & (S > 0.30) & (V > 0.12)
mask = rojo | azul
mask_im = Image.fromarray((mask * 255).astype(np.uint8), 'L').filter(ImageFilter.MedianFilter(7)).filter(ImageFilter.GaussianBlur(1.0))
m = np.asarray(mask_im).astype(float)[..., None] / 255.0

# (tono destino, factor saturación, factor brillo)
DEST = {'rojo': (0.005, 1.15, 1.0), 'azul': (0.60, 1.05, 1.05), 'naranja': (0.075, 1.5, 1.2), 'blanco': (0.10, 0.10, 1.55)}
box = al.point(lambda v: 255 if v > 20 else 0).getbbox()
for nombre, (th, fs, fv) in DEST.items():
    Hn = np.full_like(H, th); Sn = np.clip(S * fs, 0, 1); Vn = np.clip(V * fv, 0, 1)
    nuevo = Image.fromarray((np.stack([Hn, Sn, Vn], -1) * 255).astype(np.uint8), 'HSV').convert('RGB')
    mezcla = (np.asarray(nuevo) * m + np.asarray(im) * (1 - m)).astype(np.uint8)
    rgba = Image.fromarray(mezcla, 'RGB'); rgba.putalpha(al)
    rgba = rgba.crop(box)
    ww, hh = rgba.size; L = max(ww, hh); mg = int(L * 0.04)
    lienzo = Image.new('RGBA', (L + 2 * mg, L + 2 * mg), (0, 0, 0, 0))
    lienzo.paste(rgba, ((L + 2 * mg - ww) // 2, (L + 2 * mg - hh) // 2), rgba)
    lienzo.resize((lado, lado), Image.LANCZOS).save(os.path.join(out, f'{base}_{nombre}.png'), optimize=True)
    print('ok', f'{base}_{nombre}.png')
