from lib import P
p=P('completo.html')
# 1. Círculos no celular: ícone na barra de cima, ao lado da busca
p.rep('<button class="ib" data-open="cmd" aria-label="Buscar e comandos" id="srch"></button>','<button class="ib" data-open="cmd" aria-label="Buscar e comandos" id="srch"></button>    <a class="ib hide-d" href="#social" aria-label="Círculos" id="soc"></a>')
p.rep("$('#srch').innerHTML=ic('search');","$('#srch').innerHTML=ic('search');$('#soc')&&($('#soc').innerHTML=ic('people'));")
# 2. Rótulo do preço médio com contorno da cor do fundo, legível sobre a linha
p.rep('<text x="6" y="${y-6}" style="fill:var(--mute)">','<text x="6" y="${y-6}" style="fill:var(--mute);paint-order:stroke;stroke:var(--s1);stroke-width:5px;stroke-linejoin:round">')
# 3. Ficha: escada, compra em partes, máxima de 52 semanas e validade ficam salvas por ativo
p.rep("function zonaExtra(t){const a=A[t],","const zx=t=>{ST.cfg.zx=ST.cfg.zx||{};return ST.cfg.zx[t]=ST.cfg.zx[t]||{}};\nfunction zonaExtra(t){const Q=zx(t),a=A[t],")
p.rep('data-partes aria-label','data-partes="${t}" ${Q.partes?\'checked\':\'\'} aria-label')
p.rep('<div id="partes" hidden>','<div id="partes" ${Q.partes?\'\':\'hidden\'}>')
p.rep('data-relon aria-label','data-relon="${t}" ${Q.rel?\'checked\':\'\'} aria-label')
p.rep('<div id="relw" hidden>','<div id="relw" ${Q.rel?\'\':\'hidden\'}>')
p.rep('<div class="d" id="relx">${relTxt(t,20)}</div>','<div class="d" id="relx">${relTxt(t,Q.relp||20)}</div>')
p.rep("<select data-rel=\"${t}\">${[10,15,20,25,30].map(n=>`<option value=\"${n}\" ${n===20?'selected':''}>","<select data-rel=\"${t}\">${[10,15,20,25,30].map(n=>`<option value=\"${n}\" ${n===(Q.relp||20)?'selected':''}>")
p.rep("<select data-val>${['Sem validade','30 dias','90 dias','Até 31/12'].map(o=>`<option>${o}</option>`)","<select data-val=\"${t}\">${['Sem validade','30 dias','90 dias','Até 31/12'].map(o=>`<option ${o===(Q.val||'Sem validade')?'selected':''}>${o}</option>`)")
p.rep("if(t.dataset.partes!==undefined)$('#partes').hidden=!t.checked;","if(t.dataset.partes!==undefined){$('#partes').hidden=!t.checked;if(t.dataset.partes){zx(t.dataset.partes).partes=t.checked?1:0;save()}}")
p.rep("if(t.dataset.relon!==undefined)$('#relw').hidden=!t.checked;","if(t.dataset.relon!==undefined){$('#relw').hidden=!t.checked;if(t.dataset.relon){zx(t.dataset.relon).rel=t.checked?1:0;save()}}")
p.rep("if(t.dataset.rel)$('#relx').textContent=relTxt(t.dataset.rel,+t.value);","if(t.dataset.rel){$('#relx').textContent=relTxt(t.dataset.rel,+t.value);zx(t.dataset.rel).relp=+t.value;save()}")
p.rep("if(t.dataset.val!==undefined)toast('Validade do alvo: '+t.value.toLowerCase()+'.');","if(t.dataset.val!==undefined){if(t.dataset.val){zx(t.dataset.val).val=t.value;save()}toast('Validade do alvo: '+t.value.toLowerCase()+'.')}")
p.rep('data-tgl data-esc="${n}" aria-pressed="${n!==20}"','data-tgl data-esc="${n}" data-et="${t}" aria-pressed="${(zx(t).esc||[10,15]).includes(n)}"')
p.rep(" if(d.atab){ST.atab=d.atab;render()}"," if(d.atab){ST.atab=d.atab;render()}\n if(d.esc&&d.et){setTimeout(()=>{const Q=zx(d.et),s=new Set(Q.esc||[10,15]),n=+d.esc;el.getAttribute('aria-pressed')==='true'?s.add(n):s.delete(n);Q.esc=[...s].sort((a,b)=>a-b);save()},0)}")
# 4. Gurus dentro da regra da CVM: só quem tem credencial publica ideia de ativo, palpite para seguidores e custo de copiar
p.rep("Gurus ensinam. Cada palpite deles fica registrado antes e é conferido depois. Só quem tem credencial conferida pode marcar uma ideia como recomendação.",
 "Gurus ensinam. Só analistas com credencial conferida publicam ideias sobre ativos e palpites para quem os segue, registrados antes e conferidos depois. Os demais dão aulas.")
p.rep("cred:'Investidor, sem credencial'","cred:'Investidor sem credencial. Dá aulas, não fala de ativo específico.'")
p.rep('<div class="kv" style="margin-top:10px"><div><span>Palpites conferidos</span><strong>${g.np}</strong></div><div><span>Calibração</span><strong>${nf(g.br,2)}</strong></div></div>',
 '${g.sel?`<div class="kv" style="margin-top:10px"><div><span>Palpites conferidos</span><strong>${g.np}</strong></div><div><span>Calibração</span><strong>${nf(g.br,2)}</strong></div></div>`:`<div class="kv" style="margin-top:10px"><div><span>Aulas</span><strong>${g.trilha[1]}</strong></div><div><span>Ideias de ativos</span><strong>não publica</strong></div></div>`}')
p.rep("<h3 style=\"margin:14px 0 6px\">Ideia mais recente: ${g.ideia.t}</h3><p class=\"small\">${g.ideia.tese}</p><p class=\"note\" style=\"margin-top:4px\">${g.sel?'Recomendação':'Ideia para estudo, não recomendação'}, ${g.ideia.quando}.</p>",
 "${g.sel?`<h3 style=\"margin:14px 0 6px\">Ideia mais recente: ${g.ideia.t}</h3><p class=\"small\">${g.ideia.tese}</p><p class=\"note\" style=\"margin-top:4px\">Relatório de analista credenciado, ${g.ideia.quando}.</p>`:`<p class=\"note\" style=\"margin-top:12px\">Sem credencial de analista, ${g.n.split(' ')[0]} não publica ideias sobre ativos específicos no ${BRAND}. Só aulas.</p>`}")
p.rep('<h3 style="margin:14px 0 6px">Quanto custaria copiar</h3>','${g.sel?`<h3 style="margin:14px 0 6px">Quanto custaria copiar</h3>')
p.rep("no caminho.</p>`}\n if(k==='tg')","no caminho.</p>`:''}`}\n if(k==='tg')")
p.save('completo.html');print('ok p23')
