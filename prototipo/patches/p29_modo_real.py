#!/usr/bin/env python3
# p29: modo real. Depois do login, a ponte (app/dados.js) liga ST.real e chama
# ST.ativarReal(). A partir daí nenhum número de exemplo aparece como se fosse da pessoa:
# o que tem dado real mostra o dado; o que ainda não tem mostra um estado honesto
# ("ainda não lê os seus dados") com a opção de ver o exemplo marcado como exemplo.
# Também: zero aparece neutro (sem verde) e carteira vazia ganha um estado de começo.
import json
from lib import P
p = P('completo.html')

# ---------- estado e ajudantes ----------
p.rep("ob:0,obm:'Todos',", "ob:0,obok:0,real:0,verEx:{},rAl:[],rAv:[],user:null,obm:'Todos',")
p.rep("for(const k of ['tema','lang','cols','freq','nota','notas','ign','paleta','dens','colunas'])",
      "for(const k of ['tema','lang','cols','freq','nota','notas','ign','paleta','dens','colunas','obok'])")
p.rep("paleta:window.PALURL?undefined:ST.paleta,dens:ST.dens,colunas:ST.colunas}",
      "paleta:window.PALURL?undefined:ST.paleta,dens:ST.dens,colunas:ST.colunas,obok:ST.obok}")

# zero é neutro: verde só para ganho, vermelho só para perda
p.rep("const cls=(v,s)=>ST.bias.ruido&&s&&Math.abs(v)<s?'calm':v>=0?'up':'dn';",
      "const ud=v=>v>0.0049?'up':v<-0.0049?'dn':'';\n"
      "const cls=(v,s)=>ST.bias.ruido&&s&&Math.abs(v)<s?'calm':ud(v);\n"
      # dinheiro com sinal: +R$ 10,00 verde, −R$ 10,00 vermelho, R$ 0,00 neutro
      "const sbrl=v=>(Math.abs(v)<0.005?'':v>0?'+':'')+brl(Math.abs(v)<0.005?0:v);\n"
      "const SEMPOS=()=>ST.state==='empty'||(ST.real&&!Object.keys(POS).length);\n"
      "const cx=()=>ST.real?0:CAIXA;\n"
      "const esc=s=>String(s==null?'':s).replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));\n"
      # cartão honesto para o que ainda não lê os dados da pessoa, com o exemplo a um toque
      "function exGate(k,tit,txt){if(!ST.real||ST.verEx[k])return null;return `<div class=\"surf exgate\"><h2>${tit}</h2><p class=\"sub\" style=\"margin:6px 0 14px\">${txt}</p><button class=\"btn sm\" data-verex=\"${k}\">Ver como vai ficar</button></div>`}\n"
      "const exBanner=k=>ST.real?`<div class=\"banner exb\"><span><b>Exemplo.</b> Números fictícios, só para mostrar como esta parte vai ficar.</span><button class=\"btn sm\" data-verex=\"${k}\">Esconder</button></div>`:'';\n"
      "function gateView(k,tit,txt,fn){const g=exGate(k,tit,txt);return g?`<h1 style=\"margin-top:12px\">${tit}</h1>`+g:exBanner(k)+fn()}\n"
      "const hhmm=ts=>{const d=new Date(ts);return String(d.getHours()).padStart(2,'0')+'h'+String(d.getMinutes()).padStart(2,'0')};\n"
      "const hojeTs=ts=>new Date(ts).toDateString()===new Date().toDateString();\n"
      "function avisoItem(a){const d=new Date(a.ts);return `<div class=\"al\"><span class=\"ai\">${ic('bell')}</span><div class=\"row between\"><b>${esc(a.texto)}</b><span class=\"note\">${hojeTs(a.ts)?hhmm(a.ts):d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})}</span></div></div>`}\n")
import re
t = p.t
n0 = len(re.findall(r"([\w.\[\]()]+)>=0\?'up':'dn'", t))
t = re.sub(r"([\w.\[\]()]+)>=0\?'up':'dn'", lambda m: f"ud({m.group(1)})", t)
p.t = t
print('cores com sinal trocadas:', n0)
# divisões pelo total: carteira com total zero não pode virar NaN
p.rep('/T.v', '/(T.v||1)', 13)

# ---------- caixa de exemplo ----------
p.rep("const v=r.reduce((a,b)=>a+b.v,0)+CAIXA,c=r.reduce((a,b)=>a+b.c,0)+CAIXA,",
      "const v=r.reduce((a,b)=>a+b.v,0)+cx(),c=r.reduce((a,b)=>a+b.c,0)+cx(),")
p.rep("byc.Caixa=CAIXA;", "byc.Caixa=cx();")
p.rep("<tr><td><div class=\"row\"><span class=\"av s\" style=\"--h:210\">R$</span><b>Caixa</b></div></td><td></td><td></td><td></td><td class=\"money\">${brl(CAIXA)}</td><td></td></tr>",
      "${cx()?`<tr><td><div class=\"row\"><span class=\"av s\" style=\"--h:210\">R$</span><b>Caixa</b></div></td><td></td><td></td><td></td><td class=\"money\">${brl(cx())}</td><td></td></tr>`:''}")
p.rep("<div class=\"it\" style=\"grid-template-columns:auto minmax(0,1fr) auto\"><span class=\"av\" style=\"--h:210\">R$</span><div><div class=\"tk\">Caixa</div><div class=\"nm\">Corretora principal</div></div><div class=\"px money\">${brl(CAIXA)}</div></div>",
      "${cx()?`<div class=\"it\" style=\"grid-template-columns:auto minmax(0,1fr) auto\"><span class=\"av\" style=\"--h:210\">R$</span><div><div class=\"tk\">Caixa</div><div class=\"nm\">Corretora principal</div></div><div class=\"px money\">${brl(cx())}</div></div>`:''}")

# ---------- preço e variação: no modo real, só o que veio do motor ----------
p.rep("const px=t=>{const a=A[t];return cur(t)+nf(a.p,a.p>=1000?0:2)};",
      "const px=t=>{const a=A[t];if(ST.real&&!a.real)return '—';return cur(t)+nf(a.p,a.p>=1000?0:2)};")
p.rep("function chgCell(t,force){const a=A[t],",
      "function chgCell(t,force){if(ST.real&&A[t].nd)return '';const a=A[t],")
p.rep("function spark(t){const a=A[t],",
      "function spark(t){if(ST.real)return '';const a=A[t],")

# ---------- Carteira ----------
p.rep("function vCarteira(){\n if(ST.state==='empty')return `<h1>Carteira</h1><div class=\"surf\" style=\"margin-top:18px;max-width:560px\"><h2>Nada lançado ainda</h2><p class=\"sub\" style=\"margin:6px 0 14px\">Escreva do seu jeito, como \"comprei 100 ITUB4 a 29,50\", ou mande a nota de corretagem. Você confere antes de lançar.</p>",
      "function vCarteira(){\n if(SEMPOS())return `<h1>Carteira</h1><div class=\"surf\" style=\"margin-top:18px;max-width:560px\"><div class=\"masc-m\">${MASC.calmo}</div><h2>Nada lançado ainda</h2><p class=\"sub\" style=\"margin:6px 0 14px\">Lance a primeira posição para ver o total, o resultado e o peso de cada classe. Escreva do seu jeito, como \"comprei 100 ITUB4 a 29,50\". Você confere antes de lançar.</p>")
p.rep("<div class=\"mid up money\">+${brl(T.v-T.c)}</div>",
      "<div class=\"mid ${ud(T.v-T.c)} money\">${sbrl(T.v-T.c)}</div>")
p.rep("<div class=\"hd\" style=\"margin:18px 0 8px\"><h2>Seus aportes em 2026</h2>",
      "${ST.real?'':`<div class=\"hd\" style=\"margin:18px 0 8px\"><h2>Seus aportes em 2026</h2>")
p.rep("<span><i class=\"lgd\"></i>Sem aporte: 2</span></div>",
      "<span><i class=\"lgd\"></i>Sem aporte: 2</span></div>`}")
p.rep('<div class="chips" style="margin:14px 0 0" role="group" aria-label="Carteiras">',
      '<div class="chips" style="margin:14px 0 0" role="group" aria-label="Carteiras" ${ST.real?\'hidden\':\'\'}>')
seg_a = p.t.find('function vCarteira')
seg_b = p.t.find('function vAlertas')
seg = p.t[seg_a:seg_b]
assert seg.count("\n if(ST.ctab==='des')") == 1, 'des'
seg = seg.replace("\n if(ST.ctab==='des')", "\n const h0=h.length;\n if(ST.ctab==='des')", 1)
k = seg.rfind("\n return h}")
GATE = {
    'des': ['Desempenho', 'O gráfico contra o CDI e o rendimento por cotas precisam do histórico da carteira, que o Koiward ainda não guarda. O resultado de cada posição está em Posições.'],
    'prov': ['Proventos', 'Os dividendos e os juros sobre capital das suas ações ainda não chegam ao Koiward.'],
    'imp': ['Imposto', 'A conta do imposto ainda não lê as suas vendas lançadas.'],
    'conf': ['Conferir', 'A conferência com a B3 e com as notas de corretagem ainda não está ligada à sua conta.'],
}
seg = seg[:k] + ("\n if(ST.real&&ST.ctab!=='pos'){const G=" + json.dumps(GATE, ensure_ascii=False) +
                 "[ST.ctab]||['Esta parte','Ainda não lê os seus dados.'],g=exGate('c'+ST.ctab,G[0],G[1]);h=h.slice(0,h0)+(g||exBanner('c'+ST.ctab)+h.slice(h0))}") + seg[k:]
p.t = p.t[:seg_a] + seg + p.t[seg_b:]

# ---------- Início ----------
p.rep("function vInicio(){\n const T=totals(),",
      "function vComeco(){const L=LISTS[0];return `<div class=\"surf comeco\"><div class=\"masc-m\">${MASC.calmo}</div><h2>Sua carteira começa aqui</h2><p class=\"sub\" style=\"margin:6px 0 16px\">Lance a primeira posição para ver o patrimônio, o resultado e o peso de cada classe. Escreva do seu jeito, como \"comprei 100 ITUB4 a 29,50\".</p><div class=\"row wrap\"><button class=\"btn pri\" data-open=\"lanc\">${ic('plus')}Lançar operação</button><button class=\"btn\" data-open=\"newalert\">${ic('bell')}Criar alerta</button></div></div>`+(L.itens.length?`<section class=\"surf\" style=\"margin-top:14px\">${block('lista')}</section>`:'')}\n"
      "function realVerdict(){const n=ST.rAv.filter(a=>hojeTs(a.ts)).length;return n?`<p class=\"verdict\"><span class=\"vd\"></span><b>${n===1?'Um alerta seu disparou hoje.':n+' alertas seus dispararam hoje.'}</b> <a href=\"#alertas\">Ver alertas</a></p>`:`<p class=\"verdict idle\"><span class=\"masc-s\">${MASC.calmo}</span>Nada pede você agora.</p>`}\n"
      "const BLK_REAL=['acao','lista','aloc','risco'];const blkOk=id=>!ST.real||BLK_REAL.includes(id);\n"
      "function vInicio(){\n if(ST.real&&SEMPOS())return vComeco();\n const T=totals(),")
p.rep("let h=`<div class=\"homegrid\"><div>${ST.bias.checagem||ST.state!=='normal'?verdict():'<div style=\"height:14px\"></div>'}",
      "let h=`<div class=\"homegrid\"><div>${ST.real?(ST.state==='normal'?realVerdict():verdict()):ST.bias.checagem||ST.state!=='normal'?verdict():'<div style=\"height:14px\"></div>'}")
p.rep("<div class=\"delta\">${ST.bias.mes?",
      "<div class=\"delta\">${ST.real?`<span class=\"sub\">Pelas cotações de agora, com o atraso de cada fonte.</span>`:ST.bias.mes?")
p.rep("${ST.state==='crise'?'Hoje −3,1%. Quedas desse tamanho acontecem umas 4 vezes por ano.':'Hoje '+pct(dayp)+(noise&&ST.bias.ruido?', dentro do normal':'')}</span></div></div><div class=\"hchart\">",
      "${ST.real?'':ST.state==='crise'?'Hoje −3,1%. Quedas desse tamanho acontecem umas 4 vezes por ano.':'Hoje '+pct(dayp)+(noise&&ST.bias.ruido?', dentro do normal':'')}</span></div></div><div class=\"hchart\">${ST.real?`<div class=\"surf semhist\"><h2>Carteira contra o CDI</h2><p class=\"sub small\" style=\"margin-top:6px\">O gráfico aparece quando o Koiward passar a guardar o histórico da sua carteira. Hoje ele guarda só as posições e os lançamentos.</p></div>`:`")
p.rep("${['1M','6M','1A','Tudo'].map(p=>`<button aria-pressed=\"${ST.per===p}\" data-per=\"${p}\">${p}</button>`).join('')}</div></div>\n </div></div>",
      "${['1M','6M','1A','Tudo'].map(p=>`<button aria-pressed=\"${ST.per===p}\" data-per=\"${p}\">${p}</button>`).join('')}</div></div>`}\n </div></div>")
p.rep(" const vis=ST.blocks.filter(b=>b[2]);", " const vis=ST.blocks.filter(b=>b[2]&&blkOk(b[0]));")
p.rep(" const hid=ST.blocks.filter(b=>!b[2]);", " const hid=ST.blocks.filter(b=>!b[2]&&blkOk(b[0]));")
p.rep(" chart('chHome',", " if(!ST.real)chart('chHome',")
p.rep("if(id==='acao'){const n=alertsFired().filter(a=>!ST.snoozed[a.id]);",
      "if(id==='acao'&&ST.real){const n=ST.rAv.filter(a=>hojeTs(a.ts));return `<div class=\"hd\"><h2>Precisa de você</h2><a href=\"#alertas\">Ver alertas</a></div>`+(n.length?n.slice(0,3).map(avisoItem).join(''):`<p class=\"sub\">Nada pede ação agora.</p>`)}\n if(id==='acao'){const n=alertsFired().filter(a=>!ST.snoozed[a.id]);")
p.rep("if(id==='lista'){const L=LISTS[0];return `<div class=\"hd\"><h2>Favoritas</h2><a href=\"#listas\">Abrir listas</a></div><div class=\"list\">${L.itens.map(t=>rowItem(t,null)).join('')}</div>",
      "if(id==='lista'){const L=LISTS[0];return `<div class=\"hd\"><h2>Favoritas</h2><a href=\"#listas\">Abrir listas</a></div><div class=\"list\">${L.itens.map(t=>rowItem(t,null)).join('')||'<p class=\"sub small\" style=\"padding:6px 0\">Nenhum ativo ainda.</p>'}</div>")
p.rep("function block(id,T){", "function block(id,T){T=T||totals();")
# risco com uma posição só, ou nenhuma com valor: não quebra
p.rep("mx=pv[0],mp=mx.v/(T.v||1)*100,", "mx=pv[0]||{t:'—',v:0},mp=mx.v/(T.v||1)*100,")

# ---------- Alertas ----------
p.rep(" if(ST.atab==='disp'){const all=ST.state==='empty'?[]:alertsFired(),",
      " if(ST.atab==='disp'&&ST.real){const f=ST.rAv.slice(0,30);h+=f.length?`<div class=\"surf tight\">${f.map(avisoItem).join('')}</div><p class=\"note\" style=\"margin-top:12px\">Por enquanto, os avisos chegam só aqui no app.</p>`:`<div class=\"surf\"><div class=\"masc-m\">${MASC.calmo}</div><h2>Tudo calmo</h2><p class=\"sub\" style=\"margin-top:6px\">${ST.rAl.length?'Nenhum alerta seu disparou ainda. Quando disparar, aparece aqui.':'Crie o primeiro alerta e ele aparece aqui quando disparar.'}</p>${ST.rAl.length?'':`<button class=\"btn pri\" data-open=\"newalert\" style=\"margin-top:14px\">${ic('plus')}Criar alerta</button>`}</div>`}\n"
      " else if(ST.atab==='disp'){const all=ST.state==='empty'?[]:alertsFired(),")
p.rep(" if(ST.atab==='disp'&&ST.state!=='empty')h+=diarioCard();",
      " if(ST.atab==='disp'&&ST.state!=='empty'&&!ST.real)h+=diarioCard();")
p.rep(" if(ST.atab==='reg'){const R=",
      " if(ST.atab==='reg'&&ST.real){h+=ST.rAl.length?`<div class=\"surf tight\">${ST.rAl.map(r=>{const a=A[r.ativo];return `<div class=\"sw\"><div><div class=\"t\">${esc(r.ativo)} ${r.lado==='acima'?'acima de':'abaixo de'} ${a&&a.m!=='B3'?'US$ ':'R$ '}${nf(+r.limite)}</div><div class=\"d\">${r.armado===false?'Já disparou':'Ligado'}. Avisa aqui no app.</div></div><button class=\"btn sm q\" data-alx=\"${esc(r.id)}\">Apagar</button></div>`}).join('')}</div>`:`<div class=\"surf\"><h2>Nenhum alerta ainda</h2><p class=\"sub\" style=\"margin:6px 0 14px\">Escolha um ativo e um preço. O Koiward confere a cada 15 minutos e avisa aqui no app.</p><button class=\"btn pri\" data-open=\"newalert\">${ic('plus')}Criar alerta</button></div>`}\n"
      " else if(ST.atab==='reg'){const R=")

# ---------- Listas ----------
p.rep(" const L=LISTS.find(l=>l.id===ST.lst);const itens=L.itens||Object.keys(A).filter(t=>A[t].w<-5);",
      " const L=LISTS.find(l=>l.id===ST.lst);const itens=L.itens||(ST.real?[]:Object.keys(A).filter(t=>A[t].w<-5));")
p.rep("${itens.map(t=>rowItem(t,L)).join('')||'<p class=\"sub\" style=\"padding:14px 0\">Nenhum ativo cumpre a regra agora.</p>'}",
      "${itens.map(t=>rowItem(t,L)).join('')||(L.regra&&ST.real?'<p class=\"sub\" style=\"padding:14px 0\">Esta lista precisa da variação da semana, que ainda não chega para os seus ativos.</p>':L.regra?'<p class=\"sub\" style=\"padding:14px 0\">Nenhum ativo cumpre a regra agora.</p>':`<div style=\"padding:14px 0\"><p class=\"sub\">Nenhum ativo nesta lista.</p><button class=\"btn sm pri\" data-open=\"add\" style=\"margin-top:10px\">${ic('plus')}Adicionar ativo</button></div>`)}")
p.rep("<div class=\"nm\">${a.n}${a.m==='B3'?' · 30 min':''}</div>",
      "<div class=\"nm\">${a.n===t?(a.m==='B3'?'B3':a.m==='EUA'?'EUA':'Cripto'):a.n}${a.m==='B3'?' · 30 min':''}</div>")
# busca: no modo real aceita qualquer código, não só os do exemplo
p.rep("function addRes(q){q=q.trim().toUpperCase();const L=LISTS[0];$('#ar').innerHTML=Object.keys(A).filter(t=>!q||t.includes(q)||A[t].n.toUpperCase().includes(q)).slice(0,8).map(t=>",
      "function addRes(q){q=q.trim().toUpperCase();const L=LISTS[0];const ks=Object.keys(A).filter(t=>!q||t.includes(q)||A[t].n.toUpperCase().includes(q)).slice(0,8);if(ST.real&&/^[A-Z0-9]{2,10}$/.test(q)&&!A[q])ks.unshift(q);$('#ar').innerHTML=ks.map(t=>")
p.rep("<div class=\"nm\">${A[t].n}, ${px(t)}</div></div><div class=\"row\" style=\"gap:4px\">",
      "<div class=\"nm\">${!A[t]||A[t].n===t?'Código digitado':A[t].n}${!A[t]||ST.real&&!A[t].real?'':', '+px(t)}</div></div><div class=\"row\" style=\"gap:4px\">")

# ---------- Ativo ----------
p.rep("function vAtivo(t){const a=A[t];if(!a)return '<p>Ativo não encontrado.</p>';",
      "function vAtivo(t){if(!A[t]&&ST.real&&/^[A-Z0-9]{2,10}$/.test(t))stub(t);const a=A[t];if(!a)return '<p>Ativo não encontrado.</p>';const RL=!!ST.real;")
p.rep("<span class=\"pc ${ST.state==='closed'?'calm':c}\">${ST.state==='closed'?'fechado':pct(a.d)+' hoje'}</span>",
      "${RL&&a.nd?'':`<span class=\"pc ${ST.state==='closed'?'calm':c}\">${ST.state==='closed'?'fechado':pct(a.d)+' hoje'}</span>`}")
p.rep(" <p class=\"note\" style=\"margin-top:6px\">${Math.abs(a.d)<a.s?",
      " ${RL&&!a.real?`<p class=\"note\" style=\"margin-top:6px\">Buscando a cotação…</p>`:''}<p class=\"note\" style=\"margin-top:6px\" ${RL?'hidden':''}>${Math.abs(a.d)<a.s?")
p.rep("${whyMove(t)}<div class=\"row wrap\" style=\"margin:16px 0 4px;gap:8px\">",
      "${RL?'':whyMove(t)}<div class=\"row wrap\" style=\"margin:16px 0 4px;gap:8px\">")
p.rep("<div class=\"grid g3\" style=\"margin-top:14px\"><div class=\"surf\"><svg class=\"ch\" id=\"chA\" role=\"img\" aria-label=\"Gráfico de preço de ${t}\"></svg><div class=\"seg\" style=\"margin-top:10px\">${['1D','1S','1M','6M','1A'].map(p=>`<button aria-pressed=\"${p===ap}\" data-aper=\"${p}\">${p}</button>`).join('')}</div>${notasCard(t)}</div>",
      "<div class=\"grid g3\" style=\"margin-top:14px\"><div class=\"surf\">${RL?`<h2>Preço de ${t}</h2><p class=\"sub small\" style=\"margin:6px 0 14px\">O gráfico aparece quando o Koiward passar a guardar o histórico de preços. Hoje ele guarda a cotação de agora.</p>`:`<svg class=\"ch\" id=\"chA\" role=\"img\" aria-label=\"Gráfico de preço de ${t}\"></svg><div class=\"seg\" style=\"margin-top:10px\">${['1D','1S','1M','6M','1A'].map(p=>`<button aria-pressed=\"${p===ap}\" data-aper=\"${p}\">${p}</button>`).join('')}</div>`}${notasCard(t)}</div>")
p.rep("<p class=\"note\" style=\"margin-top:10px\">${dh>=365?",
      "<p class=\"note\" style=\"margin-top:10px\" ${RL?'hidden':''}>${dh>=365?")
p.rep("<details style=\"margin-top:14px\"><summary class=\"sub small\">Se eu não tivesse, compraria hoje?</summary>",
      "<details style=\"margin-top:14px\" ${RL?'hidden':''}><summary class=\"sub small\">Se eu não tivesse, compraria hoje?</summary>")
p.rep("</details></div>${pmCard(t)}`}", "</details></div>${RL?'':pmCard(t)}`}")
p.rep("${a.m!=='B3'?`<div class=\"preview\" style=\"margin-top:12px\"><b>De onde veio o resultado</b>",
      "${a.m!=='B3'&&!RL?`<div class=\"preview\" style=\"margin-top:12px\"><b>De onde veio o resultado</b>")
p.rep("<p class=\"sub small\">${t==='PETR4'?'Acima de R$ 40,00, pelo Telegram':t==='WEGE3'?'Entrar na zona de compra, urgente':'Nenhum ainda.'}</p>",
      "<p class=\"sub small\">${RL?(ST.rAl.filter(r=>r.ativo===t).map(r=>(r.lado==='acima'?'Acima de ':'Abaixo de ')+cur(t)+nf(+r.limite)).join('. ')||'Nenhum ainda.'):t==='PETR4'?'Acima de R$ 40,00, pelo Telegram':t==='WEGE3'?'Entrar na zona de compra, urgente':'Nenhum ainda.'}</p>")
p.rep("${pos&&pos[0]<0?'Acho que o lucro do banco cai em 2027.':pos?'Caixa forte e dividendos.':''}</textarea>",
      "${RL?'':pos&&pos[0]<0?'Acho que o lucro do banco cai em 2027.':pos?'Caixa forte e dividendos.':''}</textarea>")
p.rep(" chart('chA',", " if(!RL)chart('chA',")

# ---------- Ajustes ----------
p.rep("<span class=\"av\" style=\"--h:215\">P</span><div><div class=\"t\">Paulo</div><div class=\"d\">Entrou com Google. Seus dados ficam só no seu perfil.</div>",
      "<span class=\"av\" style=\"--h:215\">${esc(((ST.user&&ST.user.nome)||'Paulo')[0])}</span><div><div class=\"t\">${esc((ST.user&&ST.user.nome)||'Paulo')}</div><div class=\"d\">${ST.user&&ST.user.email?esc(ST.user.email)+'. ':''}Entrou com Google. Seus dados ficam só no seu perfil.</div>")
p.rep("<div class=\"sw\"><div><div class=\"t\">Apagar conta</div>",
      "<div class=\"sw\" ${ST.real?'hidden':''}><div><div class=\"t\">Apagar conta</div>")
p.rep("<h2>Fontes de dados</h2><button class=\"btn sm\" data-open=\"fonte\">${ic('plus')}Fonte</button></div>${F.map(",
      "<h2>Fontes de dados</h2>${ST.real?'':`<button class=\"btn sm\" data-open=\"fonte\">${ic('plus')}Fonte</button>`}</div>${ST.real?'<p class=\"sub small\" style=\"padding:4px 0 14px\">As cotações da sua carteira vêm das fontes ligadas ao motor do Koiward. O estado de cada fonte e a troca de chaves passam a aparecer aqui numa próxima versão.</p>':''}${(ST.real?[]:F).map(")
p.rep("<section class=\"set\"><h2>Trazer e levar seus dados</h2>",
      "<section class=\"set\" ${ST.real?'hidden':''}><h2>Trazer e levar seus dados</h2>")

# ---------- Social: inteiro de exemplo ----------
p.rep(":r==='social'?vSocial():",
      ":r==='social'?gateView('social','Círculos','A parte social ainda não está ligada à sua conta. Nada do que aparece nela é seu.',vSocial):")

# ---------- primeiro uso ----------
p.rep("<button class=\"btn sm q\" data-demo style=\"min-height:0;padding:0\">Ver a demonstração</button>",
      "${ST.real?'':'<button class=\"btn sm q\" data-demo style=\"min-height:0;padding:0\">Ver a demonstração</button>'}")
p.rep("ST.state='normal';$('#st').value='normal';ST.ob=0;location.hash='inicio';render();",
      "ST.state='normal';$('#st').value='normal';ST.ob=0;ST.obok=1;save();location.hash='inicio';render();")

# ---------- liga o modo real (chamado pela ponte depois do login) ----------
p.rep("function render(){const r=ST.r,",
      "function mercadoDe(t){return ['BTC','ETH','SOL','ADA','XRP','DOGE','USDT','USDC'].includes(t)?'Cripto':/^[A-Z]{4}\\d{1,2}F?$/.test(t)?'B3':'EUA'}\n"
      "function stub(t){if(!A[t])A[t]={n:t,m:mercadoDe(t),k:'Ação',p:0,d:0,w:0,s:2,nd:1};return A[t]}\n"
      "const LKEY='koiward-listas';\n"
      "function salvaListas(){try{localStorage.setItem(LKEY,JSON.stringify(LISTS.filter(l=>!l.regra).map(l=>({id:l.id,itens:l.itens}))))}catch(e){}}\n"
      "ST.ativarReal=()=>{if(ST.real)return;ST.real=1;\n"
      " // tudo o que era exemplo sai: listas, zonas de compra, notas, aluguel e empréstimo fictícios\n"
      " LISTS.forEach(l=>{if(l.itens)l.itens=[];if(l.alvo)l.alvo={};if(l.ent)l.ent={}});\n"
      " try{const s=JSON.parse(localStorage.getItem(LKEY)||'null');if(s)s.forEach(x=>{const L=LISTS.find(l=>l.id===x.id);if(L&&Array.isArray(x.itens))L.itens=x.itens.filter(t=>/^[A-Z0-9]{2,10}$/.test(t))})}catch(e){}\n"
      " LISTS.forEach(l=>(l.itens||[]).forEach(stub));\n"
      " const ex=JSON.stringify(NOTAS0);for(const t in ST.notas){ST.notas[t]=(ST.notas[t]||[]).filter(n=>!ex.includes(JSON.stringify(n)))}\n"
      " for(const k in EMPR)delete EMPR[k];for(const k in ALUG)delete ALUG[k];\n"
      " for(const t in A){if(!A[t].real){A[t].nd=1}}\n"
      " ST.blocks.forEach(b=>{if(b[0]==='lista'||b[0]==='acao'||b[0]==='aloc')b[2]=1});\n"
      "};\n"
      "ST.semCotacao=()=>{if(!ST.real)return[];const s=new Set();LISTS.forEach(l=>(l.itens||[]).forEach(t=>s.add(t)));Object.keys(POS).forEach(t=>s.add(t));const r=ST.r||'';if(r.startsWith('ativo-'))s.add(r.slice(6).toUpperCase());return[...s].filter(t=>A[t]&&!A[t].real&&!A[t].pede)};\n"
      "function render(){if(ST.real)salvaListas();const r=ST.r,")
p.rep("\n if('demo' in d){", "\n if(d.verex){ST.verEx[d.verex]=!ST.verEx[d.verex];render();window.scrollTo(0,0);return}\n if('demo' in d){")
# códigos digitados viram ativos antes de entrar numa lista, num lançamento ou num alerta
p.rep("if(d.tg){const[l,t]=d.tg.split(':'),", "if(d.tg){const[l,t]=d.tg.split(':');stub(t);const ")
p.rep("if(d.open){ST.sx=d.x||'';sheet(d.open,d.t);", "if(d.open){if(d.t&&ST.real&&/^[A-Z0-9]{2,10}$/.test(d.t))stub(d.t);ST.sx=d.x||'';sheet(d.open,d.t);")

# ---------- alvos: só avisam "fora da margem" depois que a pessoa define os dela ----------
p.rep("out=Math.abs(w-al)>ST.cfg.margem;", "out=(!ST.real||ST.cfg.alvos)&&Math.abs(w-al)>ST.cfg.margem;")
p.rep("document.querySelectorAll('[data-alvo]').forEach(i=>CLS[i.dataset.alvo].alvo=num(i.value));",
      "document.querySelectorAll('[data-alvo]').forEach(i=>CLS[i.dataset.alvo].alvo=num(i.value));ST.cfg.alvos={};for(const c in CLS)ST.cfg.alvos[c]=CLS[c].alvo;save();")
p.rep("<p class=\"note\" style=\"margin-top:10px\">A marca na barra é o seu alvo. Margem de ${ST.cfg.margem} pontos, que você muda em Ajustes.</p>",
      "<p class=\"note\" style=\"margin-top:10px\">${ST.real&&!ST.cfg.alvos?'A marca na barra é um alvo padrão. Defina os seus na Carteira, em Editar alvos, para receber o aviso de margem.':`A marca na barra é o seu alvo. Margem de ${ST.cfg.margem} pontos, que você muda em Ajustes.`}</p>")
p.rep("<div class=\"alloc\">${donut(T)}<div>${allocRows(T)}</div></div></div>\n  <div class=\"surf\"><h2>Aportar sem vender</h2>",
      "<div class=\"alloc\">${donut(T)}<div>${allocRows(T)}</div></div>${ST.real&&!ST.cfg.alvos?'<p class=\"note\" style=\"margin-top:10px\">Estes são alvos padrão. Defina os seus em Editar alvos e o Koiward passa a avisar quando uma classe sair da margem.</p>':''}</div>\n  <div class=\"surf\"><h2>Aportar sem vender</h2>")
p.rep(" for(const t in A){if(!A[t].real){A[t].nd=1}}\n",
      " for(const t in A){if(!A[t].real){A[t].nd=1}}\n if(ST.cfg.alvos)for(const c in ST.cfg.alvos)if(CLS[c])CLS[c].alvo=+ST.cfg.alvos[c]||0;\n")

# ---------- detalhes vistos nas fotos ----------
p.rep("b[0]==='acao'&&alertsFired().some(a=>!ST.snoozed[a.id])?'needs':''",
      "b[0]==='acao'&&(ST.real?ST.rAv.some(a=>hojeTs(a.ts)):alertsFired().some(a=>!ST.snoozed[a.id]))?'needs':''")
p.rep("<p class=\"note\" style=\"margin-top:12px\">${ST.bias.semana?'As listas mostram a variação da semana",
      "<p class=\"note\" style=\"margin-top:12px\" ${ST.real?'hidden':''}>${ST.bias.semana?'As listas mostram a variação da semana")
p.rep('<button class="btn sm" data-share>Compartilhar</button>', "${ST.real?'':'<button class=\"btn sm\" data-share>Compartilhar</button>'}")
# o selo do topo dizia "Ao vivo" sempre; no modo real diz só o que é verdade
p.rep(":ST.state==='crise'?'Queda forte':'Ao vivo';", ":ST.state==='crise'?'Queda forte':ST.real?'Online':'Ao vivo';")

# ---------- estilo ----------
p.rep("</style>",
      ".exgate{max-width:620px;margin-top:4px}.exb{display:flex!important;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}"
      ".comeco{max-width:560px;margin-top:18px}.semhist{box-shadow:none}"
      "</style>", 1)
p.save('completo.html')
print('p29 ok')
