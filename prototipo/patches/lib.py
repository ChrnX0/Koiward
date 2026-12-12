import sys
class P:
    def __init__(s,src): s.t=open(src,encoding='utf-8',newline='').read()
    def rep(s,old,new,n=1):
        c=s.t.count(old)
        if c!=n: sys.exit(f'ERRO: esperado {n}, achei {c}: {old[:90]!r}')
        s.t=s.t.replace(old,new)
    def save(s,dst): open(dst,'w',encoding='utf-8',newline='').write(s.t)
