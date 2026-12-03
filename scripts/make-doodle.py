"""Draws VOIDAJ's doodle wallpaper (Nuel, Dec 3: light mode "like WhatsApp",
but not his sample) from the app's own icons in src/components/Icons.jsx.
Writes public/patterns/doodle-light.svg and doodle-dark.svg: one square tile
that repeats. Run again after changing the icon list: python3 scripts/make-doodle.py
"""
import random, re, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
icons_src = (root / 'src/components/Icons.jsx').read_text()

def icon(name):
    m = re.search(r"^\s*'?%s'?:\s*<>(.*?)</>,\s*$" % re.escape(name), icons_src, re.M)
    if not m:
        raise SystemExit(f'no icon {name}')
    return m.group(1)

NAMES = ['chat', 'calendar', 'map-pin', 'briefcase', 'users', 'store', 'heart', 'camera', 'send',
         'compass', 'home', 'sparkle', 'megaphone', 'globe', 'zap', 'clock', 'flag', 'book']
# The V from the VOIDAJ mark, drawn as a line like the icons.
V = '<path d="M5 6l6 12 4-8m1-4h3" />'
shapes = [icon(n) for n in NAMES] + [V, V, V]

TILE, CELLS = 420, 7
step = TILE / CELLS
rnd = random.Random(3)
parts = []
for row in range(CELLS):
    for col in range(CELLS):
        # Every other row shifted half a cell, then jiggled, so it reads as scattered.
        x = col * step + (step / 2 if row % 2 else 0) + rnd.uniform(-8, 8)
        y = row * step + rnd.uniform(-8, 8)
        s = rnd.uniform(0.85, 1.25)
        a = rnd.uniform(-28, 28)
        shape = rnd.choice(shapes)
        # Draw near the edges twice, so the tile joins up when it repeats.
        for dx in (0, -TILE, TILE):
            for dy in (0, -TILE, TILE):
                px, py = x + dx, y + dy
                if -40 < px < TILE + 40 and -40 < py < TILE + 40:
                    parts.append(f'<g transform="translate({px:.1f} {py:.1f}) rotate({a:.0f} 12 12) scale({s:.2f})">{shape}</g>')

def write(name, colour, opacity):
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{TILE}" height="{TILE}" viewBox="0 0 {TILE} {TILE}">'
           f'<g fill="none" stroke="{colour}" stroke-opacity="{opacity}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">'
           + ''.join(parts) + '</g></svg>')
    (root / 'public/patterns' / name).write_text(svg)
    print(name, len(svg), 'bytes')

write('doodle-light.svg', '#1B2C5A', 0.09)
write('doodle-dark.svg', '#FFFFFF', 0.06)
