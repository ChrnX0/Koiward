# Prancha da marca: carrega a Geist como o app e aumenta o koi ao lado do nome.
import os
p=os.path.join(os.path.dirname(os.path.abspath(__file__)),'gera_marca.py')
s=open(p,encoding='utf-8').read()
a='<title>Koiward: marca, ícone e mascote</title>\n'
b=a+'<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Geist:wght@400..700&display=swap" rel="stylesheet">\n'
assert s.count(a)==1 and s.count('.lock svg{{width:1.25em;height:1.25em}}')==1
s=s.replace(a,b).replace('.lock svg{{width:1.25em;height:1.25em}}','.lock svg{{width:1.5em;height:1.5em;margin:-.1em -.1em -.1em -.2em}}')
open(p,'w',encoding='utf-8',newline='\n').write(s);print('ok fix')
