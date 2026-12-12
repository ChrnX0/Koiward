from lib import P
import json
p=P('completo.html')
# Guru certo na folha (o botão passa o id em data-x)
p.rep("const g=GURUS.find(x=>x.id===t0)||GURUS[0];","const g=GURUS.find(x=>x.id===(t0||ST.sx))||GURUS[0];")
# Paletas só valem no escuro
p.rep("[data-paleta=","[data-theme=dark][data-paleta=",10)
# Estado: paleta, densidade e colunas, salvos
p.rep("aovivo:'pc',diario:0,","aovivo:'pc',diario:0,paleta:'',dens:'conf',colunas:2,")
p.rep("for(const k of ['tema','lang','cols','freq','nota','notas','ign'])","for(const k of ['tema','lang','cols','freq','nota','notas','ign','paleta','dens','colunas'])")
p.rep("ign:ST.ign,so:ST.so}))","ign:ST.ign,so:ST.so,paleta:window.PALURL?undefined:ST.paleta,dens:ST.dens,colunas:ST.colunas}))")
p.rep("function applyTheme(){const r=document.documentElement;if(ST.tema==='auto')r.removeAttribute('data-theme');else r.setAttribute('data-theme',ST.tema)}",
 "function applyTheme(){const r=document.documentElement;if(ST.tema==='auto')r.removeAttribute('data-theme');else r.setAttribute('data-theme',ST.tema);if(ST.paleta)r.setAttribute('data-paleta',ST.paleta);else r.removeAttribute('data-paleta');document.body.classList.toggle('compact',ST.dens==='comp');document.body.classList.toggle('onecol',+ST.colunas===1)}")
PALS=[['','Grafite','#111317','#f5c542']]+[[k,n,bg,ac] for k,(n,bg,ac) in {
'oceano':('Ocean Depths','#1a2332','#5fbcbc'),'por-do-sol':('Sunset Boulevard','#1b2f37','#f4a261'),'floresta':('Forest Canopy','#1a2619','#b9c094'),
'minimalista':('Modern Minimalist','#22292f','#b8c4cf'),'hora-dourada':('Golden Hour','#2a2522','#f4a900'),'artico':('Arctic Frost','#141b26','#8fb0dc'),
'rosa-deserto':('Desert Rose','#2a1622','#d4a5a5'),'tecnologia':('Tech Innovation','#141414','#4d94ff'),'botanico':('Botanical Garden','#17231c','#f9a620'),
'galaxia':('Midnight Galaxy','#1d1429','#b4a2d6')}.items()]
p.rep("const NAV=[","const PALS="+json.dumps(PALS,ensure_ascii=False)+";\nconst NAV=[")
ROWS=r'''<div class="sw" style="display:block"><div class="t">Cores</div><div class="d">Valem no tema escuro. O grafite é o padrão.</div><div class="chips w" style="margin-top:10px" role="group" aria-label="Cores">${PALS.map(([k,n,bg,ac])=>`<button class="chip" aria-pressed="${ST.paleta===k}" data-paleta="${k}"><span class="dot" style="background:${bg};box-shadow:inset 0 0 0 1px rgb(255 255 255/.25),4px 0 0 0 ${ac}"></span>&nbsp;${n}</button>`).join('')}</div></div><div class="sw"><div><div class="t">Espaço entre as coisas</div><div class="d">Compacto mostra mais linhas por tela.</div></div><div class="seg" role="group" aria-label="Espaço">${[['conf','Confortável'],['comp','Compacto']].map(([k,l])=>`<button aria-pressed="${ST.dens===k}" data-dens="${k}">${l}</button>`).join('')}</div></div><div class="sw hide-s"><div><div class="t">Colunas no computador</div><div class="d">Uma coluna lê como no celular, só que maior.</div></div><div class="seg" role="group" aria-label="Colunas">${[[2,'Duas'],[1,'Uma']].map(([k,l])=>`<button aria-pressed="${+ST.colunas===k}" data-colunas="${k}">${l}</button>`).join('')}</div></div>'''
p.rep('<button aria-pressed="${ST.tema===k}" data-tema="${k}">${l}</button>`).join(\'\')}</div></div><div class="sw"><div class="t">Idioma</div>',
 '<button aria-pressed="${ST.tema===k}" data-tema="${k}">${l}</button>`).join(\'\')}</div></div>'+ROWS+'<div class="sw"><div class="t">Idioma</div>')
p.rep(" if(d.tema){ST.tema=d.tema;save();render()}",""" if(d.tema){ST.tema=d.tema;save();render()}
 if(d.paleta!==undefined&&el.classList.contains('chip')){ST.paleta=d.paleta;if(ST.paleta&&ST.tema!=='dark')ST.tema='dark';save();applyTheme();render();toast(ST.paleta?'Cores: '+(PALS.find(x=>x[0]===ST.paleta)||[])[1]+'.':'Cores: grafite.')}
 if(d.dens){ST.dens=d.dens;save();applyTheme();render()}
 if(d.colunas){ST.colunas=+d.colunas;save();applyTheme();render()}""")
# Estilos do layout
p.rep(".sw:last-child{border-bottom:0}",""".sw:last-child{border-bottom:0} .compact .surf{padding:13px 14px} .compact .surf.tight{padding:3px 14px} .compact .sw{padding:8px 0} .compact .list .it{padding-top:7px;padding-bottom:7px} .compact .grid{gap:10px} .compact .verdict{margin:8px 0 14px} .compact h1{font-size:26px} @media(min-width:900px){.onecol main{max-width:760px} .onecol .homegrid,.onecol .blocks,.onecol .g2,.onecol .g3{grid-template-columns:minmax(0,1fr)!important}.onecol [style*="grid-row:span 2"]{grid-row:auto!important}}""")
p.rep("if(qs.get('paleta')){ST.tema='dark';document.documentElement.setAttribute('data-paleta',qs.get('paleta'))}","if(qs.get('paleta')){ST.tema='dark';ST.paleta=qs.get('paleta');window.PALURL=1}")
p.save('completo.html');print('ok p24')
