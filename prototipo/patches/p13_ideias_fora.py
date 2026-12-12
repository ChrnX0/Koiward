from lib import P
p=P('completo.html')

# dólar da compra (fictício) e há quantos dias cada posição existe
p.rep("const FX=5.42;", "const FX=5.42,FX0=5.10,HOLD={WEGE3:210,PETR4:820,NVDA:490,ITUB4:400,AAPL:150};")
# custo do exterior pelo dólar da compra: assim o resultado separa ação e câmbio
p.rep("const[q,pm]=POS[t],f=toBRL(t),v=q*A[t].p*f,c=q*pm*f;",
      "const[q,pm]=POS[t],f=toBRL(t),v=q*A[t].p*f,c=q*pm*(A[t].m==='B3'?1:FX0);")
p.rep("else if(pos){const f=toBRL(t),v=pos[0]*a.p*f,cst=pos[0]*pos[1]*f;",
      "else if(pos){const f=toBRL(t),v=pos[0]*a.p*f,cst=pos[0]*pos[1]*(a.m==='B3'?1:FX0),dh=HOLD[t]||300;")

# ignorar um ativo nos totais
p.rep("notas:JSON.parse(JSON.stringify(NOTAS0)),", "notas:JSON.parse(JSON.stringify(NOTAS0)),ign:{},")
p.rep("'nota','notas']", "'nota','notas','ign']")
p.rep("nota:ST.nota,notas:ST.notas}", "nota:ST.nota,notas:ST.notas,ign:ST.ign}")
p.rep("short:q<0,empr:!!EMPR[t]})", "short:q<0,empr:!!EMPR[t],ign:!!ST.ign[t]})")
p.rep("function totals(){const r=posVal();", "function totals(){const all=posVal(),r=all.filter(x=>!x.ign);")
p.rep("return{r,v,c,day,byc,usd}", "return{r:all,v,c,day,byc,usd}")
p.rep("${x.empr?'<span class=\"tag live\">emprestada</span>':''}</div></td>",
      "${x.empr?'<span class=\"tag live\">emprestada</span>':''}${x.ign?'<span class=\"tag delay\">fora dos totais</span>':''}</div></td>")
p.rep("${x.empr?' <span class=\"tag live\">emprestada</span>':''}</div><div class=\"nm\">",
      "${x.empr?' <span class=\"tag live\">emprestada</span>':''}${x.ign?' <span class=\"tag delay\">fora dos totais</span>':''}</div><div class=\"nm\">")
p.rep(" if(t.dataset.bias){",
      " if(t.dataset.ign){ST.ign[t.dataset.ign]=t.checked?1:0;save();render();toast(t.checked?t.dataset.ign+' saiu dos totais':t.dataset.ign+' voltou para os totais')}\n if(t.dataset.bias){")

# ficha do ativo: câmbio separado, % ao ano só depois de 1 ano, e o interruptor de ignorar
p.rep('<details style="margin-top:14px"><summary class="sub small">Se eu não tivesse, compraria hoje?</summary>',
 "${a.m!=='B3'?`<div class=\"preview\" style=\"margin-top:12px\"><b>De onde veio o resultado</b><div class=\"sub small\">Da ação: <b class=\"${a.p>=pos[1]?'up':'dn'} money\">${a.p>=pos[1]?'+':'−'}${brl(Math.abs(pos[0]*(a.p-pos[1])*FX0))}</b>. Do dólar, que foi de R$ ${nf(FX0)} na compra para R$ ${nf(FX)} hoje: <b class=\"${FX>=FX0?'up':'dn'} money\">${FX>=FX0?'+':'−'}${brl(Math.abs(pos[0]*a.p*(FX-FX0)))}</b>.</div></div>`:''}"
 "<p class=\"note\" style=\"margin-top:10px\">${dh>=365?`Você tem ${t} há ${Math.floor(dh/365)} ${dh>=730?'anos':'ano'} e ${Math.round(dh%365/30)} meses. Rendeu <b class=\"${v>=cst?'up':'dn'}\">${pct((Math.pow(v/cst,365/dh)-1)*100)} ao ano</b>.`:`Você tem ${t} há ${Math.round(dh/30)} meses. O % ao ano só aparece depois de 1 ano, porque antes disso ele exagera ganhos e perdas.`}</p>"
 "<div class=\"sw\" style=\"border:0;padding:8px 0 0\"><div><div class=\"t\">Ignorar nos totais</div><div class=\"d\">Continua aqui e nas listas, mas sai do patrimônio e dos pesos.</div></div><input type=\"checkbox\" class=\"tog\" data-ign=\"${t}\" ${ST.ign[t]?'checked':''} aria-label=\"Ignorar ${t} nos totais\"></div>"
 '<details style="margin-top:14px"><summary class="sub small">Se eu não tivesse, compraria hoje?</summary>')

# disciplina dos aportes, no cartão "Aportar sem vender"
p.rep('<p class="note" style="margin-top:8px">Só compras. Aproxima do alvo sem gerar imposto de venda.</p></div></div></div>`}',
 '<p class="note" style="margin-top:8px">Só compras. Aproxima do alvo sem gerar imposto de venda.</p>'
 '<div class="hd" style="margin:18px 0 8px"><h2>Seus aportes em 2026</h2><span class="sub small">10 de 12 meses</span></div>'
 '<div class="dbar" role="img" aria-label="Aportes por mês em 2026: 8 seguiram o alvo, 2 foram para o que estava subindo, 2 meses sem aporte">${APS.map((x,i)=>`<i class="${x}" title="${["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"][i]}: ${{ok:"seguiu o alvo",fora:"foi para o que estava subindo",sem:"sem aporte"}[x]}"></i>`).join("")}</div>'
 '<div class="row wrap note" style="gap:4px 14px;margin-top:8px"><span><i class="lgd ok"></i>Seguiu o alvo: 8</span><span><i class="lgd fora"></i>Foi para o que subia: 2</span><span><i class="lgd"></i>Sem aporte: 2</span></div>'
 '</div></div></div>`}')
p.rep("function sugAporte(T){", "const APS=['ok','ok','fora','ok','sem','ok','ok','ok','fora','ok','sem','ok'];\nfunction sugAporte(T){")
p.rep(".mk{cursor:help}", ".mk{cursor:help}\n.dbar{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:4px}.dbar i,.lgd{height:22px;border-radius:5px;background:var(--s3)}.dbar .ok,.lgd.ok{background:var(--live)}.dbar .fora,.lgd.fora{background:var(--sig)}.lgd{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}")

p.save('completo.html')
print('ok p13')
