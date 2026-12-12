# Mascote do Koiward: o mesmo koi tancho, de lado, com rosto. Cinco humores.

CORPO='#F3F1EC'; TINTA='#14181D'; PONTO='#E5484D'; NAD='#DCD8CF'
def koi(humor='calmo', corpo=CORPO, tinta=TINTA, ponto=PONTO, nad=NAD, fundo=None):
    o=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120">']
    if fundo: o.append(f'<rect width="160" height="120" rx="20" fill="{fundo}"/>')
    rot={'calmo':0,'alerta':-4,'contente':-10,'dormindo':4,'pensando':-6}[humor]
    o.append(f'<g transform="rotate({rot} 80 64)">')
    # cauda de véu
    o.append(f'<path d="M40 62 C30 50 20 40 10 40 C4 40 6 50 12 56 C8 60 8 66 12 70 C6 76 4 86 10 86 C20 86 30 76 40 66 Z" fill="{nad}"/>')
    # dorsal longa
    o.append(f'<path d="M56 44 C66 30 88 28 102 38 L98 44 C86 40 70 40 60 48 Z" fill="{nad}"/>')
    # corpo
    o.append(f'<path d="M38 64 C46 46 70 38 96 40 C120 42 136 52 138 64 C136 78 118 86 96 86 C70 88 46 80 38 64 Z" fill="{corpo}"/>')
    # nadadeira peitoral
    o.append(f'<path d="M100 74 C98 84 90 92 82 92 C84 84 90 78 100 74 Z" fill="{nad}"/>')
    # ponto tancho
    o.append(f'<circle cx="106" cy="51" r="8.5" fill="{ponto}"/>')
    # olho
    if humor=='dormindo':
        o.append(f'<path d="M118 63 Q122 66 126 63" stroke="{tinta}" stroke-width="2.2" fill="none" stroke-linecap="round"/>')
    elif humor=='contente':
        o.append(f'<path d="M118 64 Q122 59 126 64" stroke="{tinta}" stroke-width="2.4" fill="none" stroke-linecap="round"/>')
    else:
        r=4.6 if humor=='alerta' else 3.8
        dy=-1.5 if humor=='pensando' else 0
        o.append(f'<circle cx="122" cy="{63+dy}" r="{r}" fill="{tinta}"/><circle cx="{123.4}" cy="{61.6+dy}" r="1.3" fill="#fff"/>')
    # boca e barbilhões
    boca={'contente':'M131 71 Q134 74 137 71','alerta':'M132 72 a2.4 2.4 0 1 0 0.1 0','dormindo':'M132 72 L136 72','calmo':'M132 71 Q134.5 73 137 71','pensando':'M132 72 L136 71'}[humor]
    o.append(f'<path d="{boca}" stroke="{tinta}" stroke-width="2" fill="none" stroke-linecap="round"/>')
    o.append(f'<path d="M136 74 Q141 78 144 84" stroke="{nad}" stroke-width="1.8" fill="none" stroke-linecap="round"/>')
    o.append('</g>')
    # extras do humor, sem festa: bolhas calmas
    if humor=='dormindo':
        o.append(f'<g fill="none" stroke="{nad}" stroke-width="1.6"><circle cx="146" cy="40" r="3"/><circle cx="152" cy="28" r="4.5"/><circle cx="144" cy="16" r="2.2"/></g>')
    if humor=='pensando':
        o.append(f'<g fill="{nad}"><circle cx="146" cy="44" r="2.5"/><circle cx="152" cy="34" r="3.5"/><circle cx="147" cy="22" r="5"/></g>')
    if humor=='alerta':
        o.append(f'<g fill="{ponto}"><rect x="148" y="22" width="4" height="16" rx="2"/><circle cx="150" cy="44" r="2.4"/></g>')
    if humor=='contente':
        o.append(f'<g fill="{nad}"><circle cx="146" cy="38" r="2"/><circle cx="153" cy="30" r="3"/></g>')
    o.append('</svg>')
    return ''.join(o)
if __name__=="__main__":
    import cairosvg
    from PIL import Image
    hs=['calmo','alerta','contente','pensando','dormindo']
    c=Image.new('RGB',(5*330,260),'#111317')
    for i,h in enumerate(hs):
        cairosvg.svg2png(bytestring=koi(h).encode(),write_to=f'm-{h}.png',output_width=320)
        c.paste(Image.open(f'm-{h}.png').convert('RGBA'),(i*330,10),Image.open(f'm-{h}.png').convert('RGBA'))
    c.save('mascote-v1.png')
