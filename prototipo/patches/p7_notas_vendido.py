from lib import P
p=P('completo.html')

# --- dados: posição vendida, ações emprestadas e notas ---
p.rep("let POS={PETR4:[200,33.80],ITUB4:[300,29.50],WEGE3:[120,47.90],TAEE11:[150,34.00],AAPL:[20,185],NVDA:[30,112],VOO:[12,470],BTC:[0.06,68000]};",
"let POS={PETR4:[200,33.80],ITUB4:[300,29.50],WEGE3:[120,47.90],TAEE11:[150,34.00],AAPL:[20,185],NVDA:[30,112],VOO:[12,470],BTC:[0.06,68000],BBAS3:[-100,28.40]};\n"
"// vendido: taxa de aluguel ao ano e dias desde a venda; emprestado: quantas, taxa ao ano e dias\n"
"const ALUG={BBAS3:{tx:1.2,dias:40}},EMPR={TAEE11:{q:150,tx:0.8,dias:60}};\n"
"const alugCusto=t=>{const a=ALUG[t],q=POS[t];return a&&q?Math.abs(q[0])*q[1]*toBRL(t)*(a.tx+0.25)/100*a.dias/365:0};\n"
"const emprRend=t=>{const e=EMPR[t];return e?e.q*A[t].p*toBRL(t)*e.tx/100*e.dias/365:0};\n"
"const NOTAS0={WEGE3:[{d:'2026-07-24',h:'18:40',t:'Balanço do 2º tri: margem caiu, exportação segurou.'},{d:'2026-10-22',h:'09:05',t:'Comprei mais 20, a razão continua valendo.'},{d:'2026-12-12',h:'10:20',t:'Queda forte de manhã, nada de anormal na CVM.'}],PETR4:[{d:'2026-08-07',h:'19:10',t:'Anunciou dividendo extraordinário.'}]};")

p.rep("tema:'dark',lang:'pt',",
"tema:'dark',lang:'pt',notas:JSON.parse(JSON.stringify(NOTAS0)),")
p.rep("for(const k of ['tema','lang','cols','freq','nota'])",
"for(const k of ['tema','lang','cols','freq','nota','notas'])")
p.rep("cfg:ST.cfg,nota:ST.nota}))",
"cfg:ST.cfg,nota:ST.nota,notas:ST.notas}))")

# resultado de quem está vendido: ganho com a queda, menos o aluguel; rendimento de quem empresta
p.rep("rows.push({t,q,pm,v,c,res:v-c,rp:(v/c-1)*100,dayv:v*A[t].d/100})",
"const al=alugCusto(t)-emprRend(t),res=v-c-al;rows.push({t,q,pm,v,c,res,rp:res/Math.abs(c)*100,dayv:v*A[t].d/100,short:q<0,empr:!!EMPR[t]})")
# donut e barras não aceitam fatia negativa
p.rep("const f=T.byc[k]/T.v;s+=","const f=Math.max(0,T.byc[k])/T.v;s+=")
p.rep("const w=T.byc[k]/T.v*100,al=CLS[k].alvo","const w=Math.max(0,T.byc[k])/T.v*100,al=CLS[k].alvo")

# --- tabela de posições: marca vendida e emprestada ---
p.rep("<td><div class=\"row\">${av(x.t,'s')}<b>${x.t}</b></div></td><td>${nf(x.q,x.q<1?2:0)}</td>",
"<td><div class=\"row\">${av(x.t,'s')}<b>${x.t}</b>${x.short?'<span class=\"tag off\">vendida</span>':''}${x.empr?'<span class=\"tag live\">emprestada</span>':''}</div></td><td>${x.short?'−':''}${nf(Math.abs(x.q),Math.abs(x.q)<1?2:0)}</td>")
p.rep("<div class=\"tk\">${x.t}</div><div class=\"nm\">${nf(x.q,x.q<1?2:0)} a ${cur(x.t)}${nf(x.pm)}</div>",
"<div class=\"tk\">${x.t}${x.short?' <span class=\"tag off\">vendida</span>':''}${x.empr?' <span class=\"tag live\">emprestada</span>':''}</div><div class=\"nm\">${x.short?'−':''}${nf(Math.abs(x.q),Math.abs(x.q)<1?2:0)} a ${cur(x.t)}${nf(x.pm)}</div>")

# --- ficha do ativo: cartão de posição para vendido e para emprestado ---
p.rep(" if(pos){const f=toBRL(t),v=pos[0]*a.p*f,cst=pos[0]*pos[1]*f;h+=",
" if(pos&&pos[0]<0){const f=toBRL(t),q=-pos[0],g=(pos[1]-a.p)*q*f,al=alugCusto(t),r=g-al;h+=`<div class=\"surf\"><div class=\"hd\"><h2>Você está vendido</h2><span class=\"tag off\">a descoberto</span></div><div class=\"kv\"><div><span>Vendeu</span><strong>${nf(q,0)} a ${cur(t)}${nf(pos[1])}</strong></div><div><span>Para recomprar hoje</span><strong class=\"money\">${brl(q*a.p*f)}</strong></div><div><span>Aluguel até hoje</span><strong class=\"dn money\">−${brl(al)}</strong></div><div><span>Resultado</span><strong class=\"${r>=0?'up':'dn'} money\">${r>=0?'+':'−'}${brl(Math.abs(r))}</strong></div></div><p class=\"note\" style=\"margin-top:10px\">Você ganha quando ${t} cai. Aluguel de ${nf(ALUG[t].tx,1)}% ao ano mais 0,25% de registro da B3, contado por dia. Os proventos de ${t} nesse período saem do seu bolso para quem emprestou.</p><div class=\"banner\" style=\"margin:10px 0 0;display:block\"><b>Se ${t} subir, a perda não tem limite.</b><div class=\"note\" style=\"margin-top:4px\">Para recomprar no seu preço de venda, ela precisa subir ${pct((pos[1]/a.p-1)*100)}. Um alerta em ${cur(t)}${nf(pos[1])} avisa antes.</div></div><button class=\"btn sm\" data-open=\"newalert\" data-t=\"${t}\" style=\"margin-top:12px\">${ic('bell')}Alerta no preço de venda</button></div>`}\n"
" else if(pos){const f=toBRL(t),v=pos[0]*a.p*f,cst=pos[0]*pos[1]*f;h+=")
# rendimento do aluguel no cartão de quem empresta
p.rep(" <details style=\"margin-top:14px\"><summary class=\"sub small\">Se eu não tivesse, compraria hoje?</summary>",
" ${EMPR[t]?`<div class=\"preview\" style=\"margin-top:12px\"><b>${nf(EMPR[t].q,0)} emprestadas a ${nf(EMPR[t].tx,1)}% ao ano</b><div class=\"sub small\">Rendeu <b class=\"up money\">+${brl(emprRend(t))}</b> em ${EMPR[t].dias} dias. Os proventos continuam vindo para você.</div></div>`:''}\n"
" <details style=\"margin-top:14px\"><summary class=\"sub small\">Se eu não tivesse, compraria hoje?</summary>")

# --- linha do tempo de notas na ficha do ativo ---
p.rep(" <div class=\"surf\"><h2>De onde vem o preço</h2>",
" ${notasCard(t)}<div class=\"surf\"><h2>De onde vem o preço</h2>")
p.rep(" chart('chA',[{d,c:'var(--ink)',w:2.2,l:t}],{ref:pos?pos[1]:null,",
" chart('chA',[{d,c:'var(--ink)',w:2.2,l:t}],{marks:notaMarks(t,d.length),ref:pos?pos[1]:null,")
p.rep("function vCarteira(){",
"// notas: cada uma vira um marcador numerado no gráfico de 6 meses\n"
"const diasAtras=s=>Math.round((Date.now()-new Date(s+'T12:00:00'))/864e5);\n"
"function notasOrd(t){return (ST.notas[t]||[]).map((x,i)=>({...x,i})).sort((a,b)=>(a.d+a.h).localeCompare(b.d+b.h))}\n"
"function notaMarks(t,n){return notasOrd(t).map((x,k)=>({k:k+1,i:n-1-Math.round(Math.max(0,diasAtras(x.d))*(n-1)/182),t:x.t})).filter(m=>m.i>=0)}\n"
"function notasCard(t){const L=notasOrd(t);return `<div class=\"surf\" style=\"grid-column:1/-1\"><div class=\"hd\"><h2>Linha do tempo de ${t}</h2><span class=\"sub small\">${L.length?L.length+(L.length>1?' notas':' nota'):'nenhuma nota'}</span></div>\n"
" ${L.length?`<ol class=\"tl\">${L.slice().reverse().map((x,j)=>`<li><span class=\"tn\">${L.length-j}</span><div><div class=\"sub small\">${x.d.split('-').reverse().join('/')} às ${x.h}${diasAtras(x.d)>182?', fora do gráfico':''}</div><p>${x.t.replace(/</g,'&lt;')}</p></div><button class=\"ib\" data-ndel=\"${t}:${x.i}\" aria-label=\"Apagar a nota de ${x.d.split('-').reverse().join('/')}\">${ic('x')}</button></li>`).join('')}</ol>`:'<p class=\"sub small\" style=\"margin:4px 0 10px\">Anote o que aconteceu num dia, como um balanço ou o motivo de uma compra. A nota aparece no gráfico, no ponto daquele dia.</p>'}\n"
" <div class=\"nadd\"><input id=\"nd\" type=\"date\" value=\"${today()}\" aria-label=\"Data da nota\"><input id=\"nh\" type=\"time\" value=\"${new Date().toTimeString().slice(0,5)}\" aria-label=\"Hora da nota\"><input id=\"nt\" placeholder=\"O que aconteceu?\" autocomplete=\"off\" aria-label=\"Texto da nota\"><button class=\"btn sm pri\" data-nadd=\"${t}\">Anotar</button></div></div>`}\n"
"function vCarteira(){")

# marcadores desenhados no gráfico
p.rep(" if(o.x)o.x.forEach((l,i)=>{",
" if(o.marks)o.marks.forEach(m=>{const x=X(m.i),y=Y(S[0].d[m.i]);g+=`<g class=\"mk\"><title>Nota ${m.k}: ${m.t.replace(/</g,'&lt;')}</title><line x1=\"${x}\" x2=\"${x}\" y1=\"${T+2}\" y2=\"${y}\" stroke=\"var(--sig)\" stroke-dasharray=\"2 3\" opacity=\".7\"/><circle cx=\"${x}\" cy=\"${T+9}\" r=\"8\" fill=\"var(--sigbg)\" stroke=\"var(--sig)\"/><text x=\"${x}\" y=\"${T+13}\" text-anchor=\"middle\" style=\"fill:var(--sig);font-weight:650;font-size:11px\">${m.k}</text><circle cx=\"${x}\" cy=\"${y}\" r=\"3\" fill=\"var(--sig)\"/></g>`});\n"
" if(o.x)o.x.forEach((l,i)=>{")

# estilos
p.rep(".hl{display:inline-block;",
".tl{list-style:none;margin:6px 0 12px;padding:0;display:grid;gap:2px}.tl li{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:12px;align-items:start;padding:10px 0;border-bottom:1px solid var(--line)}.tl p{margin:2px 0 0}\n"
".tn{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--sigbg);color:var(--sig);font-size:11px;font-weight:650;font-variant-numeric:tabular-nums;flex-shrink:0;margin-top:2px}\n"
".nadd{display:grid;grid-template-columns:auto auto minmax(0,1fr) auto;gap:8px}.nadd input{min-width:0;height:40px;padding:0 10px;border-radius:10px;border:1px solid var(--line);background:var(--s2);color:var(--ink);font:inherit;font-size:16px}\n"
"@media (max-width:560px){.nadd{grid-template-columns:1fr 1fr}.nadd #nt{grid-column:1/-1}.nadd .btn{grid-column:1/-1}}\n"
".mk{cursor:help}\n"
".hl{display:inline-block;")

# cliques: anotar e apagar
p.rep(" if(d.cart){ST.cart=d.cart;render()}",
" if(d.cart){ST.cart=d.cart;render()}\n"
" if(d.nadd){const tx=($('#nt').value||'').trim();if(!tx){$('#nt').focus();toast('Escreva a nota antes de anotar.');return}const L=ST.notas[d.nadd]=ST.notas[d.nadd]||[];L.push({d:$('#nd').value||today(),h:$('#nh').value||'12:00',t:tx});save();render();toast('Nota anotada. Ela aparece no gráfico, no dia escolhido.')}\n"
" if(d.ndel){const[tk,ix]=d.ndel.split(':'),L=ST.notas[tk],old=L[+ix];L.splice(+ix,1);save();render();toast('Nota apagada',()=>{L.splice(+ix,0,old);save();render()})}")
p.rep("document.addEventListener('keydown',e=>{",
"document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='nt'){e.preventDefault();const b=document.querySelector('[data-nadd]');b&&b.click();return}")

# --- Lançar: vender a descoberto e emprestar ---
p.rep("<div class=\"seg\" role=\"group\" style=\"margin-bottom:14px\"><button aria-pressed=\"true\" data-tp=\"c\">Compra</button><button aria-pressed=\"false\" data-tp=\"v\">Venda</button></div>",
"<div class=\"seg\" role=\"group\" aria-label=\"Tipo de operação\" style=\"margin-bottom:14px\"><button aria-pressed=\"true\" data-tp=\"c\">Compra</button><button aria-pressed=\"false\" data-tp=\"v\">Venda</button><button aria-pressed=\"false\" data-tp=\"s\">Vendido</button><button aria-pressed=\"false\" data-tp=\"e\">Emprestar</button></div>")
p.rep("<label class=\"field\"><span>Taxas</span><input inputmode=\"decimal\" value=\"0,00\"></label>",
"<label class=\"field\"><span>Taxas</span><input inputmode=\"decimal\" value=\"0,00\"></label><label class=\"field\" id=\"ftxw\" hidden><span id=\"ftxl\">Aluguel, % ao ano</span><input id=\"ftx\" inputmode=\"decimal\" value=\"1,0\"></label>")
p.rep("venda=$('[data-tp=\"v\"]').getAttribute('aria-pressed')==='true',pos=POS[t],box=$('#prev');",
"tp=($('[data-tp][aria-pressed=\"true\"]')||{dataset:{tp:'c'}}).dataset.tp,venda=tp==='v',pos=POS[t],box=$('#prev'),tx=num($('#ftx').value)||0;$('#ftxw').hidden=!(tp==='s'||tp==='e');$('#ftxl').textContent=tp==='e'?'Você recebe, % ao ano':'Aluguel, % ao ano';$('#fp').closest('.field').hidden=tp==='e';")
p.rep("box.innerHTML='<span class=\"sub\">Complete ativo, quantidade e preço para ver o efeito.</span>';return}",
"box.innerHTML='<span class=\"sub\">Complete ativo, quantidade e preço para ver o efeito.</span>';return}\n"
" if(tp==='e'){const have=pos&&pos[0]>0?pos[0]:0,mes=q*A[t].p*toBRL(t)*tx/100/12;box.innerHTML=have<q?`<b>Você tem ${nf(have,0)} ${t}</b><div class=\"sub small\">Só dá para emprestar ações que você já tem na B3.</div>`:`<b>Emprestar ${nf(q,0)} ${t} a ${nf(tx,1)}% ao ano</b><div class=\"sub small\">Cerca de <b class=\"up\">${brl(mes)}</b> por mês, pelo preço de hoje. Os proventos continuam vindo para você.</div><div class=\"note\" style=\"margin-top:8px\">O aluguel recebido paga imposto pela tabela regressiva, de 22,5% a 15% conforme o prazo, retido na fonte pela B3. A corretora pode pedir as ações de volta antes do prazo, se o contrato permitir.</div>`;return}\n"
" if(tp==='s'){const v=q*p,mes=v*(tx+0.25)/100/12,b3=A[t].m==='B3';box.innerHTML=`<b>Vender ${nf(q,0)} ${t} a ${cur(t)}${nf(p)} sem ter as ações</b><div class=\"sub small\">Você ganha se ${t} cair: a cada ${cur(t)}1,00 de queda, ${cur(t)}${nf(q)} a mais. Aluguel e registro custam cerca de ${cur(t)}${nf(mes)} por mês.</div><div class=\"banner\" style=\"margin:10px 0 0;display:block\"><b>Se ${t} subir, a perda não tem limite.</b><div class=\"note\" style=\"margin-top:4px\">A corretora pede uma garantia e pode recomprar por você se ela faltar. Os proventos pagos nesse período saem do seu bolso.</div></div><div class=\"note\" style=\"margin-top:8px\">${b3?'Na recompra, o ganho paga 15%. Se a isenção de R$ 20 mil vale para essa operação, confirme com o contador.':'Fora da B3, a venda a descoberto depende da sua corretora e entra no ganho do ano.'}</div>`;return}")

p.save('completo.html')
print('ok p7')
