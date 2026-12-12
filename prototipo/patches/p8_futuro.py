from lib import P
p=P('completo.html')

# quinto tipo no Lançar: contrato futuro, com ganho por ponto
p.rep("<button aria-pressed=\"false\" data-tp=\"e\">Emprestar</button></div>",
"<button aria-pressed=\"false\" data-tp=\"e\">Emprestar</button><button aria-pressed=\"false\" data-tp=\"f\">Futuro</button></div>\n"
" <div id=\"ffutw\" hidden><div class=\"two\"><label class=\"field\"><span>Contrato</span><select id=\"fct\"><option value=\"WIN\">Mini-índice (WIN)</option><option value=\"WDO\">Minidólar (WDO)</option></select></label><div class=\"field\"><span>Lado</span><div class=\"seg\" role=\"group\" aria-label=\"Lado\"><button aria-pressed=\"false\" data-fd=\"c\">Comprado</button><button aria-pressed=\"true\" data-fd=\"v\">Vendido</button></div></div></div></div>")
p.rep("<div class=\"seg\" role=\"group\" aria-label=\"Tipo de operação\" style=\"margin-bottom:14px\">",
"<div class=\"seg tp\" role=\"group\" aria-label=\"Tipo de operação\" style=\"margin-bottom:14px\">")
p.rep(".mk{cursor:help}", ".mk{cursor:help}\n.seg.tp{display:flex;flex-wrap:wrap;width:100%}.seg.tp button{flex:1 0 auto}")

# no futuro, os campos viram contratos e pontos, e o ativo some
p.rep("$('#fp').closest('.field').hidden=tp==='e';",
"$('#fp').closest('.field').hidden=tp==='e';$('#ffutw').hidden=tp!=='f';$('#ftk').closest('.field').hidden=tp==='f';$('#fq').previousElementSibling.textContent=tp==='f'?'Contratos':'Quantidade';$('#fp').previousElementSibling.textContent=tp==='f'?'Preço, em pontos':'Preço';\n"
" if(tp==='f'){const ct=$('#fct').value,M=ct==='WIN'?0.2:10,dv=($('[data-fd][aria-pressed=\"true\"]')||{dataset:{fd:'v'}}).dataset.fd,n=num($('#fq').value)||0,pt=n*M,mv=ct==='WIN'?1000:10,aj=(dv==='v'?-1:1)*(ct==='WIN'?-420:15)*pt;if(!n){box.innerHTML='<span class=\"sub\">Diga quantos contratos.</span>';return}\n"
"  box.innerHTML=`<b>${dv==='v'?'Vendido':'Comprado'} em ${nf(n,0)} ${ct}</b><div class=\"sub small\">Cada ponto vale R$ ${nf(M)} por contrato, ou <b>R$ ${nf(pt)}</b> no total. Se ${ct==='WIN'?'o Ibovespa':'o dólar'} ${dv==='v'?'cair':'subir'} ${nf(mv,0)} pontos, você ganha <b class=\"up\">R$ ${nf(pt*mv)}</b>. Se for para o outro lado, perde o mesmo.</div><div class=\"preview\" style=\"margin-top:10px\">Ajuste de hoje, exemplo fictício: <b class=\"${aj>=0?'up':'dn'} money\">${aj>=0?'+':'−'}R$ ${nf(Math.abs(aj))}</b><div class=\"note\" style=\"margin-top:2px\">O ganho ou a perda entra na sua conta todo dia, no ajuste diário da B3.</div></div><div class=\"banner\" style=\"margin:10px 0 0;display:block\"><b>A perda não tem limite.</b><div class=\"note\" style=\"margin-top:4px\">A corretora pede uma garantia por contrato e pode zerar a posição se ela faltar.</div></div><div class=\"note\" style=\"margin-top:8px\">Imposto: 15%, ou 20% se for day trade, sem a isenção de R$ 20 mil. Estimativa, não substitui o contador.</div>`;return}")

# cliques no lado e troca de contrato atualizam a prévia
p.rep(" if(d.tp){", " if(d.fd){el.parentElement.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b===el));prevLanc()}\n if(d.tp){")
p.rep(" if(t.id==='alu')alPrev();", " if(t.id==='alu')alPrev();\n if(t.id==='fct')prevLanc();")
p.rep(" if(['ftk','fq','fp'].includes(t.id))prevLanc();", " if(['ftk','fq','fp','ftx'].includes(t.id))prevLanc();")

p.save('completo.html')
print('ok p8')
