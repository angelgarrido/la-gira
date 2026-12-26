# La Gira logo: the world as a wheel, its rim a skyline of landmarks, and a microphone at the hub.
# Each landmark is drawn standing on y=0 (up is negative) and then placed around the rim.
import math
R = 40  # radius of the world
LAND = {
 # Statue of Liberty
 'liberty': '<path d="M-6 0v-9h12v9z"/><path d="M-4.200-9-3-23.500h6L4.200-9z"/><circle cy="-26" r="3"/><path d="M-3.400-28-5-31.500M0-29v-3.800M-1.700-28.700-2.500-32.200" stroke-width="1.300" fill="none"/><path d="M2.500-21 6-31" stroke-width="3" fill="none"/><path d="M4-33h4.400l-.800 3h-2.800z"/><path d="M6.200-33q-2.400-2.800 0-5.600 2.400 2.800 0 5.600z"/>',
 # A stepped skyscraper with a spire
 'tower': '<path d="M-7 0v-17h2.500v-7H-2v-6h1.200v-6h1.600v6H2v6h2.500v7H7V0z"/>',
 # Eiffel Tower
 'eiffel': '<path d="M-11 0Q-4-9-1.800-33h3.600Q4-9 11 0H6.500Q0-9-6.500 0z"/><path d="M-6-11.500h12v2.600H-6zM-3.600-21.500h7.200v2.400h-7.200z"/><path d="M0-33v-3" stroke-width="1.800" fill="none"/>',
 # Sagrada Família: four spindle towers
 'sagrada': '<path d="M-10 0v-8h20v8z"/><path d="M-9.500-6V-17Q-7.800-27-6-17V-6zM-5-6V-21Q-3-35-1-21V-6zM1-6V-21Q3-35 5-21V-6zM6-6V-17Q7.800-27 9.500-17V-6z"/>',
 # Big Ben
 'bigben': '<path d="M-4 0v-23h8V0z"/><path d="M-5-23h10v-8H-5z"/><path d="M-4-31 0-40l4 9z"/><circle cy="-27" r="2.400" fill="INK"/>',
 # Taj Mahal
 'taj': '<path d="M-9 0v-9h18v9z"/><path d="M-5.500-9a5.500 6.500 0 0 1 11 0z"/><path d="M0-15.500v-4" stroke-width="1.200" fill="none"/><path d="M-12.500 0v-14M12.500 0v-14" stroke-width="2" fill="none"/><circle cx="-12.500" cy="-15" r="1.500"/><circle cx="12.500" cy="-15" r="1.500"/>',
 # Pyramids
 'pyramids': '<path d="M-14 0-3-15 8 0z"/><path d="M3 0l6.500-9L16 0z"/>',
 # An opera house with sails
 'opera': '<path d="M-14 0h28v-2.500h-28z"/><path d="M-13-2.500Q-12-13-4-15-8-9-7-2.500zM-5-2.500Q-3-16 6-18 1-10 2-2.500zM4-2.500Q6-11 13-12 9.500-7 10-2.500z"/>',
}
# Angle on the rim (0 is the top). The famous ones crown the top half, where they stand upright;
# the low, wide ones go round the bottom, where they read as skyline even upside down.
PLACES = [('sagrada', 0), ('liberty', -42), ('eiffel', 42), ('bigben', -84), ('tower', 84), ('taj', 128), ('pyramids', 172), ('opera', -140)]

def mark(fill, ink, grad_id=None):
    paint = f'url(#{grad_id})' if grad_id else fill
    parts = []
    for name, angle in PLACES:
        # Sunk below the rim so the base hides behind the world's edge
        parts.append(f'<g transform="rotate({angle:g}) translate(0 {-(R - 4):g}) scale(1.250)">{LAND[name].replace("INK", ink)}</g>')
    skyline = f'<g fill="{paint}" stroke="{paint}" stroke-width="0" stroke-linecap="round">' + ''.join(parts) + '</g>'
    world = f'<circle r="{R}" fill="{paint}"/><circle r="{R - 5}" fill="{ink}"/>'
    # Parallels and meridians, faint, so the disc reads as a globe and a wheel at once
    globe = (f'<g fill="none" stroke="{paint}" stroke-width="1.300" opacity=".28"><ellipse rx="{R - 5}" ry="15"/><ellipse rx="15" ry="{R - 5}"/><ellipse rx="{R-5}" ry="30"/><path d="M{-(R - 5)} 0H{R - 5}"/></g>')
    mic = (f'<g fill="{paint}" stroke="{paint}"><rect x="-9" y="-27" width="18" height="31" rx="9" stroke="{ink}" stroke-width="3"/>'
           f'<path d="M-15-1a15 15 0 0 0 30 0M0 14v10M-9 25H9" fill="none" stroke-width="4" stroke-linecap="round"/>'
           f'<path d="M-8.500-17h17M-8.500-10h17" stroke="{ink}" stroke-width="1.600" fill="none"/></g>')
    return f'<g transform="translate(100 100)">{skyline}{world}{globe}{mic}</g>'

GRAD = '<defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6b93b"/><stop offset="1" stop-color="#ff7a45"/></linearGradient></defs>'
LETTERS = {'L': ('M4 0V40H22', 26), 'A': ('M2 40 13 0 24 40M6.500 27H19.500', 30), ' ': ('', 14),
 'G': ('M24 8C21 2.500 16.500 0 13 0 6 0 3 6 3 20s3 20 10 20c6.500 0 11-4 11-12V22H14', 30), 'I': ('M4 0V40', 12),
 'R': ('M4 40V0H13c6.500 0 10 3.500 10 10.500S19.500 21 13 21H4M14 21 24 40', 30)}
def word(color, x0, y0, sc):
    out, x = [], 0
    for ch in 'LA GIRA':
        d, w = LETTERS[ch]
        if d: out.append(f'<path d="{d}" transform="translate({x} 0)"/>')
        x += w
    return f'<g transform="translate({x0} {y0}) scale({sc})" fill="none" stroke="{color}" stroke-width="7" stroke-linecap="square" stroke-linejoin="miter">' + ''.join(out) + '</g>', x * sc
def save(path, body, w, h):
    open(path, 'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img" aria-label="La Gira"><title>La Gira</title>{body}</svg>\n')

B = 'assets/brand/'
save(B + 'logo-mark.svg', GRAD + mark('', '#090d17', 'lg'), 200, 200)
save(B + 'logo-mark-mono.svg', mark('#eef2f7', '#090d17'), 200, 200)
for name, color in [('logo-horizontal.svg', '#eef2f7'), ('logo-horizontal-ink.svg', '#090d17')]:
    w, ww = word(color, 222, 58, 2.100)
    save(B + name, GRAD + mark('', '#090d17', 'lg') + w, int(222 + ww + 20), 200)
# App icon: the mark on the dark tile, a little smaller so the skyline keeps clear of the corners
save('web/public/favicon.svg', GRAD + '<rect width="200" height="200" rx="44" fill="#090d17"/><g transform="translate(13 13) scale(.87)">' + mark('', '#090d17', 'lg') + '</g>', 200, 200)
