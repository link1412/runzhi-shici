"""生 (画笔 B5): the twenty grown twigs in one grid, cut from the four 生 shots' clean stills.

    python3 -I tools/plum/sheng_grid.py out/stills/sheng_a.png … sheng_d.png out/plum/sheng_grid.png

Each still frames its sheet as qishouShot does (cells of 88 mm, three over two; view centre (132, 88), field
270 mm); a cell's square is cut out at the still's own scale.
"""

import sys

from PIL import Image

C = 88
CELLS = [(c * C + C / 2, r * C + C / 2) for c, r in [(0, 1), (1, 1), (2, 1), (0.5, 0), (1.5, 0)]]


def main():
    *ins, out = sys.argv[1:]
    tiles = []
    for f in ins:
        im = Image.open(f).convert('L')
        W, H = im.size
        q, cx, cy = W / (3 * C + 6), 1.5 * C, C
        for x, y in CELLS:
            tiles.append(im.crop((round(W / 2 + (x - C / 2 - cx) * q), round(H / 2 - (y + C / 2 - cy) * q),
                                  round(W / 2 + (x + C / 2 - cx) * q), round(H / 2 - (y - C / 2 - cy) * q))))
    tw, th = tiles[0].size
    g = Image.new('L', (5 * (tw + 2), 4 * (th + 2)), 200)
    for i, t in enumerate(tiles):
        g.paste(t, ((i % 5) * (tw + 2), (i // 5) * (th + 2)))
    g.save(out)
    print(out, g.size)


main()
