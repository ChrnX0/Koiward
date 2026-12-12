p='temas.html'
t=open(p,encoding='utf-8',newline='').read()
t=t.replace(' loading="lazy"','')
open(p,'w',encoding='utf-8',newline='').write(t)
print('ok temas')
