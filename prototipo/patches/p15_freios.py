from lib import P
p=P('completo.html')
# Freios revistos: nenhum segura, pergunta em tom de bronca ou manda esperar.
# Cada um vira uma informação neutra, aparece um por vez e se desliga com um toque, ali mesmo.

old_disp="const dispo=ST.bias.disp&&res>0&&losers.length?`<div class=\"banner sig\" style=\"margin:10px 0 0;display:block\"><b>Vendendo o que subiu e mantendo o que caiu?</b><div style=\"margin-top:4px\">${t} está no lucro e ${losers.map(x=>x.t+' ('+pct(x.rp)+')').join(', ')} segue no prejuízo. Muita gente faz isso mesmo quando a razão para ter o que caiu já não vale. A razão de ${losers[0].t} está na ficha dele.</div><div class=\"note\" style=\"margin-top:4px\">Só um lembrete. Desligue em Ajustes.</div></div>`:'';"
new_disp="const fx=(k,ttl,body,go)=>`<div class=\"freio\"><div><b>${ttl}</b><div class=\"sub small\" style=\"margin-top:2px\">${body}</div></div><div class=\"row wrap\" style=\"gap:6px;margin-top:8px\">${go?`<button class=\"btn sm\" data-go=\"ativo-${go.toLowerCase()}\">Ver ${go}</button>`:''}<button class=\"btn sm q\" data-biasoff=\"${k}\">Não mostrar mais</button></div></div>`;\n"\
 "const dispo=ST.bias.disp&&res>0&&losers.length?fx('disp','Para comparar: '+losers.map(x=>x.t+' '+pct(x.rp)).join(', '),'Você vende '+t+' no lucro. A razão que você anotou para '+losers[0].t+' está na ficha dele, se quiser rever junto.',losers[0].t):'';"
p.rep(old_disp,new_disp)

old_pausa="const pausa=ST.bias.pausa&&A[t].d<0?`<div class=\"banner\" style=\"margin:10px 0 0;display:block\"><b>Vender num dia de queda?</b><div style=\"margin-top:4px\">Em março você vendeu VALE3 num dia de −3,8%. Dois meses depois ela estava 12% acima do preço da venda.</div><div class=\"note\" style=\"margin-top:4px\">Se a razão de ter ${t} mudou, siga. Se não mudou, dá para esperar até amanhã.</div></div>`:'';"
new_pausa="const pausa=ST.bias.pausa&&A[t].d<0?fx('pausa','Da última vez numa queda','Em março você vendeu VALE3 num dia de −3,8%. Dois meses depois ela estava 12% acima do preço da venda.'):'';"
p.rep(old_pausa,new_pausa)
# um freio por vez: o da queda tem prioridade
p.rep("${dispo}${pausa}${b3?", "${pausa||dispo}${b3?")

# desligar ali mesmo, com desfazer
p.rep(" if(d.cart){ST.cart=d.cart;render()}",
 " if(d.biasoff){const k=d.biasoff;ST.bias[k]=0;save();prevLanc();toast('Desligado. Dá para religar em Ajustes.',()=>{ST.bias[k]=1;save();prevLanc()});return}\n if(d.cart){ST.cart=d.cart;render()}")

# textos dos freios em Ajustes
p.rep("<p class=\"note\">Cada um empurra para a decisão pensada, sem proibir nada. Ligar ou desligar vale na hora.</p>",
 "<p class=\"note\">Cada um mostra uma informação na hora em que ela ajuda. Nenhum bloqueia, atrasa ou pede para esperar, e todos têm \"Não mostrar mais\" ali mesmo. Ligar ou desligar vale na hora.</p>")
p.rep("['disp','Aviso ao vender o que subiu','Quando outro ativo segue no prejuízo e você mantém sem rever.']",
 "['disp','Comparar ao vender o que subiu','Mostra ao lado o que segue no prejuízo, com a sua razão para ter cada um.']")
p.rep("['pausa','Pausa antes de vender na queda','Mostra o que aconteceu da última vez que você vendeu num dia de queda.']",
 "['pausa','Lembrar a última venda numa queda','Mostra o que aconteceu depois da última vez. A venda segue normal.']")
p.rep("['tese','Pedir o porquê ao lançar','Uma linha. Ela volta para você em 90 dias.']",
 "['tese','Campo do porquê ao lançar','Opcional. Se escrever, a linha volta para você em 90 dias.']")
p.rep("${ST.bias.tese?'Por quê? Uma linha. Ela volta para você em 90 dias':'Por quê? Uma linha, se quiser'}",
 "${ST.bias.tese?'Por quê? Opcional, e volta para você em 90 dias':'Por quê? Opcional'}")
# a nota de exemplo para dia de queda não manda esperar
p.rep("nota:'Quedas fortes já aconteceram e passaram. Não vendo nada no dia da queda. Releio isto amanhã.'",
 "nota:'Quedas fortes já aconteceram e passaram. Antes de vender, releio por que comprei.'")
p.rep(".mk{cursor:help}", ".mk{cursor:help}\n.freio{margin:10px 0 0;padding:12px 14px;border-radius:14px;background:var(--s2);border:1px solid var(--line);font-size:14px}")
p.save('completo.html')
print('ok p15')
