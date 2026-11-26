# Builds the Gallery Zaatar logo as a self-contained SVG (text converted to outlines).
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import sys
G = '/usr/share/texmf/fonts/opentype/public/tex-gyre/'
REG = TTFont(G + 'texgyreadventor-regular.otf'); BOLD = TTFont(G + 'texgyreadventor-bold.otf'); ITAL = TTFont(G + 'texgyreadventor-italic.otf')

def text_path(font, text, size, x, y, tracking=0.0):
    gs = font.getGlyphSet(); cmap = font.getBestCmap(); upm = font['head'].unitsPerEm
    s = size / upm; pen = SVGPathPen(gs); cx = x
    for ch in text:
        g = cmap[ord(ch)]
        tp = TransformPen(pen, (s, 0, 0, -s, cx, y))
        gs[g].draw(tp)
        cx += gs[g].width * s + tracking * size
    return pen.getCommands(), cx

RED, GREY, SHADOW = '#C1272D', '#4D4D4D', '#2B2B2B'
gal, gal_end = text_path(REG, 'Gallery', 92, 8, 96)
z_sh, _ = text_path(REG, 'ZAATAR', 128, 5.5, 220.5, 0.02)
z, z_end = text_path(REG, 'ZAATAR', 128, 8, 218, 0.02)
tag, tag_end = text_path(ITAL, 'Furniture Solutions, Affordable Prices', 19.5, 10, 258, 0.06)
W = max(z_end, tag_end) + 22
peak_x = gal_end + 48
house = (f'M{gal_end + 6:.1f} 120 L{peak_x:.1f} 30 L{W - 8:.1f} 122 L{W - 8:.1f} 232 '
         f'M2 232 L{W - 8:.1f} 232')
steps = ''.join(f'<rect x="{peak_x - 18 + i * 0:.1f}" y="{62 + i * 17}" width="{26 + i * 8}" height="3.2" fill="{GREY}"/>' for i in range(3))
svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.0f} 268">'
       f'<path d="{house}" fill="none" stroke="{GREY}" stroke-width="3"/>{steps}'
       f'<path d="{gal}" fill="{GREY}"/>'
       f'<path d="{z_sh}" fill="{SHADOW}"/><path d="{z}" fill="{RED}"/>'
       f'<path d="{tag}" fill="{SHADOW}"/></svg>')
open(sys.argv[1], 'w').write(svg)
print(len(svg), 'bytes, width', round(W))
