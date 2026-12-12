from lib import P
p=P('completo.html')
# Proventos no celular: o texto ao lado do total quebra para baixo em vez de passar por cima
p.rep('<div class="row" style="align-items:baseline;gap:10px;margin-bottom:14px"><span class="mid money" style="white-space:nowrap">','<div class="row" style="align-items:baseline;gap:4px 10px;margin-bottom:14px;flex-wrap:wrap"><span class="mid money" style="white-space:nowrap">',2)
p.save('completo.html');print('ok p22')
