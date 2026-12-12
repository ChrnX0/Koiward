from lib import P
p=P('completo.html')

# ---------- estado ----------
p.rep("canais:{app:1,tg:1,push:0}};","canais:{app:1,tg:1,push:0},fuso:'sp',fixo:{},stop:10,stopon:{},tgok:0};")
p.rep("obal:{}};","obal:{},aovivo:'pc',diario:0};")
# 23. Bloco opcional do Início: tempo real e dados (desligado por padrão)
p.rep("['retro','Novembro em uma tela',0]];","['retro','Novembro em uma tela',0],['fontes','Tempo real e dados',0]];")
p.rep("if(id==='retro')",r'''if(id==='fontes'){const off=ST.state==='off',u=b3Used(),L=[['Alpaca','EUA ao vivo, 5 de 30 vagas em uso','ok'],['brapi','B3 com 30 min de atraso, '+u+' de 47 consultas hoje',u>=38?'warn':'ok'],['Coinbase','Cripto ao vivo, sem chave','ok'],['Banco Central','Dólar pela PTAX das 13h05','ok']];return `<div class="hd"><h2>Tempo real e dados</h2><a href="#dados">Ajustes</a></div>${L.map(f=>`<div class="row" style="gap:8px;padding:6px 0;align-items:baseline"><span class="hl ${off?'bad':f[2]}"></span><b style="min-width:104px">${f[0]}</b><span class="sub small">${off?'Sem contato desde 10h42':f[1]}</span></div>`).join('')}<p class="note" style="margin-top:6px">${ST.aovivo==='cel'?'O celular está com o ao vivo. Aqui aparece o último preço.':'Este computador está com o ao vivo.'}</p>`}
 if(id==='retro')''')

# 21. Offline diz quando tenta de novo
p.rep("Os preços abaixo são das 10h42.</p>`","Os preços abaixo são das 10h42. Tento de novo a cada 30 s.</p>`")

# 2. Compartilhar lista por link
p.rep('<div class="row"><button class="btn sm" data-open="cols">Colunas</button>','<div class="row"><button class="btn sm" data-share>Compartilhar</button><button class="btn sm" data-open="cols">Colunas</button>')
# 8. Preço do dia da entrada na coluna "desde que entrou"
p.rep('''desde que entrou<br><b class="${d>=0?'up':'dn'}">${pct(d)}</b></div>''','''desde que entrou<br><b class="${d>=0?'up':'dn'}">${pct(d)}</b> desde ${cur(t)}${nf(L.ent[t],L.ent[t]>=1000?0:2)}</div>''')
# 8. Ícone na nova lista
p.rep('''style="width:40px;height:40px;padding:0;justify-content:center"><span class="dot" style="background:${c};width:16px;height:16px"></span></button>`).join('')}</div></div>''',
'''style="width:40px;height:40px;padding:0;justify-content:center"><span class="dot" style="background:${c};width:16px;height:16px"></span></button>`).join('')}</div></div><div class="field"><span>Ícone</span><div class="row">${['star','bolt','pie','wallet','wave','eye'].map((n,i)=>`<button class="chip" aria-pressed="${i===0}" data-tgl="radio" data-ico="${n}" aria-label="Ícone ${i+1}" style="width:40px;height:40px;padding:0;justify-content:center">${ic(n)}</button>`).join('')}</div></div>''')

# 3 e 7. Telegram por código e fuso horário, junto aos avisos
p.rep('<div class="sw"><div><div class="t">Resumo do dia</div>',
'''<div class="sw"><div><div class="t">Telegram</div><div class="d">${c.tgok?'Conectado. Os avisos chegam por lá.':'Ainda não conectado. Leva 1 minuto, com um código de uso único.'}</div></div><button class="btn sm" data-open="tg">${c.tgok?'Conectar de novo':'Conectar Telegram'}</button></div>
 <div class="sw"><div><div class="t">Resumo do dia</div>''')
p.rep('aria-label="Horário do resumo"></div>','''aria-label="Horário do resumo"></div>
 <div class="sw"><div><div class="t">Fuso horário</div><div class="d">O resumo do dia e o silêncio seguem este fuso.</div></div><select class="inp" data-cfg="fuso" style="width:auto;min-height:38px;padding:6px 10px;font-size:16px" aria-label="Fuso horário">${FUSOS.map(f=>`<option value="${f[0]}" ${(c.fuso||'sp')===f[0]?'selected':''}>${f[1]}</option>`).join('')}</select></div>''')

# 4. Verificação contra robôs no login
p.rep('Cada pessoa usa as próprias chaves.</p></div>`}','Cada pessoa usa as próprias chaves.</p><p class="note" style="margin-top:8px">No primeiro acesso, uma verificação invisível contra robôs roda sozinha. Você não precisa clicar em nada.</p></div>`}')

# 5. Apagar conta
p.rep('<button class="btn sm" data-logout>Sair</button></div></section>','<button class="btn sm" data-logout>Sair</button></div><div class="sw"><div><div class="t">Apagar conta</div><div class="d">Apaga o perfil, os dados e as chaves das fontes. Não tem volta.</div></div><button class="btn sm" data-open="apagar" style="color:var(--dn);border-color:var(--dn)">Apagar conta</button></div></section>')

# 22. Planos
p.rep('''data-imp="${k}">${l}</button>`).join('')}</div></section>''','''data-imp="${k}">${l}</button>`).join('')}</div></section>
 <section class="set"><h2>Plano</h2><div class="sw"><div><div class="t">Grátis <span class="tag live">seu plano</span></div><div class="d">Todo o app. Alertas conferidos no servidor a cada 15 min.</div></div><b>R$ 0</b></div><div class="sw"><div><div class="t">Minuto</div><div class="d">Alertas conferidos a cada 1 min. R$ 1,99 por mês na Play ou R$ 19,90 por ano no Pix.</div></div><button class="btn sm" data-plano="Minuto">Assinar Minuto</button></div><div class="sw"><div><div class="t">WhatsApp</div><div class="d">Pacote de 100 mensagens, a partir de R$ 4,39 no Pix.</div></div><button class="btn sm" data-plano="WhatsApp">Comprar pacote</button></div><p class="note" style="padding:0 0 14px">Proposta. Nada é cobrado no protótipo.</p></section>''')

# 1. Ao vivo em um aparelho por vez
p.rep('<p class="note" style="padding:0 0 14px">Verde: respondendo.','''<div class="sw"><div><div class="t">Tempo real em um aparelho por vez</div><div class="d">${ST.aovivo==='cel'?'O celular está com o ao vivo. Neste computador aparece o último preço.':'Este computador está com o ao vivo. No celular aparece o último preço.'}</div></div><button class="btn sm" data-aovivo>${ST.aovivo==='cel'?'Trazer para este computador':'Passar para o celular'}</button></div><p class="note" style="padding:0 0 14px">Verde: respondendo.''')

# 9. Ordem das vagas
p.rep('5 de 30 em uso. Em amarelo, uma promovida sozinha por estar perto de um gatilho.','5 de 30 em uso. Em amarelo, uma promovida sozinha por estar perto de um gatilho. Ordem padrão: carteira, depois favoritas, depois o resto. Quando faltam vagas, o mais parado perde a vaga. Quem tem vaga fixa, ligada na ficha do ativo, nunca sai.')

# 6. Painel do dono
p.rep('<p class="note">Zera às 21h de Brasília.</p></div>','''<p class="note">Zera às 21h de Brasília.</p></div>
 <div class="sw" style="display:block"><div class="row between"><div class="t">Painel do dono</div><span class="tag sig">só você vê</span></div><div class="kv" style="margin-top:12px"><div><span>Pessoas ativas</span><strong>23 de 60</strong></div><div><span>Intervalo dos alertas agora</span><strong>1 min</strong></div><div><span>Fila de espera</span><strong>0</strong></div><div><span>Cota da Cloudflare usada</span><strong>85%, tempo ligado</strong></div></div><p class="note" style="margin-top:10px">60 pessoas cabem na cota grátis. Com mais gente, o intervalo dos alertas sobe sozinho até os 15 min que o plano Grátis promete, e quem passar disso espera na fila.</p></div>''')

# 9. Manter ao vivo (vaga fixa) na ficha, só EUA
p.rep("'Ocupa uma das 30 vagas de tempo real da Alpaca.'}</p></div></div>",
"""'Ocupa uma das 30 vagas de tempo real da Alpaca.'}</p>${a.m==='EUA'?`<div class="sw" style="border:0;padding:10px 0 0"><div><div class="t">Manter ao vivo</div><div class="d">Vaga fixa: ${t} não perde a vaga para outro ativo.</div></div><input type="checkbox" class="tog" data-fixo="${t}" ${(ST.cfg.fixo||{})[t]?'checked':''} aria-label="Manter ${t} ao vivo"></div>`:''}</div></div>""")

# 10. Zona de compra: em partes, máxima de 52 semanas e validade
p.rep('passa a olhar ${t} ao vivo.</p></div></div></div>','passa a olhar ${t} ao vivo.</p>${zonaExtra(t)}</div></div></div>')
# 11. Desdobramento e grupamento
p.rep('aria-label="Ignorar ${t} nos totais"></div><details style="margin-top:14px">','aria-label="Ignorar ${t} nos totais"></div><button class="btn sm" data-open="desd" data-t="${t}" style="margin-top:8px">Desdobramento ou grupamento</button><details style="margin-top:14px">')
# 14. Avisos pelo preço médio
p.rep('O preço médio não muda a resposta.</p></details></div>`}','O preço médio não muda a resposta.</p></details></div>${pmCard(t)}`}')

# 12. Proventos: projeção e lançar
p.rep('<div class="hd"><h2>Recebido por mês</h2><span class="sub small">últimos 12 meses</span></div>','<div class="hd wrap"><h2>Recebido por mês</h2><div class="row"><span class="sub small">últimos 12 meses</span><button class="btn sm" data-open="lprov">${ic(\'plus\')}Lançar provento</button></div></div>')
p.rep('<div class="surf" style="margin-top:14px"><div class="hd"><h2>Agenda</h2>','${projProv()}<div class="surf" style="margin-top:14px"><div class="hd"><h2>Agenda</h2>')
# 13. Peso alvo
p.rep('<div class="grid"><div class="surf"><div class="hd"><h2>Peso de cada classe</h2></div>','<div class="grid"><div class="surf"><div class="hd"><h2>Peso de cada classe</h2><button class="btn sm" data-open="alvos">Editar alvos</button></div>')
# 15. Open Finance
p.rep('Usar o da B3</button></div></div></div>`}','Usar o da B3</button></div></div></div><div class="surf" style="margin-top:14px"><div class="hd"><h2>Conferir pelo Open Finance</h2><span class="tag delay">opcional</span></div><p class="sub small" style="margin:6px 0 12px">A corretora manda as suas posições direto para cá. É só leitura: o ${BRAND} não compra, não vende e não move dinheiro. Você desconecta quando quiser.</p><button class="btn sm" data-of>Conectar corretora</button></div>`}')
# 18. Simulador "e se"
p.rep('As vendas de 2026 custaram esse valor até agora.</p></div></div>`;','As vendas de 2026 custaram esse valor até agora.</p></div></div>${simCard()}`;')
# 17. Diário de decisão
p.rep("\n if(ST.atab==='reg'){","\n if(ST.atab==='disp'&&ST.state!=='empty')h+=diarioCard();\n if(ST.atab==='reg'){")
# 19. Alerta de câmbio
p.rep("['Classe sair do peso alvo','No resumo do dia',1,0]]","['Classe sair do peso alvo','No resumo do dia',1,0],['Dólar abaixo de R$ 5,20','Telegram. Motivo: para a mudança',1,0]]")
p.rep('<label class="field"><span>Ativo</span><input id="alt" value="${tk}" autocomplete="off"></label>','<label class="field"><span>Ativo, ou USD para o dólar</span><input id="alt" value="${tk}" autocomplete="off"></label><div class="chips" style="margin:-4px 0 12px"><button class="chip" data-aldol>Vigiar o dólar</button></div>')
p.rep('<div class="preview" id="alp"></div>','<label class="field"><span>Motivo, opcional</span><input id="alm" placeholder="Ex.: para a mudança" autocomplete="off"></label><div class="preview" id="alp"></div>')
p.rep("if(!A[t]){$('#alp').innerHTML",r"""const mo=$('#alm')&&$('#alm').value.trim()?'<div class="note" style="margin-top:4px">Motivo: '+$('#alm').value.trim().replace(/</g,'&lt;')+'.</div>':'';if(isUSD(t)){$('#alvw').hidden=false;$('#alvl').textContent='Cotação, em reais';$('#alp').innerHTML=k==='abaixo'||k==='acima'?`<b>Vou avisar quando o dólar ficar ${k} de R$ ${v}.</b><div class="note" style="margin-top:4px">Hoje está em R$ ${nf(FX)}, pela PTAX do Banco Central.</div>${mo}`:'<span class="sub">Para o dólar, escolha ficar abaixo ou acima de um valor.</span>';return}
 if(!A[t]){$('#alp').innerHTML""")
p.rep("' A B3 chega com 30 min de atraso, então o aviso também.':''}</div>`}","' A B3 chega com 30 min de atraso, então o aviso também.':''}</div>${mo}`}")
p.rep("function alDefault(k,t){if(!A[t])return '';","function alDefault(k,t){if(isUSD(t))return {abaixo:'5,20',acima:nf(FX*1.04)}[k]||'';if(!A[t])return '';")
p.rep("['alt','alv'].includes(t.id)","['alt','alv','alm'].includes(t.id)")

# 16. Aviso de prejuízo acumulado na venda
p.rep('''<div class="sub small">Resultado ${res>=0?'+':'−'}${c}${nf(Math.abs(res))}</div>''','''<div class="sub small">Resultado ${res>=0?'+':'−'}${c}${nf(Math.abs(res))}</div>${b3&&res>0?prejTxt(vv,res):''}''')

# 20. Ctrl+K entende texto livre
p.rep("function cmdRes(q){q=q.trim().toUpperCase();","function cmdRes(q){const pre=cmdNL(q.trim());q=q.trim().toUpperCase();")
p.rep("$('#cr').innerHTML=h||","$('#cr').innerHTML=(pre+h)||")
p.rep('<input id="cq" placeholder="PETR4, nova lista, lançar…" autocomplete="off"></label>','<input id="cq" placeholder="PETR4, nova lista, lançar…" autocomplete="off"></label><p class="note" style="margin:-4px 0 8px">Também entende "comprei 10 PETR4 a 38,20", "abrir lista Favoritas" e "adicionar VALE3 à lista Acompanhando".</p>')

# ---------- funções novas ----------
p.rep('// ---------- folhas ----------',r'''// ---------- p19: o que faltava ----------
const PREJ=500,isUSD=t=>['USD','DÓLAR','DOLAR'].includes(t);
const FUSOS=[['sp','São Paulo (UTC−3)'],['mao','Manaus (UTC−4)'],['rb','Rio Branco (UTC−5)'],['mia','Miami (UTC−5)']];
const TOL={VOO:[20,3],AAPL:[10,3],PETR4:[10,2],ITUB4:[10,2]};
const max52=t=>A[t].p*(1+A[t].s*8/100);
const relTxt=(t,n)=>`${n}% abaixo da máxima de 52 semanas, que foi ${cur(t)}${nf(max52(t))}. Hoje, ${cur(t)}${nf(max52(t)*(1-n/100))}.`;
function zonaExtra(t){const a=A[t],z=LISTS[2].alvo[t],hi=z?z[1]:a.p*.95,lv=[[hi,40],[hi*.95,30],[hi*.9,30]];
 return `<div class="sw" style="padding:10px 0"><div><div class="t">Comprar em partes</div><div class="d">Divide a compra em 3 níveis de preço.</div></div><input type="checkbox" class="tog" data-partes aria-label="Comprar em partes"></div>
 <div id="partes" hidden>${lv.map((l,i)=>`<div class="two"><label class="field"><span>${i+1}ª parte, preço</span><input inputmode="decimal" value="${nf(l[0])}"></label><label class="field"><span>% do valor</span><input inputmode="numeric" value="${l[1]}"></label></div>`).join('')}<p class="note" style="margin-bottom:6px">Cada nível tem o próprio aviso. As partes somam 100% do que você quer investir.</p></div>
 <div class="sw" style="padding:10px 0"><div><div class="t">Alvo pela máxima de 52 semanas</div><div class="d" id="relx">${relTxt(t,20)}</div></div><input type="checkbox" class="tog" data-relon aria-label="Usar alvo pela máxima de 52 semanas"></div>
 <div id="relw" hidden><label class="field"><span>Abaixo da máxima</span><select data-rel="${t}">${[10,15,20,25,30].map(n=>`<option value="${n}" ${n===20?'selected':''}>${n}%</option>`).join('')}</select></label></div>
 <label class="field" style="margin:6px 0 0"><span>Validade do alvo</span><select data-val>${['Sem validade','30 dias','90 dias','Até 31/12'].map(o=>`<option>${o}</option>`).join('')}</select></label>`}
const pico=t=>Math.max(POS[t][1],A[t].p)*(1+A[t].s/10);
const stopTxt=(t,n)=>`Avisa se ${t} cair ${n}% do maior preço desde a compra. Hoje, em ${cur(t)}${nf(pico(t)*(1-n/100))}. Só avisa, não vende nada.`;
function pmCard(t){const a=A[t],pos=POS[t],pm=pos[1],c=cur(t),pk=pico(t),f=toBRL(t),stp=ST.cfg.stop||10;
 return `<div class="surf"><h2>Avisos pelo preço médio</h2>
 <div class="field" style="margin-top:12px"><span>Avisar em escada, abaixo do seu preço médio</span><div class="chips w">${[10,15,20].map(n=>`<button class="chip" data-tgl data-esc="${n}" aria-pressed="${n!==20}">−${n}%, <span class="money">${c}${nf(pm*(1-n/100))}</span></button>`).join('')}</div></div>
 <div class="preview"><b>Queda desde o pico da posição</b><div class="sub small" style="margin-top:2px">O pico foi ${c}${nf(pk)}, em 14/03, quando a posição valia <span class="money">${brl(pos[0]*pk*f)}</span>. Hoje está <b class="dn">${pct((a.p/pk-1)*100)}</b> abaixo, <span class="money">${brl(pos[0]*(pk-a.p)*f)}</span> a menos.</div></div>
 <div class="sw" style="border:0;padding:4px 0 0"><div><div class="t">Stop móvel de aviso</div><div class="d" id="stopx">${stopTxt(t,stp)}</div></div><input type="checkbox" class="tog" data-stopon="${t}" ${(ST.cfg.stopon||{})[t]?'checked':''} aria-label="Stop móvel de aviso para ${t}"></div>
 <label class="note row" style="gap:8px;margin-top:8px">Distância do maior preço<select class="inp" data-stop="${t}" style="width:auto;min-height:34px;padding:4px 8px;font-size:16px">${[5,8,10,15,20].map(n=>`<option value="${n}" ${n===stp?'selected':''}>${n}%</option>`).join('')}</select></label></div>`}
function dgPrev(){const b=$('#dgp');if(!b)return;const t=b.dataset.t,pos=POS[t],x=num($('#dg1').value),y=num($('#dg2').value),c=cur(t);if(!x||!y||!pos){b.innerHTML='<span class="sub">Diga quantas ações viram quantas.</span>';return}
 const f=y/x,nq=Math.round(pos[0]*f*1e6)/1e6,fr=nq%1>1e-4;b.innerHTML=`<b>${x} para ${y}: cada ação vira ${nf(f,f%1?2:0)}</b><div class="sub small" style="margin-top:2px">Hoje: <span class="money">${nf(pos[0],0)} a ${c}${nf(pos[1])}</span>. Depois: <span class="money">${nf(Math.floor(nq),0)} a ${c}${nf(pos[1]/f)}</span>. O valor investido não muda.</div>${fr?'<div class="note" style="margin-top:6px">Sobra fração de ação. A B3 vende as frações em leilão e paga em dinheiro.</div>':''}`}
function pvPrev(){const b=$('#pvp');if(!b)return;const t=($('#pvt').value||'').toUpperCase(),v=num($('#pvv').value),jcp=(($('[data-pvk][aria-pressed="true"]')||{dataset:{}}).dataset.pvk)==='jcp',pos=POS[t];if(!A[t]||!v){b.innerHTML='<span class="sub">Diga o ativo e o valor por ação.</span>';return}
 const q=pos&&pos[0]>0?pos[0]:0,c=cur(t),eua=A[t].m!=='B3';if(!q){b.innerHTML=`<span class="sub">Você não tem ${t} na carteira.</span>`;return}const br=q*v,liq=jcp?br*.85:eua?br*.7:br;
 b.innerHTML=`<b>${jcp?'JCP':'Dividendo'} de <span class="money">${c}${nf(liq)}</span>${jcp||eua?' líquido':''}</b><div class="sub small" style="margin-top:2px"><span class="money">${nf(q,q<1?2:0)} × ${c}${nf(v)}</span>. ${jcp?'O JCP tem 15% de imposto retido na fonte.':eua?'Dividendo dos EUA tem 30% retido lá.':'Dividendo de empresa brasileira é isento hoje.'}</div>`}
function pesoAt(t){const T=totals(),x=T.r.find(r=>r.t===t);return x?x.v/T.v*100:0}
const tolTxt=(t,a,b)=>`Avisa abaixo de ${nf(a-b,0)}% ou acima de ${nf(a+b,0)}%. Hoje, ${nf(pesoAt(t),0)}%.`;
function alvSum(){const s=[...document.querySelectorAll('[data-alvo]')].reduce((a,i)=>a+(num(i.value)||0),0),e=$('#alsum');if(e){e.textContent=s===100?'Soma: 100%.':'Soma: '+nf(s,0)+'%. Precisa dar 100%.';e.className=s===100?'note':'dn small'}return s}
function projProv(){const m=[120,60,245,80,50,210,135,60,260,90,70,330],mx=Math.max(...m),tot=m.reduce((a,b)=>a+b,0),ms=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
 return `<div class="surf" style="margin-top:14px"><div class="hd"><h2>Próximos 12 meses</h2><span class="sub small">projeção, 2027</span></div><div class="row" style="align-items:baseline;gap:10px;margin-bottom:14px"><span class="mid money">${brl(tot)}</span><span class="sub small">se as empresas pagarem como no último ano</span></div><div style="display:grid;grid-template-columns:repeat(12,1fr);gap:6px;align-items:end;height:120px">${m.map((v,i)=>`<div title="${ms[i]} de 2027" style="height:${v/mx*100}%;background:var(--c2);border-radius:6px 6px 2px 2px"></div>`).join('')}</div><div style="display:grid;grid-template-columns:repeat(12,1fr);gap:6px;margin-top:6px" class="note">${m.map((v,i)=>`<span style="text-align:center">${ms[i][0]}<br><span class="money">${v}</span></span>`).join('')}</div><p class="note" style="margin-top:8px">Valores em reais. Estimativa pelos proventos dos últimos 12 meses e pelas datas já anunciadas. Empresas mudam o que pagam.</p></div>`}
function simVals(fx,ib){const T=totals(),v=T.v+T.byc['Ações BR']*ib/100+T.usd*(fx/FX-1);return[v,v-T.v]}
function simCard(){const[v]=simVals(FX,0);return `<div class="surf" style="margin-top:14px"><div class="hd"><h2>E se o dólar e a bolsa mudassem?</h2><span class="sub small">simulação</span></div><div class="two"><div><div class="row between small"><span>Dólar</span><b id="sfx">R$ ${nf(FX)}</b></div><input type="range" min="4.5" max="7" step="0.01" value="${FX}" data-sim="fx" aria-label="Dólar em reais" style="width:100%;margin-top:8px"></div><div><div class="row between small"><span>Ibovespa</span><b id="sib">0%</b></div><input type="range" min="-30" max="30" step="1" value="0" data-sim="ib" aria-label="Variação do Ibovespa" style="width:100%;margin-top:8px"></div></div><div class="kv" style="margin-top:14px"><div><span>Patrimônio</span><strong class="money" id="simv">${brl(v)}</strong></div><div><span>Diferença</span><strong class="money" id="simd">${brl(0)}</strong></div></div><p class="note" style="margin-top:10px">Conta simples: as ações da B3 andam junto com o Ibovespa, e tudo o que está em dólar, cripto incluída, muda só pelo câmbio. O caixa fica igual.</p></div>`}
function diarioCard(){if(ST.diario)return '';const t='ITUB4',p0=31.2,d=(A[t].p/p0-1)*100;return `<div class="surf" style="margin-top:14px"><div class="hd"><h2>Diário de decisão</h2><span class="tag sig">90 dias</span></div><p>Faz 90 dias que você escreveu por que tem ${t}: "Caixa forte e dividendos." Desde então, <b class="${d>=0?'up':'dn'}">${pct(d)}</b>. Ainda vale?</p><div class="row wrap" style="margin-top:12px;gap:8px"><button class="btn sm pri" data-diario="vale">Ainda vale</button><button class="btn sm" data-diario="mudou">Mudou</button></div></div>`}
function prejTxt(vv,res){if(14300+vv<=20000)return `<div class="note" style="margin-top:6px">Seu prejuízo acumulado, de <span class="money">${brl(PREJ)}</span>, fica guardado: em mês isento, a venda não usa prejuízo.</div>`;const u=Math.min(PREJ,1150+res);return `<div class="preview" style="margin:8px 0 0">Esta venda usa <b class="money">${brl(u)}</b> do seu prejuízo acumulado.${u<PREJ?` Sobram <span class="money">${brl(PREJ-u)}</span> para os próximos meses.`:' Não sobra prejuízo para os próximos meses.'}</div>`}
function cmdNL(raw){if(!raw)return '';const esc=s=>s.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;'),row=(at,tx)=>`<button class="it" ${at} style="grid-template-columns:auto minmax(0,1fr)"><span class="av s" style="--h:220">${ic('bolt')}</span><span>${tx}</span></button>`;
 const p=parseNL(raw);if(p&&A[p.t])return row(`data-open="lanc" data-t="${p.t}" data-nl="${esc(raw)}"`,`Lançar ${p.v?'venda':'compra'} de ${p.q} ${p.t}${p.p?' a '+p.p:''}`);
 const fl=n=>{n=n.trim().toLowerCase();return LISTS.find(l=>l.nome.toLowerCase().startsWith(n))||LISTS.find(l=>l.nome.toLowerCase().includes(n))};
 let m=raw.match(/^abrir\s+(?:a\s+)?lista\s+(.+)$/i);if(m){const L=fl(m[1]);return L?row(`data-golst="${L.id}"`,`Abrir a lista ${L.nome}`):'<p class="sub">Nenhuma lista com esse nome.</p>'}
 m=raw.match(/^adicionar\s+([a-z0-9]+)\s+(?:à|a|na|em)\s+(?:lista\s+)?(.+)$/i);if(m){const t=m[1].toUpperCase(),L=fl(m[2]);if(!A[t])return `<p class="sub">Não achei ${esc(t)}.</p>`;if(!L||L.regra)return '<p class="sub">Nenhuma lista com esse nome que aceite ativos.</p>';return row(`data-addl="${L.id}:${t}"`,`Adicionar ${t} à lista ${L.nome}`)}
 return ''}
// ---------- folhas ----------''')

# ---------- folhas novas ----------
p.rep("if(k==='cmd')h=",r'''if(k==='tg')h=`<div class="hd"><h2 id="sht">Conectar Telegram</h2>${close}</div><ol class="steps"><li>No Telegram, procure o robô do ${BRAND} e toque em Começar.</li><li>Mande para ele o código abaixo.</li><li>Volte aqui e toque em Já mandei.</li></ol><div class="preview" style="text-align:center"><div class="note">Seu código</div><div class="mid" style="letter-spacing:.06em;margin:4px 0">TW-4821</div><div class="note">Vale por 10 min e só uma vez. Ninguém do ${BRAND} pede este código.</div></div><button class="btn pri wide" data-tgok>Já mandei</button>`;
 if(k==='apagar')h=`<div class="hd"><h2 id="sht">Apagar sua conta?</h2>${close}</div><p class="sub" style="margin-bottom:10px">Some tudo o que está no seu perfil: listas, carteira e lançamentos, notas, alertas e as chaves das fontes. Não tem volta.</p><p class="note" style="margin-bottom:14px">Se quiser guardar uma cópia, use Exportar tudo antes.</p><div class="two"><button class="btn" data-apagar style="background:var(--dn);color:var(--bg);border-color:var(--dn)">Apagar conta</button><button class="btn" data-close>Cancelar</button></div>`;
 if(k==='desd'&&t)h=`<div class="hd"><h2 id="sht">Desdobramento ou grupamento de ${t}</h2>${close}</div><div class="seg" role="group" aria-label="Tipo de evento" style="margin-bottom:14px"><button aria-pressed="true" data-dg="d">Desdobramento</button><button aria-pressed="false" data-dg="g">Grupamento</button></div><div class="two"><label class="field"><span>Cada</span><input id="dg1" inputmode="numeric" value="1"></label><label class="field"><span>Vira</span><input id="dg2" inputmode="numeric" value="2"></label><label class="field"><span>Data com</span><input type="date" value="${today()}"></label></div><div class="preview" id="dgp" data-t="${t}"></div><button class="btn pri wide" data-saved="Evento lançado">Lançar o evento</button>`;
 if(k==='lprov')h=`<div class="hd"><h2 id="sht">Lançar provento</h2>${close}</div><div class="two"><label class="field"><span>Ativo</span><input id="pvt" value="${t||'ITUB4'}" autocomplete="off"></label><label class="field"><span>Data do pagamento</span><input type="date" value="${today()}"></label></div><div class="field"><span>Tipo</span><div class="seg" role="group" aria-label="Tipo de provento"><button aria-pressed="true" data-pvk="div">Dividendo</button><button aria-pressed="false" data-pvk="jcp">JCP</button></div></div><label class="field"><span>Valor por ação</span><input id="pvv" inputmode="decimal" value="0,20"></label><div class="preview" id="pvp"></div><button class="btn pri wide" data-saved="Provento lançado">Lançar provento</button>`;
 if(k==='alvos'){const T=totals();h=`<div class="hd"><h2 id="sht">Peso alvo</h2>${close}</div><div class="lbl" style="margin-bottom:8px">Por classe, em %</div><div class="two">${Object.keys(CLS).map(c=>`<label class="field"><span>${c}, hoje ${nf(Math.max(0,T.byc[c])/T.v*100,0)}%</span><input inputmode="numeric" data-alvo="${c}" value="${CLS[c].alvo}"></label>`).join('')}</div><p id="alsum" class="note"></p><div class="lbl" style="margin:16px 0 4px">Por ativo, com faixa de tolerância</div>${Object.keys(TOL).map(a=>`<div class="sw"><div><div class="t">${a}</div><div class="d" data-tolx="${a}">${tolTxt(a,...TOL[a])}</div></div><div class="row" style="gap:6px;flex:none"><input class="inp" inputmode="numeric" data-tola="${a}" value="${TOL[a][0]}" aria-label="Alvo de ${a} em %" style="width:60px;min-height:38px;padding:6px 8px"><span class="sub">±</span><input class="inp" inputmode="numeric" data-tolb="${a}" value="${TOL[a][1]}" aria-label="Tolerância de ${a} em pontos" style="width:52px;min-height:38px;padding:6px 8px"></div></div>`).join('')}<button class="btn pri wide" data-alvsave style="margin-top:14px">Salvar alvos</button>`}
 if(k==='cmd')h=''')
p.rep("if(k==='newalert')alPrev()}","if(k==='newalert')alPrev();if(k==='desd')dgPrev();if(k==='lprov')pvPrev();if(k==='alvos')alvSum()}")

# ---------- cliques ----------
p.rep("if(d.open){ST.sx=d.x||'';sheet(d.open,d.t);return}",r"""if(d.open){ST.sx=d.x||'';sheet(d.open,d.t);if(d.nl&&$('#nl')){$('#nl').value=d.nl;$('#nl').dispatchEvent(new Event('input',{bubbles:true}))}return}
 if(d.golst){ST.lst=d.golst;closeSheet();if(location.hash==='#listas')render();else location.hash='listas';return}
 if(d.addl){const[l,tk]=d.addl.split(':'),L=LISTS.find(x=>x.id===l);closeSheet();if(L.itens.includes(tk)){toast(`${tk} já está em ${L.nome}`);return}L.itens.push(tk);if(L.ent)L.ent[tk]=A[tk].p;render();toast(`${tk} entrou em ${L.nome}`,()=>{const j=L.itens.indexOf(tk);if(j>=0)L.itens.splice(j,1);render()});return}
 if('aovivo' in d){ST.aovivo=ST.aovivo==='cel'?'pc':'cel';render();toast(ST.aovivo==='cel'?'O ao vivo passou para o celular. Aqui fica o último preço.':'O ao vivo voltou para este computador.');return}
 if('share' in d){toast('Link copiado. Quem abrir vê só os ativos, sem quantidades nem valores.');return}
 if('tgok' in d){ST.cfg.tgok=1;ST.cfg.canais.tg=1;save();closeSheet();render();toast('Telegram conectado. Os avisos já chegam por lá.');return}
 if('apagar' in d){closeSheet();toast('Conta apagada. No protótipo nada é apagado de verdade.');return}
 if(d.plano){toast('Proposta. Nada é cobrado no protótipo.');return}
 if('of' in d){toast(`No protótipo não conecta. Na versão real, você autoriza no app da corretora e o ${BRAND} só lê as posições.`);return}
 if(d.dg){el.parentElement.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b===el));$('#dg1').value=d.dg==='d'?'1':'10';$('#dg2').value=d.dg==='d'?'2':'1';dgPrev();return}
 if(d.pvk){el.parentElement.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b===el));pvPrev();return}
 if('alvsave' in d){if(alvSum()!==100){toast('A soma dos alvos por classe precisa dar 100%.');return}document.querySelectorAll('[data-alvo]').forEach(i=>CLS[i.dataset.alvo].alvo=num(i.value));Object.keys(TOL).forEach(k=>TOL[k]=[num($(`[data-tola="${k}"]`).value)||0,num($(`[data-tolb="${k}"]`).value)||0]);closeSheet();render();toast('Alvos salvos.');return}
 if(d.diario){ST.diario=1;if(d.diario==='vale'){render();toast('Anotado. A razão volta para você em mais 90 dias.',()=>{ST.diario=0;render()})}else{location.hash='ativo-itub4';toast('Escreva o que mudou em Por que acompanho.')}return}
 if('aldol' in d){$('#alt').value='USD';$('#alv').value='5,20';$('#alm').value='para a mudança';$('#alk').querySelectorAll('.chip').forEach(c=>c.setAttribute('aria-pressed',c.dataset.alk==='abaixo'));alPrev();return}""")

# ---------- digitação ----------
p.rep("if(t.id==='cq')cmdRes(t.value);",r"""if(t.id==='cq')cmdRes(t.value);
 if(t.dataset.sim){const fx=+$('[data-sim="fx"]').value,ib=+$('[data-sim="ib"]').value,[v,dd]=simVals(fx,ib),e=$('#simd');$('#sfx').textContent='R$ '+nf(fx);$('#sib').textContent=(ib>0?'+':ib<0?'−':'')+Math.abs(ib)+'%';$('#simv').textContent=brl(v);e.textContent=(dd>=0.005?'+':'')+brl(dd);e.className='money '+(dd>=0.005?'up':dd<=-0.005?'dn':'')}
 if(['dg1','dg2'].includes(t.id))dgPrev();
 if(['pvt','pvv'].includes(t.id))pvPrev();
 if(t.dataset.alvo!==undefined)alvSum();
 if(t.dataset.tola||t.dataset.tolb){const k=t.dataset.tola||t.dataset.tolb;document.querySelector(`[data-tolx="${k}"]`).textContent=tolTxt(k,num($(`[data-tola="${k}"]`).value)||0,num($(`[data-tolb="${k}"]`).value)||0)}""")

# ---------- mudanças ----------
p.rep("if(t.dataset.cfg==='risco'){ST.cfg.risco=+t.value;save();render()}",r"""if(t.dataset.cfg==='risco'){ST.cfg.risco=+t.value;save();render()}
 if(t.dataset.cfg==='fuso'){ST.cfg.fuso=t.value;save();toast('Fuso: '+FUSOS.find(f=>f[0]===t.value)[1]+'. O resumo segue esse horário.')}
 if(t.dataset.fixo){const k=t.dataset.fixo;ST.cfg.fixo=ST.cfg.fixo||{};ST.cfg.fixo[k]=t.checked?1:0;save();toast(t.checked?k+' ficou com vaga fixa de tempo real':k+' voltou para a ordem padrão das vagas')}
 if(t.dataset.partes!==undefined)$('#partes').hidden=!t.checked;
 if(t.dataset.relon!==undefined)$('#relw').hidden=!t.checked;
 if(t.dataset.rel)$('#relx').textContent=relTxt(t.dataset.rel,+t.value);
 if(t.dataset.val!==undefined)toast('Validade do alvo: '+t.value.toLowerCase()+'.');
 if(t.dataset.stopon){const k=t.dataset.stopon;ST.cfg.stopon=ST.cfg.stopon||{};ST.cfg.stopon[k]=t.checked?1:0;save();toast(t.checked?'Stop móvel de aviso ligado. Só avisa, não vende.':'Stop móvel de aviso desligado')}
 if(t.dataset.stop){ST.cfg.stop=+t.value;save();$('#stopx').textContent=stopTxt(t.dataset.stop,+t.value)}""")

p.save('completo.html');print('ok p19')
