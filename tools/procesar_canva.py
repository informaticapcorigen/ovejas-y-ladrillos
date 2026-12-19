"""Procesa las ilustraciones de Canva (carpeta de originales) a los archivos del juego.

Uso:  python tools/procesar_canva.py <carpeta_originales>
  card_*.png  -> assets/card/  recortadas a 256x180, llenando toda la carta
  ladron.png  -> assets/ladron.png  sin el fondo blanco (transparente)
  portada.png -> assets/portada.jpg  (ancho 900)
  icono.png   -> assets/icono-512.png, icono-192.png, icono-180.png
"""
import os, sys
from PIL import Image, ImageOps
import numpy as np

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = os.path.join(RAIZ, 'assets')


def llenar(im, w, h):
    return ImageOps.fit(im.convert('RGB'), (w, h), Image.LANCZOS, centering=(0.5, 0.45))


def quitar_blanco(im):
    """Fondo blanco -> transparente, con borde suave, solo desde los bordes (el blanco interior se queda)."""
    rgb = np.asarray(im.convert('RGB')).astype(np.int16)
    claro = (rgb.min(axis=2) > 232)
    h, w = claro.shape
    fondo = np.zeros_like(claro)
    pila = [(y, x) for y in range(h) for x in (0, w - 1)] + [(y, x) for x in range(w) for y in (0, h - 1)]
    while pila:
        y, x = pila.pop()
        if fondo[y, x] or not claro[y, x]:
            continue
        fondo[y, x] = True
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not fondo[ny, nx] and claro[ny, nx]:
                pila.append((ny, nx))
    alfa = np.where(fondo, 0, 255).astype(np.uint8)
    # borde suave: píxeles casi blancos junto al fondo, semitransparentes
    from PIL import ImageFilter
    a = Image.fromarray(alfa).filter(ImageFilter.GaussianBlur(0.8))
    out = im.convert('RGBA')
    out.putalpha(a)
    caja = out.getbbox()
    return out.crop(caja) if caja else out


def cuadrar(im, lado):
    w, h = im.size
    s = max(w, h)
    lienzo = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    lienzo.paste(im, ((s - w) // 2, s - h))  # pegado abajo: la figura "pisa" el hexágono
    return lienzo.resize((lado, lado), Image.LANCZOS)


def main():
    src = sys.argv[1]
    for f in sorted(os.listdir(src)):
        ruta = os.path.join(src, f)
        n, _ = os.path.splitext(f)
        im = Image.open(ruta)
        if n.startswith('card_'):
            llenar(im, 256, 180).save(os.path.join(A, 'card', n + '.png'), optimize=True)
        elif n == 'ladron':
            cuadrar(quitar_blanco(im), 200).save(os.path.join(A, 'ladron.png'), optimize=True)
        elif n == 'portada':
            im = im.convert('RGB')
            if im.width > 900:
                im = im.resize((900, round(im.height * 900 / im.width)), Image.LANCZOS)
            im.save(os.path.join(A, 'portada.jpg'), quality=82, optimize=True, progressive=True)
        elif n == 'icono':
            im = im.convert('RGB')
            for lado in (512, 192, 180):
                im.resize((lado, lado), Image.LANCZOS).save(os.path.join(A, f'icono-{lado}.png'), optimize=True)
        else:
            continue
        print('ok', f)


if __name__ == '__main__':
    main()
