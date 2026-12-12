from lib import P
p=P('completo.html')
# 1. Risco calculado dos dados, com limite escolhido e aviso quando passa
p.rep("const DEF_CFG={resumo:'19:00',lim:5,","const DEF_CFG={resumo:'19:00',lim:5,risco:15,")
p.rep("""if(id==='risco')return `<div class="hd"><h2>Risco em uma linha</h2></div><p>A maior posição é AAPL, com 13%. <span class="money">${nf(T.usd/T.v*100,0)}%</span> está em dólar e 3% em cripto.</p><p class="note" style="margin-top:6px">Seu limite: nenhuma posição acima de 15%.</p>`;""",
"""if(id==='risco'){const lim=ST.cfg.risco||15,pv=T.r.filter(x=>!x.ign&&x.v>0).sort((a,b)=>b.v-a.v),mx=pv[0],mp=mx.v/T.v*100,cr=pv.filter(x=>A[x.t].m==='Cripto').reduce((a,b)=>a+b.v,0)/T.v*100,acima=pv.filter(x=>x.v/T.v*100>lim);return `<div class="hd"><h2>Risco em uma linha</h2></div><p>A maior posição é ${mx.t}, com ${nf(mp,0)}%. ${nf(T.usd/T.v*100,0)}% está em dólar e ${nf(cr,0)}% em cripto.</p>${acima.length?`<p class="sig small" style="margin-top:6px">${acima.map(x=>x.t+' ('+nf(x.v/T.v*100,0)+'%)').join(', ')} ${acima.length>1?'passam':'passa'} do seu limite.</p>`:''}<label class="note row" style="margin-top:8px;gap:8px">Seu limite por posição<select class="inp" data-cfg="risco" style="width:auto;min-height:34px;padding:4px 8px;font-size:16px">${[10,15,20,25,30].map(n=>`<option value="${n}" ${n===lim?'selected':''}>${n}%</option>`).join('')}</select></label>`}""")
p.rep("if(t.dataset.cfg==='resumo'){ST.cfg.resumo=t.value||'19:00';save()}","if(t.dataset.cfg==='resumo'){ST.cfg.resumo=t.value||'19:00';save()}\n if(t.dataset.cfg==='risco'){ST.cfg.risco=+t.value;save();render()}")
# 2. Rótulo da B3 conta os ativos de verdade
p.rep("<span>Carteira (4 ativos)</span>","<span>Carteira (${Object.keys(POS).filter(t=>A[t].m==='B3').length} ativos)</span>")
# 3. Campo de hora com 16 px (iPhone não dá zoom)
p.rep("style=\"width:128px;min-height:38px;padding:6px 10px;font-size:15px\" data-cfg=\"resumo\"","style=\"width:128px;min-height:38px;padding:6px 10px;font-size:16px\" data-cfg=\"resumo\"")
# 4. brapi avisa antes de acabar (80%)
p.rep("'Atualizou às 14h02, '+used+' de 47 consultas hoje',1,used>47?'warn':'ok']","'Atualizou às 14h02, '+used+' de 47 consultas hoje'+(used>=38&&used<=47?', perto do limite':''),1,used>=38?'warn':'ok']")
p.rep("${used>47?'<p class=\"dn small\" style=\"margin-bottom:10px\">Passa do limite. A brapi grátis vai recusar o excesso.</p>':''}",
 "${used>47?'<p class=\"dn small\" style=\"margin-bottom:10px\">Passa do limite. A brapi grátis vai recusar o excesso.</p>':used>=38?'<p class=\"sig small\" style=\"margin-bottom:10px\">Perto do limite de 47. Espaçar a carteira ou as listas resolve.</p>':''}")
# 5. ?ctab abre a aba da carteira
p.rep("if(qs.get('tema'))ST.tema=qs.get('tema');","if(qs.get('tema'))ST.tema=qs.get('tema');if(qs.get('ctab'))ST.ctab=qs.get('ctab');")
# 6. Selo offline diz há quanto tempo
p.rep("ST.state==='off'?'Sem contato':ST.state==='loading'","ST.state==='off'?'Sem contato há 12 min':ST.state==='loading'")
# 7. Alerta tem Lançar
p.rep("<button class=\"btn sm\" data-snz=\"${a.id}\">Adiar 1 h</button>","${a.t?`<button class=\"btn sm\" data-open=\"lanc\" data-t=\"${a.t}\">Lançar</button>`:''}<button class=\"btn sm\" data-snz=\"${a.id}\">Adiar 1 h</button>")
# 8. Modo privado não vaza quantidade
p.rep("<div class=\"nm\">${x.short?'−':''}${nf(Math.abs(x.q),Math.abs(x.q)<1?2:0)} a ${cur(x.t)}${nf(x.pm)}</div>","<div class=\"nm\"><span class=\"money\">${x.short?'−':''}${nf(Math.abs(x.q),Math.abs(x.q)<1?2:0)} a ${cur(x.t)}${nf(x.pm)}</span></div>")
p.rep("<td>${x.short?'−':''}${nf(Math.abs(x.q),Math.abs(x.q)<1?2:0)}</td>","<td class=\"money\">${x.short?'−':''}${nf(Math.abs(x.q),Math.abs(x.q)<1?2:0)}</td>")
p.rep("<span class=\"sub small\">${nf(x.q,x.q<1?2:0)} × ${px(x.t)}","<span class=\"sub small\"><span class=\"money\">${nf(x.q,x.q<1?2:0)}</span> × ${px(x.t)}")
# 9. Selo de atraso da B3 em cada linha
p.rep("<div class=\"nm\">${a.n}</div></div><div class=\"row\" style=\"gap:14px\">${x}","<div class=\"nm\">${a.n}${a.m==='B3'?' · 30 min':''}</div></div><div class=\"row\" style=\"gap:14px\">${x}")
p.save('completo.html');print('ok p18')
