from lib import P
p=P('completo.html')

# --- ajustes vistos nas fotos ---
# linha do tempo sobe para dentro do cartão do gráfico, ao lado dos marcadores
p.rep(" ${notasCard(t)}<div class=\"surf\"><h2>De onde vem o preço</h2>", " <div class=\"surf\"><h2>De onde vem o preço</h2>")
p.rep(".join('')}</div></div><div class=\"grid\">`;", ".join('')}</div>${notasCard(t)}</div><div class=\"grid\">`;")
p.rep("<div class=\"surf\" style=\"grid-column:1/-1\"><div class=\"hd\"><h2>Linha", "<div class=\"notas\"><div class=\"hd\"><h2>Linha")
p.rep(".mk{cursor:help}", ".mk{cursor:help}\n.notas{margin-top:18px;padding-top:16px;border-top:1px solid var(--line)}")
# quem está vendido vê "seu preço de venda", não "preço médio"
p.rep("seu preço médio</text>", "${o.refl||'seu preço médio'}</text>")
p.rep("{marks:notaMarks(t,d.length),ref:pos?pos[1]:null,", "{marks:notaMarks(t,d.length),refl:pos&&pos[0]<0?'seu preço de venda':null,ref:pos?pos[1]:null,")
p.rep("${pos?'Caixa forte e dividendos.':''}", "${pos&&pos[0]<0?'Acho que o lucro do banco cai em 2027.':pos?'Caixa forte e dividendos.':''}")

# --- futuros: índice cheio e dólar cheio também ---
p.rep("<option value=\"WIN\">Mini-índice (WIN)</option><option value=\"WDO\">Minidólar (WDO)</option>",
"<option value=\"WIN\">Mini-índice (WIN)</option><option value=\"IND\">Índice cheio (IND)</option><option value=\"WDO\">Minidólar (WDO)</option><option value=\"DOL\">Dólar cheio (DOL)</option>")
p.rep("M=ct==='WIN'?0.2:10", "M={WIN:0.2,IND:1,WDO:10,DOL:50}[ct],idx=ct==='WIN'||ct==='IND'")
p.rep("mv=ct==='WIN'?1000:10", "mv=idx?1000:10")
p.rep("(ct==='WIN'?-420:15)", "(idx?-420:15)")
p.rep("${ct==='WIN'?'o Ibovespa':'o dólar'}", "${idx?'o Ibovespa':'o dólar'}")

# --- dois tipos novos: opção e termo ---
p.rep("<button aria-pressed=\"false\" data-tp=\"f\">Futuro</button></div>",
"<button aria-pressed=\"false\" data-tp=\"f\">Futuro</button><button aria-pressed=\"false\" data-tp=\"o\">Opção</button><button aria-pressed=\"false\" data-tp=\"t\">Termo</button></div>")
p.rep(" <div class=\"two\"><label class=\"field\"><span>Ativo</span>",
" <div id=\"foptw\" hidden><div class=\"two\"><div class=\"field\"><span>Opção de</span><div class=\"seg\" role=\"group\" aria-label=\"Tipo de opção\"><button aria-pressed=\"true\" data-ot=\"call\">Compra (call)</button><button aria-pressed=\"false\" data-ot=\"put\">Venda (put)</button></div></div><div class=\"field\"><span>Você</span><div class=\"seg\" role=\"group\" aria-label=\"Lado na opção\"><button aria-pressed=\"true\" data-od=\"c\">Compra</button><button aria-pressed=\"false\" data-od=\"l\">Lança</button></div></div><label class=\"field\"><span>Strike, o preço de exercício</span><input id=\"fsk\" inputmode=\"decimal\" value=\"\"></label><label class=\"field\"><span>Vencimento</span><input id=\"fvc\" type=\"date\" value=\"2027-01-15\"></label></div></div>\n"
" <div id=\"ftrmw\" hidden><label class=\"field\"><span>Prazo</span><select id=\"ftd\"><option value=\"30\">30 dias</option><option value=\"60\">60 dias</option><option value=\"90\" selected>90 dias</option><option value=\"180\">180 dias</option></select></label></div>\n"
" <div class=\"two\"><label class=\"field\"><span>Ativo</span>")
p.rep("$('#ffutw').hidden=tp!=='f';", "$('#ffutw').hidden=tp!=='f';$('#foptw').hidden=tp!=='o';$('#ftrmw').hidden=tp!=='t';")
p.rep("tp==='f'?'Preço, em pontos':'Preço'", "tp==='f'?'Preço, em pontos':tp==='o'?'Prêmio por opção':tp==='t'?'Preço a termo':'Preço'")
p.rep("tp==='f'?'Contratos':'Quantidade'", "tp==='f'?'Contratos':tp==='o'?'Quantidade de opções':'Quantidade'")

# cálculo e gráfico do resultado no vencimento
p.rep(" if(tp==='e'){const have=",
" if(tp==='o'){const K=num($('#fsk').value),S=A[t].p,ot=($('[data-ot][aria-pressed=\"true\"]')||{dataset:{ot:'call'}}).dataset.ot,od=($('[data-od][aria-pressed=\"true\"]')||{dataset:{od:'c'}}).dataset.od,c=cur(t);if(!K){box.innerHTML='<span class=\"sub\">Diga o strike.</span>';return}\n"
"  const sg=od==='c'?1:-1,pay=x=>sg*q*((ot==='call'?Math.max(0,x-K):Math.max(0,K-x))-p),be=ot==='call'?K+p:K-p,coberta=od==='l'&&ot==='call'&&pos&&pos[0]>=q;\n"
"  const ganho=od==='c'?(ot==='call'?'sem limite':c+nf(q*(K-p))):c+nf(q*p),perda=od==='c'?c+nf(q*p):(ot==='call'?(coberta?'você entrega as ações a '+c+nf(K):'sem limite'):c+nf(q*(K-p)));\n"
"  const nome=(od==='c'?'Comprar ':'Lançar ')+nf(q,0)+' '+(ot==='call'?'calls':'puts')+' de '+t+' com strike '+c+nf(K);\n"
"  box.innerHTML=`<b>${nome}</b><div class=\"sub small\">${od==='c'?'Você paga':'Você recebe'} ${c}${nf(q*p)} de prêmio agora. No vencimento, ${new Date($('#fvc').value+'T12:00').toLocaleDateString('pt-BR')}, empata se ${t} estiver em ${c}${nf(be)}.</div>${payoffSvg(pay,S,K,be,c)}<div class=\"kv\" style=\"margin-top:10px\"><div><span>Ganho máximo</span><strong class=\"up\">${ganho}</strong></div><div><span>Perda máxima</span><strong class=\"dn\">${perda}</strong></div></div>${od==='l'&&!coberta?`<div class=\"banner\" style=\"margin:10px 0 0;display:block\"><b>${ot==='call'?'Call lançada sem ter as ações: a perda não tem limite.':'Se for exercido, você compra as ações a '+c+nf(K)+'.'}</b><div class=\"note\" style=\"margin-top:4px\">A corretora pede uma garantia enquanto a opção estiver aberta.</div></div>`:''}${coberta?`<div class=\"note\" style=\"margin-top:8px\">Coberta pelas suas ${nf(pos[0],0)} ${t}. Se ${t} passar de ${c}${nf(K)}, você vende as ações por esse preço e fica com o prêmio.</div>`:''}<div class=\"note\" style=\"margin-top:8px\">Imposto: 15%, ou 20% se for day trade, sem a isenção de R$ 20 mil. Estimativa, não substitui o contador.</div>`;return}\n"
" if(tp==='t'){const dias=+$('#ftd').value,S=A[t].p,j=(p/S-1)*100,aa=(Math.pow(p/S,365/dias)-1)*100,c=cur(t);box.innerHTML=`<b>Compra a termo de ${nf(q,0)} ${t} a ${c}${nf(p)}, em ${dias} dias</b><div class=\"sub small\">Você paga ${c}${nf(q*p)} no vencimento, não agora. O preço a termo está ${nf(j,1)}% acima do preço de hoje, cerca de ${nf(aa,1)}% ao ano de juros embutidos.</div><div class=\"kv\" style=\"margin-top:10px\"><div><span>Ganha se ${t} passar de</span><strong>${c}${nf(p)}</strong></div><div><span>A cada ${c}1,00 acima</span><strong class=\"up\">+${c}${nf(q)}</strong></div></div><div class=\"banner\" style=\"margin:10px 0 0;display:block\"><b>Se ${t} cair, você paga o preço combinado mesmo assim.</b><div class=\"note\" style=\"margin-top:4px\">A corretora pede uma garantia até o vencimento. Os proventos do período ficam com você.</div></div><div class=\"note\" style=\"margin-top:8px\">O imposto segue o de ações, na venda. Estimativa, não substitui o contador.</div>`;return}\n"
" if(tp==='e'){const have=")
p.rep("function parseNL(s){",
"// resultado no vencimento, de 70% a 130% do preço de hoje\n"
"function payoffSvg(fn,S,K,be,c){const W=320,H=120,n=60,xs=[...Array(n)].map((_,i)=>S*(0.7+0.6*i/(n-1))),ys=xs.map(fn),mn=Math.min(0,...ys),mx=Math.max(0,...ys),X=i=>i/(n-1)*W,Y=v=>8+(H-24)*(1-(v-mn)/((mx-mn)||1)),pts=ys.map((v,i)=>X(i).toFixed(1)+','+Y(v).toFixed(1)).join(' '),xi=v=>((v/S-0.7)/0.6)*W;\n"
" return `<svg class=\"pay\" viewBox=\"0 0 ${W} ${H}\" role=\"img\" aria-label=\"Resultado no vencimento: empata em ${c}${nf(be)}\"><line x1=\"0\" x2=\"${W}\" y1=\"${Y(0)}\" y2=\"${Y(0)}\" stroke=\"var(--s3)\"/><line x1=\"${xi(S)}\" x2=\"${xi(S)}\" y1=\"4\" y2=\"${H-16}\" stroke=\"var(--mute)\" stroke-dasharray=\"2 3\"/><polyline points=\"${pts}\" fill=\"none\" stroke=\"var(--ink)\" stroke-width=\"2\" stroke-linejoin=\"round\"/><circle cx=\"${xi(be)}\" cy=\"${Y(0)}\" r=\"4\" fill=\"var(--sig)\"/><text x=\"${Math.min(W-60,Math.max(0,xi(S)+4))}\" y=\"${H-4}\">hoje ${c}${nf(S)}</text></svg>`}\n"
"function parseNL(s){")
p.rep(".mk{cursor:help}", ".mk{cursor:help}\n.pay{width:100%;height:auto;margin-top:10px;display:block}.pay text{font-size:11px;fill:var(--mute)}")

# cliques e campos novos
p.rep(" if(d.fd){", " if(d.ot||d.od){el.parentElement.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b===el));prevLanc()}\n"
" if(d.tp==='o'||d.tp==='t'){const k=($('#ftk').value||'').toUpperCase();if(A[k]){if(d.tp==='o'){$('#fp').value=nf(A[k].p*0.04);if(!$('#fsk').value)$('#fsk').value=nf(Math.round(A[k].p))}else $('#fp').value=nf(A[k].p*1.012)}}\n"
" if(['c','v','s'].includes(d.tp)){const k=($('#ftk').value||'').toUpperCase();if(A[k])$('#fp').value=nf(A[k].p)}\n"
" if(d.fd){")
p.rep("if(['ftk','fq','fp','ftx'].includes(t.id))prevLanc();", "if(['ftk','fq','fp','ftx','fsk'].includes(t.id))prevLanc();")
p.rep(" if(t.id==='fct')prevLanc();", " if(['fct','fvc','ftd'].includes(t.id))prevLanc();")

p.save('completo.html')
print('ok p9')
