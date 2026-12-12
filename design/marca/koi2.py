# Marca do Koiward v2: koi tancho que sobe em arco (a linha do gráfico),
# nadadeira dorsal longa, cauda de véu e o ponto vermelho no alto da cabeça.
import math
def bez(P,t):
    u=1-t; return tuple(u**3*a+3*u*u*t*b+3*u*t*t*c+t**3*d for a,b,c,d in zip(*P))
def dbez(P,t):
    u=1-t; return tuple(3*u*u*(b-a)+6*u*t*(c-b)+3*t*t*(d-c) for a,b,c,d in zip(*P))
def quadro(P,t):
    x,y=bez(P,t); dx,dy=dbez(P,t); L=math.hypot(dx,dy); ux,uy=dx/L,dy/L
    return x,y,ux,uy,-uy,ux   # posição, direção, normal (esquerda = lado de dentro da curva)
P=[(22,78),(46,82),(68,62),(74,26)]
WMAX=13.0
def larg(t):
    if t<0.8: return 3.0+(WMAX-3.0)*math.sin(math.pi/2*min(t/0.6,1))**1.6*(1-0.1*max(0,(t-0.6)/0.22))
    w0=larg(0.7999); return w0*max(0,1-((t-0.8)/0.2)**2.2)**0.5
def lado(P,sinal,n=220,t0=0,t1=1,f=lambda t:larg(t)/2):
    pts=[]
    for i in range(n+1):
        t=t0+(t1-t0)*i/n; x,y,ux,uy,nx,ny=quadro(P,t); w=f(t)
        pts.append((x+sinal*nx*w,y+sinal*ny*w))
    return pts
def caminho(pts,fechar=True): return 'M'+' L'.join('%.2f %.2f'%p for p in pts)+(' Z' if fechar else '')
def corpo():
    a=lado(P,1); b=lado(P,-1); return caminho(a+b[::-1])
def dorsal():
    # nadadeira longa no dorso (lado de dentro da curva)
    base=lado(P,-1,80,0.30,0.74,lambda t:larg(t)/2-0.6)
    topo=lado(P,-1,80,0.30,0.74,lambda t:larg(t)/2+4.6*math.sin(math.pi*(t-0.30)/0.44)**0.7*(1-0.4*(t-0.30)/0.44))
    return caminho(base+topo[::-1])
def cauda():
    x,y,ux,uy,nx,ny=quadro(P,0.0)
    c=lambda a,b:'%.2f %.2f'%(x-ux*a+nx*b,y-uy*a+ny*b)
    # dois lóbulos de véu, pontas arredondadas, borda de trás ondulada
    return ('M'+c(-2,1.6)+' C'+c(5,4)+' '+c(10,13)+' '+c(17,12)+' C'+c(20,11.5)+' '+c(17,6)+' '+c(12,3.5)
            +' C'+c(15,1)+' '+c(15,-1)+' '+c(12,-3)+' C'+c(18,-5)+' '+c(21,-11)+' '+c(17,-12)
            +' C'+c(11,-12.5)+' '+c(5,-4)+' '+c(-2,-1.6)+' Z')
def peitoral(t0=0.64,s=1,tam=8):
    # leque arredondado, varrido para trás
    x,y,ux,uy,nx,ny=quadro(P,t0); w=larg(t0)/2*0.8
    bx,by=x+s*nx*w,y+s*ny*w
    c=lambda a,b:'%.2f %.2f'%(bx+ux*a+s*nx*b,by+uy*a+s*ny*b)
    T=tam
    return ('M'+c(T*0.35,0)+' C'+c(T*0.5,T*0.55)+' '+c(T*0.1,T*1.05)+' '+c(-T*0.45,T*1.0)
            +' C'+c(-T*0.85,T*0.95)+' '+c(-T*0.75,T*0.45)+' '+c(-T*0.4,0)+' Z')
def cabeca():
    x,y,ux,uy,nx,ny=quadro(P,0.86); return x,y,larg(0.86)/2
def svg(corpo_c='#F3F1EC', ponto='#E5484D', fundo=None, raio=22, escala=0.86, extra=''):
    pts=lado(P,1)+lado(P,-1)
    xs=[p[0] for p in pts]; ys=[p[1] for p in pts]
    cx=(min(xs)-12+max(xs))/2; cy=(min(ys)+max(ys)+12)/2   # centro ótico, com a cauda
    hx,hy,hw=cabeca()
    o=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">']
    if fundo: o.append(f'<rect width="100" height="100" rx="{raio}" fill="{fundo}"/>')
    o.append(f'<g transform="translate(50 50) scale({escala}) translate({-cx:.2f} {-cy:.2f})" fill="{corpo_c}">')
    o.append(f'<path d="{cauda()}"/><path d="{peitoral(0.7,1,9.5)}"/><path d="{peitoral(0.7,-1,9.5)}"/><path d="{peitoral(0.38,1,5.5)}"/><path d="{peitoral(0.38,-1,5.5)}"/><path d="{corpo()}"/>')
    o.append(f'<circle cx="{hx:.2f}" cy="{hy:.2f}" r="{hw*0.66:.2f}" fill="{ponto}"/>{extra}</g></svg>')
    return ''.join(o)
def png(s,nome,w=512):
    import cairosvg; cairosvg.svg2png(bytestring=s.encode(),write_to=nome,output_width=w)
if __name__=='__main__':
    png(svg(fundo='#111317'),'a.png'); png(svg(corpo_c='#14181D',fundo='#F2F3F5'),'b.png')
    from PIL import Image
    a=Image.open('a.png');b=Image.open('b.png');c=Image.new('RGB',(1060,512),'#888');c.paste(a,(0,0));c.paste(b,(548,0));c.save('v3.png')
