from lib import P
p=P('completo.html')
# campos com hidden sumiam só no papel: a classe .field tinha display próprio
p.rep(".mk{cursor:help}", ".mk{cursor:help}\n[hidden]{display:none!important}")
# call e put com nome curto; a explicação vai na prévia
p.rep('<button aria-pressed="true" data-ot="call">Compra (call)</button><button aria-pressed="false" data-ot="put">Venda (put)</button>',
 '<button aria-pressed="true" data-ot="call">Call</button><button aria-pressed="false" data-ot="put">Put</button>')
p.rep("<span>Opção de</span>", "<span>Tipo</span>")
p.rep("de prêmio agora. No vencimento,", "de prêmio agora. ${ot==='call'?'A call':'A put'} dá a quem compra o direito de ${ot==='call'?'comprar':'vender'} ${t} a ${c}${nf(K)} até o vencimento. Em")
# futuro começa com um preço em pontos que faz sentido para o contrato
p.rep(" if(d.tp==='o'||d.tp==='t'){", " if(d.tp==='f'){const ct=$('#fct').value;$('#fp').value=ct==='WIN'||ct==='IND'?'132.500':'5.745'}\n if(d.tp==='o'||d.tp==='t'){")
p.rep(" if(['fct','fvc','ftd'].includes(t.id))prevLanc();", " if(t.id==='fct')$('#fp').value=t.value==='WIN'||t.value==='IND'?'132.500':'5.745';\n if(['fct','fvc','ftd'].includes(t.id))prevLanc();")
p.save('completo.html')
print('ok p11')
