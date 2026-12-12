from lib import P
# Versão clara de cada paleta. Vale no tema claro e no automático com o sistema claro.
def h2(c):return tuple(int(c[i:i+2],16) for i in (1,3,5))
def mix(a,b,t):a,b=h2(a),h2(b);return '#'+''.join(f'{round(x+(y-x)*t):02x}' for x,y in zip(a,b))
def lum(c):
    def ch(v):
        v/=255;return v/12.92 if v<=.03928 else ((v+.055)/1.055)**2.4
    r,g,b=h2(c);return .2126*ch(r)+.7152*ch(g)+.0722*ch(b)
def cr(a,b):
    la,lb=sorted([lum(a),lum(b)],reverse=True);return (la+.05)/(lb+.05)
LIGHT={ # fundo claro, tinta, acento legível no claro
'oceano':('#eef6f3','#14202c','#1d6a6a'),
'por-do-sol':('#fbf4ec','#1f3a44','#a8452c'),
'floresta':('#f6f6f0','#1f331e','#4e5a2c'),
'minimalista':('#f4f5f6','#1f2a31','#3b4a55'),
'hora-dourada':('#f7f0e6','#352d28','#8a5800'),
'artico':('#eef3fa','#18222f','#3a5c8c'),
'rosa-deserto':('#f7efea','#3a1d2c','#8c4552'),
'tecnologia':('#f4f6fa','#11151c','#0050c8'),
'botanico':('#f5f3ec','#1b2a20','#93391f'),
'galaxia':('#f3f1f9','#1d1429','#5a4890'),
}
css=[];bad=[]
for k,(bg,ink,ac) in LIGHT.items():
    s1=mix(bg,'#ffffff',.65)
    def ate(t):
        # clareia até onde o contraste ainda passa 4.5:1 no fundo e na superfície
        while t>0 and min(cr(mix(ink,bg,t),bg),cr(mix(ink,bg,t),s1))<4.6:t-=.01
        return round(t,2)
    faint=mix(ink,bg,ate(.40));mute=mix(ink,bg,min(ate(.30),ate(.40)-.08))
    for nome,c in [('ink',ink),('mute',mute),('faint',faint),('ac',ac)]:
        for sup in (bg,s1):
            if cr(c,sup)<4.5:bad.append((k,nome,c,sup,round(cr(c,sup),2)))
    v=f"--bg:{bg};--s1:{s1};--s2:{mix(bg,ink,.05)};--s3:{mix(bg,ink,.11)};--line:{mix(bg,ink,.12)};--ink:{ink};--mute:{mute};--faint:{faint};--sig:{ac};--sigbg:{mix(bg,ac,.12)};--calm:{mute};--calmbg:{mix(bg,ink,.05)};--c2:{ac}"
    css.append(f"[data-theme=light][data-paleta={k}]{{{v}}}")
    css.append(f"@media (prefers-color-scheme:light){{:root:not([data-theme])[data-paleta={k}]{{{v}}}}}")
if bad:
    import sys;print('CONTRASTE',bad);sys.exit(1)
p=P('completo.html')
p.rep("[data-theme=dark]{color-scheme:dark}","[data-theme=dark]{color-scheme:dark}\n"+"\n".join(css))
# no automático com o sistema escuro, as paletas escuras também valem
import re
dark=re.findall(r"\[data-theme=dark\]\[data-paleta=([a-z-]+)\]\{([^}]*)\}",p.t)
p.rep("[data-theme=dark]{color-scheme:dark}","[data-theme=dark]{color-scheme:dark}\n"+"\n".join(f"@media (prefers-color-scheme:dark){{:root:not([data-theme])[data-paleta={k}]{{{v}}}}}" for k,v in dark))
p.rep("<div class=\"d\">Valem no tema escuro. O grafite é o padrão.</div>","<div class=\"d\">Cada uma tem versão escura e clara, e segue o tema escolhido acima. O grafite é o padrão.</div>")
p.rep("if(ST.paleta&&ST.tema!=='dark')ST.tema='dark';","")
p.save('completo.html');print('ok p25')
