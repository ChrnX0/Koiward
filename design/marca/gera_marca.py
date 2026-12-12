# Gera marca.html (prancha da marca) a partir do completo.html já com as paletas. Uso: gera_marca.py completo.html marca.html
import re,sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import koi2, mascote
s=open(sys.argv[1],encoding='utf-8').read()
dark=dict(re.findall(r"\[data-theme=dark\]\[data-paleta=([a-z-]+)\]\{([^}]*)\}",s))
light=dict(re.findall(r"\[data-theme=light\]\[data-paleta=([a-z-]+)\]\{([^}]*)\}",s))
def v(r,k): return re.search('--'+k+':([^;]+)',r).group(1)
nomes={'oceano':'Ocean Depths','por-do-sol':'Sunset Boulevard','floresta':'Forest Canopy','minimalista':'Modern Minimalist','hora-dourada':'Golden Hour','artico':'Arctic Frost','rosa-deserto':'Desert Rose','tecnologia':'Tech Innovation','botanico':'Botanical Garden','galaxia':'Midnight Galaxy'}
pal=[('Grafite','#111317','#F3F1EC','#f5c542','#F2F3F5','#14181D','#8a5a00')]
for k,n in nomes.items():
    pal.append((n,v(dark[k],'bg'),v(dark[k],'ink'),v(dark[k],'sig'),v(light[k],'bg'),v(light[k],'ink'),v(light[k],'sig')))
ic=lambda bg,ink,dot: koi2.svg(corpo_c=ink,ponto=dot,fundo=bg)
cards=''.join(f'<figure><div class="par"><div class="ic">{ic(a,b,c)}</div><div class="ic">{ic(d,e,f)}</div></div><figcaption>{n}</figcaption></figure>' for n,a,b,c,d,e,f in pal)
masc=''.join(f'<figure><div class="m">{mascote.koi(h)}</div><figcaption><b>{h.capitalize()}</b> {d}</figcaption></figure>' for h,d in [
 ('calmo','Padrão. Login, telas vazias e o dia de queda forte, ao lado da sua nota.'),
 ('pensando','Quando falta algo para começar, como a primeira lista.'),
 ('dormindo','Mercado fechado: nada mudou desde o fechamento.'),
 ('alerta','Uma fonte sem resposta ou um aviso que pede você. Nunca para empurrar compra.'),
 ('contente','Uma meta sua cumprida. Sem confete e sem número de ganho.')])
marca=koi2.svg(corpo_c='#F3F1EC',ponto='#E5484D')
tam=''.join(f'<div class="t" style="width:{w}px">{ic("#111317","#F3F1EC","#E5484D")}<span>{w} px</span></div>' for w in (120,64,40,24))
html=f'''<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Koiward: marca, ícone e mascote</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Geist:wght@400..700&display=swap" rel="stylesheet">
<style>body{{margin:0;background:#0b0c0e;color:#eceae6;font:15px/1.55 Geist,ui-sans-serif,system-ui,sans-serif}}main{{max-width:1120px;margin:0 auto;padding:40px 24px 80px}}
h1{{font-size:28px;letter-spacing:-.02em;margin:0 0 6px;font-weight:600}}h2{{font-size:18px;font-weight:550;margin:48px 0 6px}}p{{color:#a6a3a0;max-width:70ch;margin:0 0 16px}}
.hero{{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;align-items:center;margin-top:24px}}.hero .ic{{border-radius:44px;overflow:hidden;max-width:360px}}
.lock{{display:flex;align-items:center;gap:14px;font-size:56px;font-weight:650;letter-spacing:-.03em}}.lock svg{{width:1.5em;height:1.5em;margin:-.1em -.1em -.1em -.2em}}
.lock.cl{{background:#F2F3F5;color:#14181D;border-radius:20px;padding:18px 24px;font-size:40px;margin-top:16px;width:max-content}}
.g{{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:20px}}figure{{margin:0}}figcaption{{font-size:13px;color:#a6a3a0;margin-top:8px}}figcaption b{{color:#eceae6;font-weight:550}}
.par{{display:grid;grid-template-columns:1fr 1fr;gap:8px}}.ic svg{{display:block;width:100%;height:auto}}.m{{background:#15171b;border-radius:16px;padding:8px}}.m svg{{display:block;width:100%}}
.ts{{display:flex;align-items:flex-end;gap:20px}}.t span{{display:block;font-size:12px;color:#77736f;margin-top:6px}}.t svg{{display:block;width:100%}}
.ideia{{border-left:2px solid #f5c542;padding:2px 0 2px 14px;margin:12px 0;color:#cfccc7;max-width:70ch}}</style></head><body><main>
<h1>Koiward: marca, ícone e mascote</h1><p>Um koi tancho, branco com um ponto vermelho no alto da cabeça, sobe em arco como a linha de um gráfico. O ponto fica onde o gráfico do app desenha o preço de agora. Visto de cima, como se vê um koi num lago.</p>
<div class="hero"><div class="ic">{ic("#111317","#F3F1EC","#E5484D")}</div><div><div class="lock">{marca}<span>Koiward</span></div><div class="lock cl">{koi2.svg(corpo_c="#14181D",ponto="#E5484D")}<span>Koiward</span></div>
<p style="margin-top:20px">No app, o corpo do koi usa a cor do texto e o ponto usa a cor de destaque da paleta (âmbar no grafite). Assim o vermelho do ponto não se confunde com o vermelho de queda perto dos números. No ícone da loja e na tela de abertura, o ponto fica vermelho.</p></div></div>
<h2>Tamanhos</h2><p>Até 24 px o koi ainda se lê; abaixo disso, o ícone da aba do navegador usa o mesmo desenho.</p><div class="ts">{tam}</div>
<h2>Ícone em cada paleta</h2><p>À esquerda, a versão escura; à direita, a clara. O ícone da tela inicial do celular segue a paleta que a pessoa escolheu, onde o sistema permite.</p><div class="g">{cards}</div>
<h2>Mascote</h2><p>O mesmo koi, de lado e com rosto. Aparece pouco: em telas vazias, no login e nos momentos em que o app pede calma. Nunca comemora ganho nem empurra compra, para não virar um gatilho de jogo.</p><div class="g">{masc}</div>
<h2>Ideias para depois</h2><div class="ideia">A subida da cascata do Portão do Dragão como trilha de aprendizado: cada aula ou hábito cumprido sobe um degrau, e no fim o koi vira dragão. Conta hábito, nunca lucro.</div>
<div class="ideia">Cada paleta pode ganhar o nome de uma variedade de koi, como kohaku, ogon ou showa, com o koi do ícone pintado nas cores dela.</div>
</main></body></html>'''
open(sys.argv[2],'w',encoding='utf-8').write(html)
