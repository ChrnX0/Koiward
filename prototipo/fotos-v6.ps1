# Fotos da versão 6 (p21): só as telas que tinham defeito nas fotos v5.
$edge='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$dir='C:\vigia-acoes\prototipo'
$out="$dir\fotos-v6"
New-Item -ItemType Directory -Force $out | Out-Null
function E($s){[uri]::EscapeDataString($s)}
function Foto($nome,$go,$tam,$estado=''){
 $w,$h=$tam.Split('x')
 $url="file:///C:/vigia-acoes/prototipo/ls.html?v=$(E $estado)&go=$(E $go)"
 & $edge --headless=new --disable-gpu --hide-scrollbars --no-first-run --allow-file-access-from-files --user-data-dir="$dir\edge-perfil-fotos" --virtual-time-budget=6000 --window-size=$w,$h --screenshot="$out\$nome.png" $url 2>$null | Out-Null
 Start-Sleep -Milliseconds 400
 if(Test-Path "$out\$nome.png"){"ok $nome"}else{"FALHOU $nome"}
}
function Cel($nome,$r,$x='',$estado=''){Foto "$nome-cel" "moldura.html?f=completo&r=$r&w=390&h=1650&x=$(E $x)" '430x1690' $estado}
function PC($nome,$r,$x='',$estado='',$h=1650){Foto "$nome-pc" "completo.html$x#$r" "1280x$h" $estado}
PC 'social-perfil' 'social' '' ''
PC 'social-circulos' 'social' '' '{"so":{"stab":"circ"}}'
PC 'social-palpites' 'social' '' '{"so":{"stab":"palp"}}'
Cel 'social-palpites' 'social' '' '{"so":{"stab":"palp"}}'
PC 'social-gurus' 'social' '' '{"so":{"stab":"gurus"}}'
PC 'social-grupos' 'social' '' '{"so":{"stab":"grupos"}}'
PC 'ativo-wege3' 'ativo-wege3' '' ''
PC 'carteira-desempenho' 'carteira' '?ctab=des' ''
Cel 'carteira-proventos' 'carteira' '?ctab=prov' ''
PC 'previa-venda-petr4' 'carteira' '?sh=lanc&t=PETR4&tp=v' ''
PC 'ajustes' 'dados'
Foto 'temas-pc' 'temas.html' '1280x1800'
Foto 'zz-limpa' 'completo.html#inicio' '500x600'
Remove-Item "$out\zz-limpa.png" -ErrorAction SilentlyContinue
'fim'
