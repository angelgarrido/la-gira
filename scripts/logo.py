# La Gira logo: the world as a wheel, its rim a skyline of landmarks, and a microphone at the hub.
# Each landmark is drawn standing on y=0 (up is negative) and then placed around the rim.
R = 42  # radius of the world
# Every landmark fills the same box (about 22 wide, 30 tall) so the skyline has an even rhythm:
# no needles next to flat shapes.
LAND = {
 # Statue of Liberty
 'liberty': '<path d="M-8 0v-8h16v8z"/><path d="M-5.500-8-4-21h8l1.500 13z"/><circle cy="-23.500" r="3.600"/><path d="M-5.500-26.500 0-31.500l5.500 5z"/><path d="M3-19 8-28.500" stroke-width="4" fill="none"/><path d="M5.500-33h5.500l-1 4h-3.500z"/>',
 # A stepped skyscraper
 'tower': '<path d="M-10 0v-14h4v-8h3.500v-8h5v8H6v8h4V0z"/>',
 # Eiffel Tower, stocky
 'eiffel': '<path d="M-11 0Q-5-10-3-30h6Q5-10 11 0H5.500Q0-10-5.500 0z"/><path d="M-7-12h14v3.200H-7zM-4.500-21h9v3h-9z"/>',
 # Sagrada Família: four rounded spires
 'sagrada': '<path d="M-11 0v-9h22v9z"/><path d="M-10.500-8v-10q2.250-9 4.500 0v10zM-5.200-8v-14q2.400-12 4.800 0v14zM.400-8v-14q2.400-12 4.800 0v14zM6-8v-10q2.250-9 4.500 0v10z"/>',
 # Big Ben
 'bigben': '<path d="M-6 0v-19h12V0z"/><path d="M-7.500-19h15v-7h-15z"/><path d="M-6-26 0-32l6 6z"/><circle cy="-22.500" r="2.300" fill="INK"/>',
 # Taj Mahal
 'taj': '<path d="M-11 0v-11h22v11z"/><path d="M-7-11a7 9 0 0 1 14 0z"/><path d="M-2-19h4l-2-4.500z"/><path d="M-11-11v-9h3.500v9zM7.500-11v-9H11v9z"/>',
 # Pyramids
 'pyramids': '<path d="M-12 0 0-24 12 0z"/><path d="M4 0l6-12 6 12z"/>',
 # An opera house with sails
 'opera': '<path d="M-12 0h24v-3h-24z"/><path d="M-12-3q0-15 8-21-2 10-1 21zM-4-3q1-18 10-25-3 12-2 25zM5-3q1-11 7-16-1.500 8-1 16z"/>',
}
# Angle on the rim (0 is the top). The skyline is a crown over the top two thirds of the world, so
# every landmark stands close to upright; the bottom stays clean.
PLACES = [('sagrada', 0), ('liberty', -36), ('eiffel', 36), ('bigben', -72), ('tower', 72), ('opera', -108), ('pyramids', 108)]
ICON_PLACES = [('sagrada', 0), ('liberty', -50), ('eiffel', 50)]

def mic(paint, ink, scale=1):
    return (f'<g transform="scale({scale})" fill="{paint}"><rect x="-9" y="-27" width="18" height="31" rx="9"/>'
            f'<path d="M-15-1a15 15 0 0 0 30 0M0 14v10M-9 25H9" fill="none" stroke="{paint}" stroke-width="4" stroke-linecap="round"/>'
            f'<path d="M-8.500-17h17M-8.500-10h17" stroke="{ink}" stroke-width="1.600" fill="none"/></g>')

def mark(fill, ink, grad_id=None, places=PLACES, size=1.150, ring=5, globe_lines=True, mic_scale=1):
    paint = f'url(#{grad_id})' if grad_id else fill
    parts = []
    for name, angle in places:
        # Sunk below the rim so the base hides behind the world's edge
        parts.append(f'<g transform="rotate({angle:g}) translate(0 {-(R - 3):g}) scale({size})">{LAND[name].replace("INK", ink)}</g>')
    skyline = f'<g fill="{paint}" stroke="{paint}" stroke-width="0" stroke-linecap="round">' + ''.join(parts) + '</g>'
    world = f'<circle r="{R}" fill="{paint}"/><circle r="{R - ring}" fill="{ink}"/>'
    # Parallels and meridians, faint, so the disc reads as a globe and a wheel at once
    inner = R - ring
    globe = (f'<g fill="none" stroke="{paint}" stroke-width="1.300" opacity=".28"><ellipse rx="{inner}" ry="14"/><ellipse rx="14" ry="{inner}"/><ellipse rx="{inner}" ry="28"/><path d="M{-inner} 0H{inner}"/></g>') if globe_lines else ''
    # The whole mark sits a little low: the crown adds height on top only
    return f'<g transform="translate(100 112)">{skyline}{world}{globe}{mic(paint, ink, mic_scale)}</g>'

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
# App icon: at small sizes a full skyline turns to noise, so it keeps three landmarks, drawn bigger,
# a thicker rim and no globe lines.
icon = mark('', '#090d17', 'lg', places=ICON_PLACES, size=1.450, ring=8, globe_lines=False, mic_scale=1.100)
save('web/public/favicon.svg', GRAD + '<rect width="200" height="200" rx="44" fill="#090d17"/><g transform="translate(18 14) scale(.82)">' + icon + '</g>', 200, 200)
save(B + 'logo-icon.svg', GRAD + icon, 200, 200)
