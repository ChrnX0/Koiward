from lib import P
p=P('completo.html')
# valor negativo (posição vendida) com o sinal antes do R$
p.rep("const brl=v=>'R$ '+nf(v,Math.abs(v)>=10000?0:2);", "const brl=v=>(v<0?'−':'')+'R$ '+nf(Math.abs(v),Math.abs(v)>=10000?0:2);")
p.save('completo.html')
print('ok p14')
