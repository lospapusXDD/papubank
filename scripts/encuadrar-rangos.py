#!/usr/bin/env python3
"""Genera las fotos de rangos ya encuadradas (720x480, 3:2) en assets/images/ranks/encuadre/.

Las fotos originales no se tocan: aquí solo se dice qué trozo de cada una se usa.
Uso: python3 scripts/encuadrar-rangos.py [nombre ...]     (necesita Pillow)

Modos (las medidas son fracciones de la foto original: x0, y0, x1, y1):
  recorte  → ese trozo llena la tarjeta (se ajusta solo a 3:2 desde su centro)
  entera   → ese trozo se ve completo, con la misma foto desenfocada a los lados
  busto    → personaje sin fondo: de la cabeza hacia abajo, hasta la fracción dada
  suelto   → logo o figura sin fondo, completo y centrado
"""
import os, sys
from PIL import Image, ImageFilter, ImageEnhance, ImageDraw

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'images')
SAL = os.path.join(RAIZ, 'ranks', 'encuadre')
W, H = 720, 480
TODO = (0, 0, 1, 1)

R = {}
def r(modo, dato, *nombres):
    for n in nombres: R[n] = (modo, dato)

r('busto', .50, 'ben10_alienx', 'ben10_ghostfreak', 'ben10_heatblast', 'ben10_waybig', 'vocaloid_teto', 'elfen_nana')
r('busto', .46, 'vocaloid_kaito', 'vocaloid_luka', 'vocaloid_meiko', 'vocaloid_miku')
r('busto', .60, 'ben10_diamondhead', 'ben10_rippjaws', 'ben10_swampfire', 'vocaloid_rin')
r('busto', .72, 'ben10_fourarms', 'ben10_greymatter', 'ben10_humungousaur')
r('suelto', .90, 'ben10_cannonbolt', 'ben10_wildmutt', 'ben10_xlr8', 'ben10_stinkfly', 'vocaloid_virtual')
r('suelto', .84, 'rimuru_rimuru_slime')
r('suelto', .72, 'bocchi_kessoku')
r('suelto', .66, 'godzilla_godzilla_hell')
r('entera', TODO, 'nanatsu_ban', 'nanatsu_escanor', 'nanatsu_gowther', 'nanatsu_merlin', 'mha_iida', 'mha_endevor',
  'chainsaw_darkness', 'godzilla_destroyah', 'godzilla_godzilla_54', 'godzilla_godzilla_blood', 'godzilla_godzilla_gvk',
  'godzilla_godzilla_minus1', 'godzilla_muto_prime', 'deathnote_kira',
  'frieren_fern_img', 'frieren_frieren_img', 'frieren_himmel_img', 'frieren_stark_img')
r('entera', (.14, .02, .86, .98), 'vocaloid_len')
r('recorte', (0, .10, 1, .57), 'godzilla_godzilla_2000', 'godzilla_godzilla_84', 'godzilla_space_godzilla')
r('recorte', (0, 0, 1, .47), 'godzilla_godzilla_shin', 'godzilla_godzilla_fw')
r('recorte', (0, .36, 1, .72), 'godzilla_kong')
r('recorte', (.25, .05, 1, .55), 'godzilla_godzilla_suit')
r('recorte', (.2, .25, .85, .85), 'mushoku_laplace')
r('recorte', (.24, .2, .74, .69), 'rezero_witch')
r('recorte', (.27, .45, .82, 1), 'elfen_bando')
r('recorte', TODO, 'godzilla_king_ghidorah')
CLARO = {'godzilla_king_ghidorah': 1.9}          # muy oscuras: casi no se veía nada
FONDO = {'ben10': (18, 74, 52), 'vocaloid': (22, 70, 92), 'elfen': (74, 40, 92), 'bocchi': (92, 40, 74),
         'godzilla': (92, 34, 22), 'rimuru': (30, 66, 120)}

# Los archivos de Stark y Himmel tienen el nombre cruzado (el de Stark trae a Himmel y al revés).
DE = {'frieren_stark_img': 'frieren_himmel_img', 'frieren_himmel_img': 'frieren_stark_img'}

def buscar(n):
    n = DE.get(n, n)
    for d in (os.path.join(RAIZ, 'ranks', 'originales'), os.path.join(RAIZ, 'ranks'), RAIZ):
        for e in ('.jpg', '.webp'):
            p = os.path.join(d, n + e)
            if os.path.exists(p): return Image.open(p).convert('RGBA')
    raise SystemExit('No encuentro la foto ' + n)

def trozo(im, c):
    w, h = im.size
    return im.crop((round(c[0] * w), round(c[1] * h), round(c[2] * w), round(c[3] * h)))

def llenar(im, w=W, h=H):
    e = max(w / im.width, h / im.height)
    im = im.resize((max(w, round(im.width * e)), max(h, round(im.height * e))), Image.LANCZOS)
    x, y = (im.width - w) // 2, (im.height - h) // 2
    return im.crop((x, y, x + w, y + h))

def degradado(color):
    f = Image.new('RGB', (W, H), (7, 11, 22))
    luz = Image.new('L', (W, H), 0)
    ImageDraw.Draw(luz).ellipse((W * .14, -H * .1, W * .86, H * 1.05), fill=255)
    f.paste(Image.new('RGB', (W, H), color), (0, 0), luz.filter(ImageFilter.GaussianBlur(95)))
    return f

def hacer(n):
    modo, d = R[n]
    im = buscar(n)
    if modo in ('busto', 'suelto'):
        im = im.crop(im.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox())
        lienzo = degradado(FONDO.get(n.split('_')[0], (30, 50, 80)))
        if modo == 'busto':
            im = im.crop((0, 0, im.width, round(im.height * d)))
            e = min((H - 26) / im.height, W * .96 / im.width)
        else:
            e = min(H * d / im.height, W * d / im.width)
        im = im.resize((round(im.width * e), round(im.height * e)), Image.LANCZOS)
        y = H - im.height if modo == 'busto' else (H - im.height) // 2
        lienzo.paste(im, ((W - im.width) // 2, y), im)
    else:
        plano = Image.new('RGB', im.size, (7, 11, 22)); plano.paste(im, (0, 0), im)
        im = trozo(plano, d)
        if modo == 'recorte':
            lienzo = llenar(im)
        else:
            lienzo = ImageEnhance.Brightness(llenar(im).filter(ImageFilter.GaussianBlur(26))).enhance(.6)
            e = min(W / im.width, H / im.height)
            im = im.resize((round(im.width * e), round(im.height * e)), Image.LANCZOS)
            lienzo.paste(im, ((W - im.width) // 2, (H - im.height) // 2))
    if n in CLARO: lienzo = ImageEnhance.Brightness(lienzo).enhance(CLARO[n])
    lienzo.save(os.path.join(SAL, n + '.webp'), 'WEBP', quality=84, method=6)

if __name__ == '__main__':
    os.makedirs(SAL, exist_ok=True)
    for n in (sys.argv[1:] or sorted(R)): hacer(n)
    print(len(sys.argv[1:] or R), 'fotos listas en assets/images/ranks/encuadre/')
