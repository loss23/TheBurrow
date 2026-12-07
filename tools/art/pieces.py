# Original hand-drawn style artwork for The Burrow, as SVG. render.py turns each into a transparent PNG.
BONE, STONE, STONE2, STONE3, RED, DARK, PAPER, INK = '#e9e1d6', '#8d8682', '#625b57', '#3b3533', '#e0242f', '#0b0707', '#d9c8ac', '#1d0f0a'
CASH, CASH2 = '#7d8a66', '#4f5a3f'

# wobble = hand-drawn line jitter; wear = photocopy specks eaten out of the fills
DEFS = '''<defs>
<filter id="wobble" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="3.5"/></filter>
<filter id="wear" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="3.5" result="w"/>
 <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed="9" result="g"/><feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 14 -9.6" result="specks"/><feComposite in="w" in2="specks" operator="out"/></filter>
<filter id="paper" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="4" seed="2"/><feDiffuseLighting lighting-color="#fff" surfaceScale="1.6"><feDistantLight azimuth="45" elevation="60"/></feDiffuseLighting><feComposite in2="SourceGraphic" operator="in"/><feBlend in2="SourceGraphic" mode="multiply"/></filter>
<radialGradient id="iris" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#1a0204"/><stop offset="0.28" stop-color="#1a0204"/><stop offset="0.32" stop-color="#ff4a52"/><stop offset="0.8" stop-color="#8a0d14"/><stop offset="1" stop-color="#2a0306"/></radialGradient>
<linearGradient id="stone" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a39c97"/><stop offset="0.55" stop-color="#6b6460"/><stop offset="1" stop-color="#3b3533"/></linearGradient>
<linearGradient id="cash" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#93a07a"/><stop offset="1" stop-color="#5d6a48"/></linearGradient>
</defs>'''

def svg(w, h, body, filt='wear'):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{DEFS}<g filter="url(#{filt})" stroke-linecap="round" stroke-linejoin="round">{body}</g></svg>'

P = {}

# ---------- eyes ----------
P['eye'] = svg(420, 220, f'''
<path d="M20 112 C 110 18, 310 18, 400 110 C 310 200, 110 204, 20 112 Z" fill="{BONE}"/>
<g stroke="{RED}" stroke-width="1.6" fill="none" opacity="0.7"><path d="M40 110 c 30 -6, 50 4, 72 -4 M44 120 c 24 8, 40 2, 62 12 M380 104 c -30 -4, -48 6, -70 -2 M376 122 c -26 8, -40 0, -60 10 M70 86 c 20 6, 30 0, 44 8"/></g>
<circle cx="210" cy="112" r="66" fill="url(#iris)"/>
<g stroke="#ff8a8f" stroke-width="1.2" opacity="0.55">{''.join(f'<path d="M{210+30*__import__("math").cos(a/10)} {112+30*__import__("math").sin(a/10)} L{210+62*__import__("math").cos(a/10)} {112+62*__import__("math").sin(a/10)}"/>' for a in range(0,63,3))}</g>
<circle cx="188" cy="88" r="13" fill="#fff" opacity="0.9"/><circle cx="234" cy="134" r="5" fill="#fff" opacity="0.6"/>
<path d="M20 112 C 110 18, 310 18, 400 110" fill="none" stroke="{DARK}" stroke-width="9"/>
<path d="M20 112 C 110 204, 310 200, 400 110" fill="none" stroke="{DARK}" stroke-width="5"/>
<g stroke="{DARK}" stroke-width="5" fill="none">{''.join(f'<path d="M{40+i*26} {96-abs(7-i)*-1 - (60 - abs(i-7)*7)/2} l {-6+i} -{26-abs(i-7)*2}"/>' for i in range(15))}</g>
<path d="M300 176 c 6 18, 2 30, 8 44" stroke="{RED}" stroke-width="7" fill="none"/>
''')

P['eye-small'] = svg(200, 110, f'''
<path d="M10 56 C 60 6, 140 6, 190 54 C 140 104, 60 106, 10 56 Z" fill="{BONE}"/>
<circle cx="100" cy="56" r="30" fill="url(#iris)"/><circle cx="90" cy="45" r="6" fill="#fff"/>
<path d="M10 56 C 60 6, 140 6, 190 54" stroke="{DARK}" stroke-width="6" fill="none"/><path d="M10 56 C 60 106, 140 104, 190 54" stroke="{DARK}" stroke-width="3.5" fill="none"/>
''')

P['all-seeing-eye'] = svg(360, 330, f'''
<g stroke="{RED}" stroke-width="3" opacity="0.75">{''.join(f'<path d="M180 190 L{180+170*__import__("math").cos(-3.14159*(i/12))} {190+170*__import__("math").sin(-3.14159*(i/12))}"/>' for i in range(1,12))}</g>
<path d="M180 30 L 330 300 L 30 300 Z" fill="{DARK}" stroke="{BONE}" stroke-width="7"/>
<path d="M180 56 L 306 286 L 54 286 Z" fill="none" stroke="{BONE}" stroke-width="2" opacity="0.6"/>
<path d="M100 214 C 140 168, 220 168, 260 214 C 220 258, 140 260, 100 214 Z" fill="{BONE}"/>
<circle cx="180" cy="214" r="30" fill="url(#iris)"/><circle cx="170" cy="203" r="6" fill="#fff"/>
<path d="M100 214 C 140 168, 220 168, 260 214" stroke="{DARK}" stroke-width="5" fill="none"/>
<text x="180" y="326" text-anchor="middle" font-family="Georgia, serif" font-size="20" letter-spacing="6" fill="{BONE}">ΝΟΒΟΔΥ ΙΣ ΣΑΦΕ</text>
''')

# ---------- angel statues ----------
P['angel-weeping'] = svg(420, 560, f'''
<path d="M150 150 C 60 120, 10 200, 20 300 C 40 250, 70 240, 90 250 C 50 290, 40 350, 60 420 C 80 360, 110 330, 140 320 Z" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<path d="M270 150 C 360 120, 410 200, 400 300 C 380 250, 350 240, 330 250 C 370 290, 380 350, 360 420 C 340 360, 310 330, 280 320 Z" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<g stroke="{STONE3}" stroke-width="2" fill="none" opacity="0.8"><path d="M40 220 c 30 -10, 60 0, 90 -6 M36 270 c 30 -6, 60 4, 90 -4 M56 330 c 26 -6, 50 4, 76 -2 M380 220 c -30 -10, -60 0, -90 -6 M384 270 c -30 -6, -60 4, -90 -4 M364 330 c -26 -6, -50 4, -76 -2"/></g>
<path d="M150 230 C 140 330, 120 430, 110 540 L 310 540 C 300 430, 280 330, 270 230 C 250 200, 170 200, 150 230 Z" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<g stroke="{STONE3}" stroke-width="2.5" fill="none" opacity="0.7"><path d="M170 260 C 165 360, 150 450, 140 540 M210 250 C 212 360, 205 450, 205 540 M250 260 C 256 360, 268 450, 278 540"/></g>
<ellipse cx="210" cy="150" rx="46" ry="56" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<path d="M166 132 C 170 90, 250 88, 256 132 C 240 112, 180 112, 166 132 Z" fill="{STONE2}"/>
<path d="M150 210 C 170 170, 196 150, 214 160 C 232 150, 256 170, 272 210 C 250 226, 172 226, 150 210 Z" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<path d="M176 168 C 186 150, 206 142, 212 162 M240 166 C 232 150, 214 144, 210 162" stroke="{STONE3}" stroke-width="2.5" fill="none"/>
<path d="M198 196 c 0 20, -4 40, 2 70 M226 196 c 2 30, -2 50, 4 84" stroke="{RED}" stroke-width="4" fill="none"/>
<path d="M236 90 l 12 40 l -10 26 l 16 30 M120 420 l 30 20 l -6 30 l 24 22" stroke="{DARK}" stroke-width="2.5" fill="none"/>
<rect x="90" y="530" width="240" height="26" fill="{STONE2}" stroke="{STONE3}" stroke-width="3"/>
''')

P['angel-bust'] = svg(320, 380, f'''
<path d="M110 120 C 40 60, 0 120, 10 200 C 30 160, 60 160, 80 170 C 50 200, 50 250, 70 290 Z" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<path d="M210 120 C 280 60, 320 120, 310 200 C 290 160, 260 160, 240 170 C 270 200, 270 250, 250 290 Z" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<path d="M90 300 C 90 240, 120 220, 160 220 C 200 220, 230 240, 230 300 L 250 360 L 70 360 Z" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<path d="M142 200 v 26 M178 200 v 26" stroke="{STONE3}" stroke-width="10"/>
<ellipse cx="160" cy="140" rx="50" ry="64" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<path d="M110 120 C 110 64, 210 64, 210 120 C 200 96, 180 90, 160 92 C 140 90, 120 96, 110 120 Z" fill="{STONE2}"/>
<path d="M128 132 c 8 -6, 18 -6, 26 0 M168 132 c 8 -6, 18 -6, 26 0" stroke="{STONE3}" stroke-width="3" fill="none"/>
<path d="M134 138 l 12 12 M146 138 l -12 12 M174 138 l 12 12 M186 138 l -12 12" stroke="{RED}" stroke-width="4"/>
<path d="M160 146 l -6 22 h 12 M148 182 c 8 6, 16 6, 24 0" stroke="{STONE3}" stroke-width="3" fill="none"/>
<path d="M140 150 c 0 16, -4 30, 0 50 M180 150 c 2 20, -2 34, 2 60" stroke="{RED}" stroke-width="3.5" fill="none" opacity="0.9"/>
<ellipse cx="160" cy="58" rx="58" ry="14" fill="none" stroke="{BONE}" stroke-width="5"/>
<path d="M196 50 l 10 -6 l 4 10" stroke="{DARK}" stroke-width="4" fill="none"/>
<path d="M200 72 l -8 24 l 10 18 l -6 20 M100 260 l 24 10 l 4 24" stroke="{DARK}" stroke-width="2.5" fill="none"/>
''')

P['cherub'] = svg(300, 260, f'''
<path d="M120 120 C 60 70, 10 100, 20 160 C 40 130, 70 130, 90 140 Z" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<path d="M180 120 C 240 70, 290 100, 280 160 C 260 130, 230 130, 210 140 Z" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<ellipse cx="150" cy="190" rx="56" ry="50" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<circle cx="150" cy="110" r="52" fill="url(#stone)" stroke="{STONE3}" stroke-width="3"/>
<path d="M104 90 c 6 -30, 20 -40, 30 -30 c 4 -14, 30 -14, 34 2 c 14 -8, 30 6, 26 26" stroke="{STONE3}" stroke-width="3" fill="{STONE2}"/>
<path d="M126 106 l 12 12 M138 106 l -12 12 M162 106 l 12 12 M174 106 l -12 12" stroke="{RED}" stroke-width="4"/>
<path d="M136 138 c 10 8, 20 8, 28 0" stroke="{STONE3}" stroke-width="3" fill="none"/>
<ellipse cx="150" cy="40" rx="44" ry="10" fill="none" stroke="{BONE}" stroke-width="4" stroke-dasharray="70 14 40 200"/>
<path d="M118 150 c 10 10, 4 30, 12 40 M180 150 c -6 14, 4 26, -2 40" stroke="{STONE3}" stroke-width="2" fill="none"/>
''')

# ---------- Greek ----------
P['column'] = svg(200, 520, f'''
<path d="M20 30 C 20 6, 60 6, 60 30 C 60 46, 40 50, 34 40 M180 30 C 180 6, 140 6, 140 30 C 140 46, 160 50, 166 40" stroke="{BONE}" stroke-width="6" fill="none"/>
<rect x="24" y="34" width="152" height="24" fill="{BONE}"/>
<path d="M40 58 h120 v 30 l -8 10 v 330 l 6 6 l -12 20 l 10 16 h -112 l 6 -18 l -10 -12 l 8 -10 v -332 l -8 -10 Z" fill="{BONE}" stroke="{DARK}" stroke-width="3"/>
<g stroke="{STONE}" stroke-width="5">{''.join(f'<path d="M{58+i*17} 104 v 322"/>' for i in range(6))}</g>
<path d="M30 480 h140 v 22 h -140 Z M20 502 h160 v 16 h -160 Z" fill="{BONE}" stroke="{DARK}" stroke-width="3"/>
<path d="M100 120 l -10 40 l 14 30 l -12 50 M70 300 l 20 20 l -6 40" stroke="{DARK}" stroke-width="3" fill="none"/>
''')

P['laurel'] = svg(360, 300, f'''
<path d="M180 280 C 70 260, 30 160, 70 60 M180 280 C 290 260, 330 160, 290 60" stroke="{BONE}" stroke-width="5" fill="none"/>
{''.join(f'<ellipse cx="0" cy="0" rx="22" ry="8" fill="{BONE}" transform="translate({180-110*__import__("math").sin(t/10*1.7)+ (-4)} {280-200*(t/10)+30*__import__("math").sin(t/10*3.14)}) rotate({-60+t*9})"/>' for t in range(1,10))}
{''.join(f'<ellipse cx="0" cy="0" rx="22" ry="8" fill="{BONE}" transform="translate({180+110*__import__("math").sin(t/10*1.7)+4} {280-200*(t/10)+30*__import__("math").sin(t/10*3.14)}) rotate({240-t*9})"/>' for t in range(1,10))}
<path d="M150 284 l -30 16 M210 284 l 30 16" stroke="{RED}" stroke-width="6"/>
''')

P['greek-letters'] = svg(520, 220, f'''
<g font-family="Georgia, 'Times New Roman', serif" fill="none" stroke="{BONE}" stroke-width="3">
<text x="10" y="150" font-size="150" transform="rotate(-8 60 100)">Ω</text>
<text x="150" y="170" font-size="120" stroke="{RED}" transform="rotate(6 200 120)">Δ</text>
<text x="270" y="140" font-size="140" transform="rotate(-4 320 90)">Ψ</text>
<text x="410" y="180" font-size="110" stroke="{RED}" transform="rotate(10 450 130)">Σ</text>
</g>''')

P['omega'] = svg(220, 220, f'''<text x="110" y="180" text-anchor="middle" font-family="Georgia, serif" font-size="200" fill="{BONE}" stroke="{DARK}" stroke-width="4">Ω</text>''')
P['psi'] = svg(220, 240, f'''<text x="110" y="200" text-anchor="middle" font-family="Georgia, serif" font-size="210" fill="none" stroke="{RED}" stroke-width="5">Ψ</text>''')

P['greek-key'] = svg(320, 48, f'''
<rect width="320" height="48" fill="{DARK}"/>
<path d="M0 6 H320 M0 42 H320" stroke="{BONE}" stroke-width="3"/>
<g fill="none" stroke="{BONE}" stroke-width="4" stroke-linejoin="miter" stroke-linecap="square">{''.join(f'<path d="M{x} 38 V 12 H {x+28} V 30 H {x+12} V 20 H {x+20}"/><path d="M{x+28} 38 H {x+40}"/>' for x in range(0,320,40))}</g>
''', filt='wobble')

# ---------- paper ----------
P['tape'] = svg(220, 70, f'''<path d="M8 10 L 30 4 L 60 9 L 110 3 L 160 8 L 212 4 L 206 22 L 214 40 L 208 64 L 160 60 L 110 66 L 60 61 L 14 66 L 6 46 L 12 28 Z" fill="#cbbf9f" opacity="0.82"/>
<path d="M14 18 H 206 M10 52 H 204" stroke="#fff" stroke-width="1.5" opacity="0.25"/>''', filt='paper')

P['paper-torn'] = svg(520, 140, f'''<path d="M4 20 L 30 8 L 52 18 L 80 4 L 120 14 L 160 6 L 200 16 L 240 2 L 280 12 L 330 4 L 370 16 L 410 6 L 450 14 L 490 4 L 516 16 L 512 60 L 518 120 L 480 132 L 440 122 L 400 136 L 360 124 L 320 134 L 280 126 L 230 136 L 190 124 L 150 134 L 110 122 L 70 134 L 30 124 L 6 132 L 10 80 Z" fill="{PAPER}"/>
<path d="M30 60 H 490 M30 86 H 470 M30 108 H 430" stroke="#b9a888" stroke-width="2"/>''', filt='paper')

P['polaroid'] = svg(260, 300, f'''<rect x="10" y="10" width="240" height="280" fill="#e6ddd0"/>
<rect x="28" y="28" width="204" height="196" fill="#160909"/>
<path d="M60 200 C 80 120, 120 90, 130 70 C 140 90, 180 120, 200 200 Z" fill="#2a0d10"/><circle cx="170" cy="70" r="20" fill="{RED}" opacity="0.6"/>
<text x="130" y="266" text-anchor="middle" font-family="'Comic Sans MS', cursive" font-size="22" fill="{INK}">dont look back</text>''', filt='paper')

def ransom(word, seed=0):
    import random; r = random.Random(seed); x = 6; out = []
    fonts = ["Georgia, serif", "Impact, sans-serif", "'Courier New', monospace", "'Arial Black', sans-serif", "'Times New Roman', serif"]
    pals = [(PAPER, INK), (DARK, BONE), ('#fff4e6', RED), (RED, '#fff'), ('#e6ddd0', INK), ('#2a2a2a', '#f2f2f2')]
    for ch in word:
        if ch == ' ': x += 22; continue
        w = r.randint(44, 58); bg, fg = r.choice(pals); rot = r.uniform(-9, 9); y = r.randint(4, 14)
        out.append(f'<g transform="rotate({rot:.1f} {x+w/2} 50)"><path d="M{x} {y} l {w} {r.randint(-3,3)} l {r.randint(-2,3)} {72} l -{w} {r.randint(-3,3)} Z" fill="{bg}"/><text x="{x+w/2}" y="{y+56}" text-anchor="middle" font-family="{r.choice(fonts)}" font-size="{r.randint(44,56)}" font-weight="bold" fill="{fg}">{ch}</text></g>')
        x += w + 4
    return x, ''.join(out)
w, body = ransom('COMING SOON', 3)
P['ransom-coming-soon'] = svg(w + 8, 100, body, filt='wobble')

# ---------- money ----------
def bill(w=360, h=160, rot=0, tx=0, ty=0):
    return f'''<g transform="translate({tx} {ty}) rotate({rot} {w/2} {h/2})">
<path d="M4 8 L {w-6} 2 L {w-2} {h/2} L {w-8} {h-4} L 8 {h-2} L 2 {h/2} Z" fill="url(#cash)" stroke="{CASH2}" stroke-width="3"/>
<rect x="18" y="16" width="{w-36}" height="{h-32}" fill="none" stroke="{CASH2}" stroke-width="2"/>
<ellipse cx="{w/2}" cy="{h/2}" rx="44" ry="52" fill="#a7b08c" stroke="{CASH2}" stroke-width="3"/>
<path d="M{w/2-16} {h/2-24} c -6 -20, 2 -26, 6 -6 M{w/2+10} {h/2-24} c 4 -20, 12 -18, 6 2 M{w/2-24} {h/2+4} c 0 -32, 48 -32, 48 0 c 0 24, -48 24, -48 0 Z" stroke="{CASH2}" stroke-width="3" fill="none"/>
<path d="M{w/2-12} {h/2-6} l 8 8 M{w/2-4} {h/2-6} l -8 8 M{w/2+4} {h/2-6} l 8 8 M{w/2+12} {h/2-6} l -8 8" stroke="{RED}" stroke-width="3"/>
<text x="34" y="50" font-family="Georgia, serif" font-size="30" font-weight="bold" fill="{CASH2}">100</text>
<text x="{w-34}" y="{h-26}" text-anchor="end" font-family="Georgia, serif" font-size="30" font-weight="bold" fill="{CASH2}">100</text>
<text x="{w/2}" y="34" text-anchor="middle" font-family="Georgia, serif" font-size="14" letter-spacing="3" fill="{CASH2}">THE BURROW RESERVE NOTE</text>
<text x="{w/2}" y="{h-20}" text-anchor="middle" font-family="Georgia, serif" font-size="12" letter-spacing="2" fill="{CASH2}">IN DIRT WE TRUST · NOT LEGAL TENDER</text>
<path d="M{w-120} 40 c 20 -10, 50 10, 70 -4" stroke="{RED}" stroke-width="3" fill="none"/></g>'''

P['bill'] = svg(380, 180, bill(tx=8, ty=8))
P['money-stack'] = svg(420, 300, bill(rot=-8, tx=20, ty=100) + bill(rot=4, tx=36, ty=70) + bill(rot=-2, tx=28, ty=40) + f'<rect x="170" y="58" width="56" height="200" fill="{RED}" transform="rotate(-2 198 158)"/><text x="198" y="170" text-anchor="middle" font-family="Impact, sans-serif" font-size="26" fill="#fff" transform="rotate(-92 198 160)">$10,000</text>')
P['coin'] = svg(160, 160, f'''<circle cx="80" cy="80" r="70" fill="#b59a52" stroke="#6b5520" stroke-width="5"/><circle cx="80" cy="80" r="56" fill="none" stroke="#6b5520" stroke-width="3" stroke-dasharray="4 6"/>
<text x="80" y="104" text-anchor="middle" font-family="Georgia, serif" font-size="66" font-weight="bold" fill="#6b5520">$</text><path d="M60 60 l 10 10 M70 60 l -10 10" stroke="{RED}" stroke-width="3"/>''')
P['dollar-tag'] = svg(220, 240, f'''<text x="110" y="200" text-anchor="middle" font-family="Impact, sans-serif" font-size="230" fill="none" stroke="{RED}" stroke-width="7">$</text>
<path d="M70 210 c 4 14, 0 22, 4 30 M140 214 c 4 10, 2 16, 4 24" stroke="{RED}" stroke-width="6" fill="none"/>''')

# ---------- other underground culture ----------
P['cassette'] = svg(340, 220, f'''<rect x="10" y="10" width="320" height="200" rx="14" fill="#1c1716" stroke="{BONE}" stroke-width="5"/>
<rect x="36" y="30" width="268" height="100" rx="6" fill="{PAPER}"/><text x="56" y="62" font-family="'Comic Sans MS', cursive" font-size="24" fill="{INK}">burrow tape vol.1</text>
<path d="M56 74 H 280 M56 96 H 250" stroke="{RED}" stroke-width="2"/>
<rect x="80" y="104" width="180" height="46" rx="22" fill="#0b0707" stroke="{BONE}" stroke-width="3"/>
<circle cx="112" cy="127" r="16" fill="{BONE}"/><circle cx="228" cy="127" r="16" fill="{BONE}"/>
<g stroke="#0b0707" stroke-width="4">{''.join(f'<path d="M{c} 115 v 24 M{c-12} 127 h 24"/>' for c in (112,228))}</g>
<path d="M60 210 L 80 168 H 260 L 280 210" fill="none" stroke="{BONE}" stroke-width="4"/>
<circle cx="110" cy="190" r="6" fill="{BONE}"/><circle cx="230" cy="190" r="6" fill="{BONE}"/>
<path d="M290 20 C 330 60, 300 120, 336 170" stroke="#5a3a28" stroke-width="3" fill="none"/>''')

P['spray-can'] = svg(200, 380, f'''<rect x="50" y="90" width="100" height="270" rx="14" fill="#1c1716" stroke="{BONE}" stroke-width="5"/>
<path d="M50 120 C 50 70, 150 70, 150 120" fill="#1c1716" stroke="{BONE}" stroke-width="5"/>
<rect x="84" y="44" width="32" height="34" rx="4" fill="{BONE}"/><rect x="94" y="30" width="12" height="16" fill="{BONE}"/>
<rect x="50" y="170" width="100" height="110" fill="{RED}"/><text x="100" y="236" text-anchor="middle" font-family="Impact, sans-serif" font-size="34" fill="#fff" transform="rotate(-8 100 230)">BURROW</text>
<g fill="{RED}" opacity="0.8"><circle cx="150" cy="30" r="4"/><circle cx="166" cy="20" r="3"/><circle cx="176" cy="38" r="5"/><circle cx="186" cy="14" r="2"/><circle cx="162" cy="46" r="2"/></g>
<path d="M60 300 c 0 30, 0 40, 6 54" stroke="{RED}" stroke-width="5" fill="none"/>''')

P['rose'] = svg(220, 420, f'''<path d="M110 150 C 100 240, 126 300, 104 410" stroke="#2f3a1e" stroke-width="7" fill="none"/>
<g fill="#2f3a1e"><path d="M106 230 l -18 -6 l 12 12 Z M112 280 l 18 -8 l -10 14 Z M104 340 l -16 -4 l 12 10 Z"/>
<path d="M108 260 C 60 240, 40 270, 30 250 C 60 220, 90 230, 108 260 Z"/><path d="M110 320 C 160 300, 176 330, 190 310 C 160 280, 130 290, 110 320 Z"/></g>
<path d="M110 160 C 40 150, 40 70, 80 50 C 90 20, 140 20, 150 50 C 190 70, 180 150, 110 160 Z" fill="#8a0d14" stroke="{DARK}" stroke-width="4"/>
<path d="M90 70 C 100 50, 130 50, 134 74 C 136 96, 104 104, 96 88 C 92 78, 108 72, 114 82 M70 100 C 80 130, 140 136, 150 100 M80 60 C 60 80, 70 120, 100 130" stroke="{DARK}" stroke-width="3.5" fill="none"/>
<path d="M140 150 c 4 16, 0 24, 4 36" stroke="{RED}" stroke-width="4" fill="none"/>''')

P['dagger-heart'] = svg(300, 320, f'''<path d="M150 290 C 40 210, 10 150, 30 100 C 50 50, 120 50, 150 110 C 180 50, 250 50, 270 100 C 290 150, 260 210, 150 290 Z" fill="{RED}" stroke="{DARK}" stroke-width="6"/>
<path d="M60 110 C 70 86, 100 80, 116 96" stroke="#ff8a8f" stroke-width="6" fill="none"/>
<path d="M40 40 L 230 250" stroke="{BONE}" stroke-width="14"/><path d="M40 40 L 230 250" stroke="#bdb5aa" stroke-width="4"/>
<path d="M24 74 L 74 24" stroke="{BONE}" stroke-width="12"/><path d="M14 14 L 40 40" stroke="#5a3a28" stroke-width="14"/><circle cx="10" cy="10" r="9" fill="{BONE}"/>
<path d="M200 240 c 2 20, -2 30, 2 44 M120 250 c 4 14, 0 20, 2 32" stroke="{RED}" stroke-width="6" fill="none"/>
<path d="M60 190 C 90 170, 70 230, 120 210" stroke="{DARK}" stroke-width="3" fill="none"/>
<text x="150" y="190" text-anchor="middle" font-family="'Comic Sans MS', cursive" font-size="26" fill="{DARK}" transform="rotate(-10 150 180)">4ever</text>''')

P['barbed-wire'] = svg(600, 70, f'''<path d="M0 30 C 60 20, 120 42, 180 32 S 300 22, 360 34 S 480 42, 600 30" stroke="#9a948e" stroke-width="4" fill="none"/>
<path d="M0 38 C 60 46, 120 24, 180 36 S 300 44, 360 32 S 480 24, 600 38" stroke="#6f6964" stroke-width="4" fill="none"/>
<g stroke="#bdb5aa" stroke-width="4">{''.join(f'<path d="M{x} 18 l 22 30 M{x+22} 18 l -22 30 M{x-4} 34 h 30"/>' for x in range(40,600,90))}</g>''')

P['chain'] = svg(520, 80, ''.join(f'<ellipse cx="{30+i*52}" cy="40" rx="34" ry="{18 if i%2==0 else 8}" fill="none" stroke="{"#bdb5aa" if i%2==0 else "#8d8682"}" stroke-width="8"/>' for i in range(10)))

P['safety-pin'] = svg(300, 110, f'''<path d="M40 60 H 250 C 290 60, 290 20, 250 20 H 60" fill="none" stroke="#c9c2b8" stroke-width="6"/>
<path d="M60 20 C 30 20, 20 40, 30 60" fill="none" stroke="#c9c2b8" stroke-width="6"/><rect x="20" y="40" width="48" height="40" rx="6" fill="#9a948e" stroke="#5a544f" stroke-width="3"/>
<circle cx="250" cy="40" r="12" fill="none" stroke="#c9c2b8" stroke-width="5"/>''')

P['explicit-sticker'] = svg(300, 140, f'''<rect x="6" y="6" width="288" height="128" fill="#fff" stroke="#111" stroke-width="5"/>
<rect x="18" y="18" width="264" height="40" fill="#111"/><text x="150" y="48" text-anchor="middle" font-family="Impact, 'Arial Black', sans-serif" font-size="30" letter-spacing="3" fill="#fff">UNDERGROUND</text>
<text x="150" y="88" text-anchor="middle" font-family="Impact, 'Arial Black', sans-serif" font-size="28" fill="#111">CONTENT</text>
<text x="150" y="118" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" letter-spacing="2" fill="#111">DIGGERS ONLY · NO FAKES</text>''', filt='wobble')

P['skull'] = svg(240, 260, f'''<path d="M120 20 C 50 20, 20 70, 24 120 C 26 150, 40 168, 56 176 L 60 214 L 180 214 L 184 176 C 200 168, 214 150, 216 120 C 220 70, 190 20, 120 20 Z" fill="{BONE}" stroke="{DARK}" stroke-width="5"/>
<path d="M60 110 C 70 90, 106 92, 106 120 C 106 144, 66 146, 60 126 Z M180 110 C 170 90, 134 92, 134 120 C 134 144, 174 146, 180 126 Z" fill="{DARK}"/>
<path d="M120 140 l -12 26 h 24 Z" fill="{DARK}"/>
<path d="M76 186 V 214 M98 188 V 216 M120 188 V 216 M142 188 V 216 M164 186 V 214" stroke="{DARK}" stroke-width="4"/>
<circle cx="84" cy="118" r="6" fill="{RED}"/><circle cx="156" cy="118" r="6" fill="{RED}"/>
<path d="M150 30 l -10 30 l 14 16" stroke="{DARK}" stroke-width="3" fill="none"/>''')

P['halo-broken'] = svg(260, 90, f'''<path d="M30 46 C 30 20, 230 20, 230 46" stroke="#ffd98a" stroke-width="9" fill="none"/>
<path d="M30 46 C 40 70, 110 76, 140 72 M168 70 C 200 66, 226 60, 230 46" stroke="#ffd98a" stroke-width="9" fill="none"/>
<path d="M146 60 l 8 -6 l 6 14" stroke="#ffd98a" stroke-width="4" fill="none"/>''', filt='wobble')

P['star'] = svg(160, 160, f'''<path d="M80 8 L 98 58 L 152 60 L 110 92 L 126 146 L 80 116 L 34 146 L 50 92 L 8 60 L 62 58 Z" fill="none" stroke="{RED}" stroke-width="6"/>''', filt='wobble')
