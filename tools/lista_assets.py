"""Rehace assets/lista.json: los archivos que el modo sin conexión guarda en el móvil.

Uso:  python tools/lista_assets.py
Ejecútalo al añadir o cambiar imágenes, voces o música (y sube el número de CACHE en sw.js).
"""
import json, os

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(RAIZ, 'assets')
lista = []
for carpeta, _, archivos in os.walk(ASSETS):
    for a in archivos:
        if a.lower().endswith(('.png', '.mp3', '.jpg', '.webp')):
            lista.append(os.path.relpath(os.path.join(carpeta, a), ASSETS).replace(os.sep, '/'))
lista.sort()
with open(os.path.join(ASSETS, 'lista.json'), 'w', encoding='utf-8', newline='\n') as f:
    json.dump(lista, f, indent=0)
    f.write('\n')
print(len(lista), 'archivos en assets/lista.json')
