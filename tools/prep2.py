# Bouw een parcoursbestand: python prep2.py raw.json wp.json out.json "Naam" gridstap gebouwradius
import json,math,heapq,os,sys,urllib.request
from PIL import Image
raw,wpf,out,name=sys.argv[1:5];GS=float(sys.argv[5]);BR=float(sys.argv[6])
LAT0,LON0=float(os.environ.get('LAT0',50.8166)),float(os.environ.get('LON0',5.1866))
KX=111320*math.cos(math.radians(LAT0));KZ=110574
P=lambda lon,lat:((lon-LON0)*KX,-(lat-LAT0)*KZ)
inv=lambda x,z:(x/KX+LON0,-z/KZ+LAT0)
D=json.load(open(raw));WP=json.load(open(wpf))
# hoogtetegels
Z=14;tiles={};os.makedirs('/tmp/b2/dem',exist_ok=True)
def tile(tx,ty):
    if (tx,ty) not in tiles:
        f=f'/tmp/b2/dem/{tx}_{ty}.png'
        if not os.path.exists(f):urllib.request.urlretrieve(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png',f)
        tiles[(tx,ty)]=Image.open(f).convert('RGB').load()
    return tiles[(tx,ty)]
def elev(lon,lat):
    n=2**Z;fx=(lon+180)/360*n*256-.5;fy=(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n*256-.5
    def px(gx,gy):p=tile(gx//256,gy//256)[gx%256,gy%256];return p[0]*256+p[1]+p[2]/256-32768
    x0,y0=math.floor(fx),math.floor(fy);a,b=fx-x0,fy-y0
    return (px(x0,y0)*(1-a)+px(x0+1,y0)*a)*(1-b)+(px(x0,y0+1)*(1-a)+px(x0+1,y0+1)*a)*b
W={'primary':1.5,'secondary':1.15,'tertiary':1,'residential':1,'unclassified':1,'living_street':1.1,'cycleway':.85,'service':1.7,'unknown':1.6,'pedestrian':1.3,'track':1.25}
G={};key=lambda p:(round(p[0],6),round(p[1],6));ename={};esurf={}
for r in D['roads']:
    if r['c'] not in W:continue
    if r['c']=='track' and r.get('s') not in ('paved','asphalt','concrete'):continue
    w=W[r['c']];pts=r['p']
    for a,b in zip(pts,pts[1:]):
        A,B=key(a),key(b);d=math.dist(P(*a),P(*b))*w
        G.setdefault(A,[]).append((B,d));G.setdefault(B,[]).append((A,d));ename[(A,B)]=ename[(B,A)]=r['n'];esurf[(A,B)]=esurf[(B,A)]=r.get('s')
nodes=list(G)
def snap(lat,lon):
    p=P(lon,lat);return min(nodes,key=lambda n:math.dist(P(*n),p))
def sp(a,b,used):
    dist={a:0};prev={};h=[(0,a)]
    while h:
        d,u=heapq.heappop(h)
        if u==b:break
        if d>dist[u]:continue
        for v,w in G[u]:
            e=(min(u,v),max(u,v));nd=d+w*(4 if e in used else 1)
            if nd<dist.get(v,1e18):dist[v]=nd;prev[v]=u;heapq.heappush(h,(nd,v))
    path=[b]
    while path[-1]!=a:path.append(prev[path[-1]])
    return path[::-1]
route=[];used=set()
for i in range(len(WP)):
    p=sp(snap(*WP[i]['ll']),snap(*WP[(i+1)%len(WP)]['ll']),used)
    for u,v in zip(p,p[1:]):used.add((min(u,v),max(u,v)))
    route+=p if not route else p[1:]
out_=[]
for n in route:
    if len(out_)>=2 and out_[-2]==n:out_.pop();continue
    out_.append(n)
route=out_
pts=[P(*n) for n in route];res=[];names=[];surf=[]
for i in range(len(pts)-1):
    a,b=pts[i],pts[i+1];L=math.dist(a,b);nm=ename.get((route[i],route[i+1]));sf=esurf.get((route[i],route[i+1]));t=0
    while t<L:res.append((a[0]+(b[0]-a[0])*t/L,a[1]+(b[1]-a[1])*t/L));names.append(nm);surf.append(sf);t+=4
assert len(surf)==len(res)
for _ in range(2):res=[res[0]]+[((res[i-1][0]+2*res[i][0]+res[i+1][0])/4,(res[i-1][1]+2*res[i][1]+res[i+1][1])/4) for i in range(1,len(res)-1)]+[res[-1]]
N=len(res);H=[elev(*inv(*p)) for p in res]
for _ in range(14):H=[(H[(i-1)%N]+2*H[i]+H[(i+1)%N])/4 for i in range(N)]
SM=float(os.environ.get('SMOOTH',0))
if SM:  # bergwegen: hoogte langs de weg sterk gladstrijken (DEM meet naast de weg in steile flanken)
    import numpy as np
    k=int(SM*3/4);w=np.exp(-0.5*(np.arange(-k,k+1)*4/SM)**2);w/=w.sum()
    a=np.array(H);ext=np.concatenate([a[-k:],a,a[:k]]);H=list(np.convolve(ext,w,'valid'))
    MG=float(os.environ.get('MAXG',0.14))
    for _ in range(400):  # resterende pieken afvlakken
        ch=0
        for i in range(N):
            j=(i+1)%N
            if abs(H[j]-H[i])>MG*4:m=(H[i]+H[j])/2;H[i]=m-MG*2*(1 if H[j]>H[i] else -1)*.98;H[j]=m+MG*2*(1 if H[j]>H[i] else -1)*.98;ch+=1
        if not ch:break
segs=[];cur=0
cob=[];_c=[i for i,sf in enumerate(surf) if sf in ('paving_stones','sett','cobblestone','unhewn_cobblestone')]
for i in _c:
    if cob and i-cob[-1][1]<=3:cob[-1][1]=i
    else:cob.append([i,i])
cob=[c for c in cob if c[1]-c[0]>=8]
for i,nm in enumerate(names):
    if i==0 or nm!=names[i-1]:segs.append([i,nm])
# nabijheid
cell=60;gr={}
for i,(x,z) in enumerate(res):gr.setdefault((int(x//cell),int(z//cell)),[]).append(i)
def near(x,z,R):
    cx,cz=int(x//cell),int(z//cell);n=math.ceil(R/cell);best=1e9
    for a in range(-n,n+1):
        for b in range(-n,n+1):
            for i in gr.get((cx+a,cz+b),[]):
                d=math.dist(res[i],(x,z))
                if d<best:best=d
    return best
xs=[p[0] for p in res];zs=[p[1] for p in res];M=int(os.environ.get('MARGIN',700))
minx,maxx,minz,maxz=min(xs)-M,max(xs)+M,min(zs)-M,max(zs)+M
nx=int((maxx-minx)/GS)+1;nz=int((maxz-minz)/GS)+1
grid=[round(elev(*inv(minx+i*GS,minz+j*GS))) if GS>=40 else round(elev(*inv(minx+i*GS,minz+j*GS)),1) for j in range(nz) for i in range(nx)]
RR=max(300,BR+150)
oroads=[]
for r in D['roads']:
    if r['c'] in('path','footway','steps','bridleway'):continue
    if r['c']=='track' and r.get('s') not in ('paved','asphalt','concrete'):continue
    q=[P(*a) for a in r['p']]
    if min(near(x,z,RR) for x,z in q[::max(1,len(q)//4)]+[q[-1]])>RR:continue
    oroads.append({'c':r['c'],'p':[[round(a,1),round(b,1)] for a,b in q]})
ob=[]
for b in D['buildings']:
    q=[P(*a) for a in b['p']];cx=sum(p[0] for p in q)/len(q);cz=sum(p[1] for p in q)/len(q)
    if near(cx,cz,BR)>BR:continue
    h=b['h'] or (b['f']*3.1 if b['f'] else None)
    ob.append({'h':round(h,1) if h else 0,'c':b['c'] or '','y':round(elev(*inv(cx,cz)),1),'p':[[round(a,1),round(c,1)] for a,c in q[:-1]]})
lu=[]
for l in D['landuse']:
    q=[P(*a) for a in l['p']];cx=sum(p[0] for p in q)/len(q);cz=sum(p[1] for p in q)/len(q)
    if l['c'] in('stadium','pitch'):
        if l['c']=='stadium' or near(cx,cz,400)<400:lu.append({'c':l['c'],'n':l['n'],'p':[[round(a,1),round(c,1)] for a,c in q[:-1]],'y':round(elev(*inv(cx,cz)),1)})
    elif l['c'] in('orchard','forest','park') and near(cx,cz,250)<250 and len(q)<400:
        lu.append({'c':l['c'],'p':[[round(a,1),round(c,1)] for a,c in q[:-1]]})
wps=[{'n':w['n'],'i':min(range(N),key=lambda i:math.dist(res[i],P(w['ll'][1],w['ll'][0])))} for w in WP]
data={'name':name,'pts':[[round(x,1),round(z,1),round(h,2)] for (x,z),h in zip(res,H)],'streets':segs,'cob':cob,
 'biome':os.environ.get('BIOME',''),'o':[LAT0,LON0],'ortho':os.environ.get('ORTHO','vl'),'grid':{'x0':round(minx,1),'z0':round(minz,1),'s':GS,'nx':nx,'nz':nz,'h':grid},'roads':oroads,'buildings':ob,'landuse':lu,'wp':wps,
 'credit':'Kaartdata © OpenStreetMap-bijdragers via Overture Maps · Hoogte: Mapzen Terrain Tiles (AWS)'}
json.dump(data,open(out,'w'),separators=(',',':'))
L=sum(math.dist(res[i],res[(i+1)%N]) for i in range(N));g=[(H[(i+5)%N]-H[i])/20 for i in range(N)]
print(name,'len',round(L),'elev',round(min(H)),round(max(H)),'max%',round(max(map(abs,g))*100,1),'bld',len(ob),'roads',len(oroads),'lu',len(lu),'grid',nx,nz,'size',os.path.getsize(out))
print([s[1] for s in segs][:80])
