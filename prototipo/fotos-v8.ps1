# Fotos da versão 8 (p27): nome Koiward, marca koi, ícone e mascote.
$edge='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$dir='C:\vigia-acoes\prototipo'
$out="$dir\fotos-v8"
New-Item -ItemType Directory -Force $out | Out-Null
function E($s){[uri]::EscapeDataString($s)}
function Foto($nome,$go,$tam,$estado=''){
 $w,$h=$tam.Split('x')
 $url="file:///C:/vigia-acoes/prototipo/ls.html?v=$(E $estado)&go=$(E $go)"
 & $edge --headless=new --disable-gpu --hide-scrollbars --no-first-run --allow-file-access-from-files --user-data-dir="$dir\edge-perfil-fotos" --virtual-time-budget=6000 --window-size=$w,$h --screenshot="$out\$nome.png" $url 2>$null | Out-Null
 Start-Sleep -Milliseconds 400
 if(Test-Path "$out\$nome.png"){"ok $nome"}else{"FALHOU $nome"}
}
$base='{"tema":"dark","paleta":"","dens":"conf","colunas":2}'
function Cel($nome,$r,$x='',$estado=$base){Foto "$nome-cel" "moldura.html?f=completo&r=$r&w=390&h=1650&x=$(E $x)" '430x1690' $estado}
function PC($nome,$r,$x='',$estado=$base,$h=1000){Foto "$nome-pc" "completo.html$x#$r" "1280x$h" $estado}
Cel 'inicio' 'inicio'
PC 'inicio' 'inicio'
PC 'login' 'inicio' '?s=login'
Cel 'listas-vazia' 'listas' '?s=empty'
PC 'mercado-fechado' 'inicio' '?s=closed'
PC 'queda-forte' 'inicio' '?s=crise'
PC 'inicio-claro-oceano' 'inicio' '' '{"tema":"light","paleta":"oceano","dens":"conf","colunas":2}'
Foto 'marca-pc' 'marca.html' '1280x3400'
Foto 'zz-limpa' 'completo.html#inicio' '500x600' $base
Remove-Item "$out\zz-limpa.png" -ErrorAction SilentlyContinue
'fim'
