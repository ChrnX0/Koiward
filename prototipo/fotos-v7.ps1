# Fotos da versão 7 (p23 a p25): Aparência em Ajustes, paletas claras, Círculos no celular, rótulo do gráfico.
$edge='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$dir='C:\vigia-acoes\prototipo'
$out="$dir\fotos-v7"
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
Cel 'inicio-escuro' 'inicio' '' '{"tema":"dark","paleta":"","dens":"conf","colunas":2}'
PC 'ajustes-escuro' 'dados' '' '{"tema":"dark","paleta":"","dens":"conf","colunas":2}' 2600
PC 'inicio-claro-grafite' 'inicio' '' '{"tema":"light","paleta":"","dens":"conf","colunas":2}'
PC 'inicio-claro-oceano' 'inicio' '' '{"tema":"light","paleta":"oceano","dens":"conf","colunas":2}'
Cel 'inicio-claro-por-do-sol' 'inicio' '' '{"tema":"light","paleta":"por-do-sol","dens":"conf","colunas":2}'
PC 'ajustes-claro-botanico' 'dados' '' '{"tema":"light","paleta":"botanico","dens":"conf","colunas":2}' 2600
PC 'inicio-compacto-1coluna' 'inicio' '' '{"tema":"dark","paleta":"","dens":"comp","colunas":1}'
PC 'ativo-wege3' 'ativo-wege3' '' '{"tema":"dark","paleta":"","dens":"conf","colunas":2}'
PC 'social-gurus' 'social' '' '{"tema":"dark","paleta":"","dens":"conf","colunas":2,"so":{"stab":"gurus"}}'
Foto 'temas-pc' 'temas.html' '1280x3500'
Foto 'zz-limpa' 'completo.html#inicio' '500x600' '{"tema":"dark","paleta":"","dens":"conf","colunas":2}'
Remove-Item "$out\zz-limpa.png" -ErrorAction SilentlyContinue
'fim'
