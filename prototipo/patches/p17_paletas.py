from lib import P
# ?paleta=<id> troca as cores do tema escuro por uma das 10 paletas da theme-factory, só para comparar com o grafite.
def h2(c):return tuple(int(c[i:i+2],16) for i in (1,3,5))
def mix(a,b,t):a,b=h2(a),h2(b);return '#'+''.join(f'{round(x+(y-x)*t):02x}' for x,y in zip(a,b))
PAL={ # id: (nome, fundo escuro, tinta, acento legível no escuro)
'oceano':('Ocean Depths','#1a2332','#f1faee','#5fbcbc'),
'por-do-sol':('Sunset Boulevard','#1b2f37','#f7efe6','#f4a261'),
'floresta':('Forest Canopy','#1a2619','#faf9f6','#b9c094'),
'minimalista':('Modern Minimalist','#22292f','#ffffff','#b8c4cf'),
'hora-dourada':('Golden Hour','#2a2522','#f6eee4','#f4a900'),
'artico':('Arctic Frost','#141b26','#fafafa','#8fb0dc'),
'rosa-deserto':('Desert Rose','#2a1622','#f5ece6','#d4a5a5'),
'tecnologia':('Tech Innovation','#141414','#ffffff','#4d94ff'),
'botanico':('Botanical Garden','#17231c','#f5f3ed','#f9a620'),
'galaxia':('Midnight Galaxy','#1d1429','#e6e6fa','#b4a2d6'),
}
css=[]
for k,(n,bg,ink,ac) in PAL.items():
    css.append(f"[data-paleta={k}]{{--bg:{bg};--s1:{mix(bg,ink,.04)};--s2:{mix(bg,ink,.08)};--s3:{mix(bg,ink,.14)};--line:{mix(bg,ink,.09)};--ink:{ink};--mute:{mix(ink,bg,.32)};--faint:{mix(ink,bg,.45)};--sig:{ac};--sigbg:{mix(bg,ac,.16)};--calm:{mix(ink,bg,.32)};--calmbg:{mix(bg,ink,.08)};--c2:{ac}}}")
p=P('completo.html')
p.rep("[data-theme=dark]{color-scheme:dark}","[data-theme=dark]{color-scheme:dark}\n"+"\n".join(css))
p.rep("if(qs.get('tema'))ST.tema=qs.get('tema');","if(qs.get('tema'))ST.tema=qs.get('tema');if(qs.get('paleta')){ST.tema='dark';document.documentElement.setAttribute('data-paleta',qs.get('paleta'))}")
p.save('completo.html')
import json;json.dump({k:v[0] for k,v in PAL.items()},open('paletas.json','w'),ensure_ascii=False)
print('ok p17')
