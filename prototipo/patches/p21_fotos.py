from lib import P
p=P('completo.html')
# Ajustes vistos nas fotos reais do Dell (390 e 1280 px).
# Social: colunas sem buracos
p.rep("<div class=\"grid g3\"><div class=\"surf\"><div class=\"row\" style=\"gap:14px\">${pav('Paulo Eduardo','')}","<div class=\"grid g2\" style=\"align-items:start\"><div class=\"surf\"><div class=\"row\" style=\"gap:14px\">${pav('Paulo Eduardo','')}")
p.rep("<div class=\"surf\" style=\"grid-column:span 2\"><div class=\"hd\"><h2>Sua linha do tempo</h2>","<div class=\"surf\"><div class=\"hd\"><h2>Sua linha do tempo</h2>")
p.rep("<div class=\"grid g3\"><div class=\"surf\"><div class=\"hd\"><h2>${C.nome}</h2>","<div class=\"grid g3\" style=\"align-items:start\"><div class=\"surf\"><div class=\"hd\"><h2>${C.nome}</h2>")
p.rep("</div><p class=\"note\" style=\"margin-top:8px\">A ordem é por nome. Não há ranking de quem ganhou mais.</p></div>\n  <div class=\"surf\"><div class=\"hd\"><h2>Do círculo</h2>","</div><p class=\"note\" style=\"margin-top:8px\">A ordem é por nome. Não há ranking de quem ganhou mais.</p></div>\n  <div class=\"surf\" style=\"grid-row:span 2\"><div class=\"hd\"><h2>Do círculo</h2>")
p.rep("<div class=\"grid g3\"><div class=\"surf\" style=\"grid-column:span 2\"><div class=\"hd\"><h2>Seus palpites</h2>","<div class=\"grid g3\" style=\"align-items:start\"><div class=\"surf\"><div class=\"hd\"><h2>Seus palpites</h2>")
p.rep("<div class=\"grid g3\">${GURUS.map","<div class=\"grid\" style=\"grid-template-columns:repeat(auto-fill,minmax(260px,1fr));align-items:start\">${GURUS.map")
p.rep("<div class=\"grid g3\"><div class=\"surf\"><div class=\"hd\"><h2>Grupos</h2>","<div class=\"grid g3\" style=\"align-items:start\"><div class=\"surf\"><div class=\"hd\"><h2>Grupos</h2>")
p.rep("<div class=\"surf\"><h2>Desafio de dezembro</h2>","<div class=\"surf\" style=\"grid-row:span 2\"><h2>Desafio de dezembro</h2>")
p.rep("<div class=\"nm\">até ${x.ate}","<div class=\"note\">até ${x.ate}")
p.rep("<div class=\"nm\">${g.m} pessoas","<div class=\"note\">${g.m} pessoas")
p.rep("margin:14px 0 8px}.calib div","margin:14px 0 30px}.calib div")
# Palpite coletivo: a média só aparece depois do seu
p.rep("<span class=\"sub small\">O grupo diz, em média</span><b>${S.col}%</b></div><div class=\"bar\" style=\"margin:8px 0 12px\"><i style=\"width:${S.col}%\"></i></div>",
 "${S.colok?`<span class=\"sub small\">O grupo diz, em média</span><b>${S.col}%</b></div><div class=\"bar\" style=\"margin:8px 0 12px\"><i style=\"width:${S.col}%\"></i></div>`:`<span class=\"sub small\">A média do grupo aparece depois do seu palpite</span><b>?</b></div><div style=\"height:12px\"></div>`}")
p.rep("ST.so.col=Math.round((ST.so.col*31+v)/32);","if(!ST.so.colok){ST.so.col=Math.round((ST.so.col*31+v)/32);ST.so.colok=1}")
# Ficha: máxima de 52 semanas, pico e stop saem da mesma série do gráfico
p.rep("const max52=t=>A[t].p*(1+A[t].s*8/100);","const ser260=t=>{const a=A[t],r=series(t.length*97+(a.p|0),a.w/9000,a.s/70,260);return r.map(v=>v/r.at(-1)*a.p)};const max52=t=>Math.max(...ser260(t));")
p.rep("const pico=t=>Math.max(POS[t][1],A[t].p)*(1+A[t].s/10);","const pico=t=>{const n=Math.max(2,Math.min(260,Math.round((HOLD[t]||180)*252/365)));return Math.max(...ser260(t).slice(-n))};")
p.rep("const stopTxt=(t,n)=>`Avisa se ${t} cair ${n}% do maior preço desde a compra. Hoje, em ${cur(t)}${nf(pico(t)*(1-n/100))}. Só avisa, não vende nada.`;",
 "const stopTxt=(t,n)=>{const lv=pico(t)*(1-n/100);return A[t].p<lv?`Com ${n}%, a marca seria ${cur(t)}${nf(lv)}, e ${t} já está abaixo dela, em ${cur(t)}${nf(A[t].p)}. Ligar agora avisa uma vez e depois segue o novo maior preço. Só avisa, não vende nada.`:`Avisa se ${t} cair ${n}% do maior preço desde a compra, hoje em ${cur(t)}${nf(lv)}. Só avisa, não vende nada.`};")
# Carteira: o resultado do mês fecha com o Início
p.rep("[['Preço dos ativos','+R$ 1.480','up'],['Câmbio, com o dólar 0,9% mais alto','+R$ 720','up'],['Proventos','+R$ 180','up'],['Taxas','−R$ 240','dn']]",
 "(()=>{const mes=T.v*0.0118,a=mes*.7,b=mes*.33,c=mes*.08,d=mes-a-b-c;return [['Preço dos ativos','+'+brl(a),'up'],['Câmbio, com o dólar 0,9% mais alto','+'+brl(b),'up'],['Proventos','+'+brl(c),'up'],['Taxas e imposto',brl(d),'dn'],['No mês',(mes>=0?'+':'')+brl(mes),mes>=0?'up':'dn']]})()")
# Proventos: valores sem quebrar, tabela alinhada
p.rep("<span class=\"mid money\">R$ 1.430</span>","<span class=\"mid money\" style=\"white-space:nowrap\">R$ 1.430</span>")
p.rep("<span class=\"mid money\">${brl(tot)}</span>","<span class=\"mid money\" style=\"white-space:nowrap\">R$ ${nf(tot,0)}</span>")
p.rep(".cmp td{text-align:right}",".cmp td{text-align:right}.cmp td:first-child,.cmp th:first-child{text-align:left}")
# Ajustes: botões e seletores não encolhem nem encostam na borda
p.rep(".sw:last-child{border-bottom:0}",".sw:last-child{border-bottom:0} .sw>.btn,.sw>select,.sw>input,.sw>.seg{flex:none} .sw>select.inp{padding-right:34px!important}")
# Folha aberta pela URL: marca o tipo de novo depois que a tela termina de montar
p.rep("b&&b.click()},60);","b&&b.click();setTimeout(()=>{const c=qs.get('tp')&&document.querySelector('[data-tp=\"'+qs.get('tp')+'\"]');c&&c.getAttribute('aria-pressed')!=='true'&&c.click()},500)},60);")
# Simulador: espaço entre as colunas
p.rep("<div class=\"hd\"><h2>E se o dólar e a bolsa mudassem?</h2><span class=\"sub small\">simulação</span></div><div class=\"two\">","<div class=\"hd\"><h2>E se o dólar e a bolsa mudassem?</h2><span class=\"sub small\">simulação</span></div><div class=\"two\" style=\"gap:28px\">")
p.save('completo.html');print('ok p21')
