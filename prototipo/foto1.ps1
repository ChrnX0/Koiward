param([string]$nome,[string]$url,[string]$tam='1700x1700')
# Uma foto com o Edge sem janela, num perfil separado (não toca no seu Edge).
$edge='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$dir='C:\vigia-acoes\prototipo'
New-Item -ItemType Directory -Force "$dir\fotos" | Out-Null
$w,$h=$tam.Split('x')
& $edge --headless=new --disable-gpu --hide-scrollbars --no-first-run --allow-file-access-from-files --user-data-dir="$dir\edge-perfil-fotos" --virtual-time-budget=5000 --window-size=$w,$h --screenshot="$dir\fotos\$nome.png" "file:///C:/vigia-acoes/prototipo/$url" 2>$null | Out-Null
Start-Sleep -Milliseconds 500
if(Test-Path "$dir\fotos\$nome.png"){"ok $nome"}else{"FALHOU $nome"}
