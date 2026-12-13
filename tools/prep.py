import json,math,heapq,glob,os
from PIL import Image
LAT0,LON0=50.8166,5.1866
KX=111320*math.cos(math.radians(LAT0));KZ=110574
def P(lon,lat):return ((lon-LON0)*KX,-(lat-LAT0)*KZ)
# DEM
z=14;tiles={}
for f in glob.glob('/tmp/st/dem/*.png'):
    x,y=map(int,os.path.basename(f)[:-4].split('_'));tiles[(x,y)]=Image.open(f).convert('RGB').load()
def elev(lon,lat):
    n=2**z;fx=(lon+180)/360*n;fy=(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n
    def px(gx,gy):
        tx,ty=int(gx//256),int(gy//256);p=tiles[(tx,ty)][int(gx%256),int(gy%256)];return p[0]*256+p[1]+p[2]/256-32768
    gx,gy=fx*256-.5,fy*256-.5;x0,y0=math.floor(gx),math.floor(gy);a,b=gx-x0,gy-y0
    return (px(x0,y0)*(1-a)+px(x0+1,y0)*a)*(1-b)+(px(x0,y0+1)*(1-a)+px(x0+1,y0+1)*a)*b
def inv(x,zz):return (x/KX+LON0,-zz/KZ+LAT0)
roads=json.load(open('/tmp/st/roads.json'))
RIDE={'primary','secondary','tertiary','residential','unclassified','living_street','cycleway','service','trunk','unknown','pedestrian'}
# graph
G={};key=lambda p:(round(p[0],6),round(p[1],6))
for r in roads:
    if r['c'] not in RIDE or r['c'] in('trunk',):continue
    w={'primary':1.15,'secondary':1.05,'tertiary':1,'residential':1,'cycleway':.95,'living_street':1.1,'unclassified':1.1,'service':1.6,'unknown':1.5,'pedestrian':1.2}[r['c']]
    pts=r['p']
    for a,b in zip(pts,pts[1:]):
        A,B=key(a),key(b);pa,pb=P(*a),P(*b);d=math.dist(pa,pb)*w
        G.setdefault(A,[]).append((B,d,r['n']));G.setdefault(B,[]).append((A,d,r['n']))
nodes=list(G)
def snap(lat,lon):
    p=P(lon,lat);return min(nodes,key=lambda n:math.dist(P(*n),p))
def sp(a,b,used):
    dist={a:0};prev={};h=[(0,a)]
    while h:
        d,u=heapq.heappop(h)
        if u==b:break
        if d>dist[u]:continue
        for v,w,_ in G[u]:
            e=(min(u,v),max(u,v));nd=d+w*(3 if e in used else 1)
            if nd<dist.get(v,1e18):dist[v]=nd;prev[v]=u;heapq.heappush(h,(nd,v))
    path=[b]
    while path[-1]!=a:path.append(prev[path[-1]])
    return path[::-1]
WP=json.load(open('/tmp/build/wp.json'))
route=[];used=set()
for i in range(len(WP)):
    a=snap(*WP[i]['ll']);b=snap(*WP[(i+1)%len(WP)]['ll'])
    p=sp(a,b,used)
    for u,v in zip(p,p[1:]):used.add((min(u,v),max(u,v)))
    route+=p if not route else p[1:]
# remove immediate backtracks
out=[]
for n in route:
    if len(out)>=2 and out[-2]==n:out.pop();continue
    out.append(n)
route=out
# street names along route
ename={}
for u in G:
    for v,w,nm in G[u]:ename[(u,v)]=nm
pts=[P(*n) for n in route]
# resample every 4m
res=[];names=[];acc=0
for i in range(len(pts)-1):
    a,b=pts[i],pts[i+1];L=math.dist(a,b);nm=ename.get((route[i],route[i+1]))
    t=0
    while t<L:
        res.append((a[0]+(b[0]-a[0])*t/L,a[1]+(b[1]-a[1])*t/L));names.append(nm);t+=4
# smooth xz lightly (corners)
for _ in range(2):
    res=[res[0]]+[((res[i-1][0]+2*res[i][0]+res[i+1][0])/4,(res[i-1][1]+2*res[i][1]+res[i+1][1])/4) for i in range(1,len(res)-1)]+[res[-1]]
H=[elev(*inv(x,zz)) for x,zz in res]
N=len(H)
for _ in range(12):H=[(H[(i-1)%N]+2*H[i]+H[(i+1)%N])/4 for i in range(N)]
# street name segments
segs=[];cur=None
for i,nm in enumerate(names):
    if nm!=cur:segs.append([i,nm]);cur=nm
# terrain grid
minx=min(p[0] for p in res)-700;maxx=max(p[0] for p in res)+700;minz=min(p[1] for p in res)-700;maxz=max(p[1] for p in res)+700
S=20;nx=int((maxx-minx)/S)+1;nz=int((maxz-minz)/S)+1
grid=[round(elev(*inv(minx+i*S,minz+j*S)),1) for j in range(nz) for i in range(nx)]
# other roads near route area
def inb(p):return minx<p[0]<maxx and minz<p[1]<maxz
oroads=[]
for r in roads:
    if r['c'] in('path','footway','steps','track'):continue
    q=[P(*a) for a in r['p']];
    if not any(inb(p) for p in q):continue
    oroads.append({'c':r['c'],'p':[[round(a,1),round(b,1)] for a,b in q]})
# buildings within 350m of route
cell=50;gr={}
for i,(x,zz) in enumerate(res):gr.setdefault((int(x//cell),int(zz//cell)),[]).append(i)
def near(x,zz,R):
    cx,cz=int(x//cell),int(zz//cell);n=math.ceil(R/cell);best=1e9
    for a in range(-n,n+1):
        for b in range(-n,n+1):
            for i in gr.get((cx+a,cz+b),[]):best=min(best,math.dist(res[i],(x,zz)))
    return best
bl=json.load(open('/tmp/st/buildings.json'));ob=[]
for b in bl:
    q=[P(*a) for a in b['p']];cx=sum(p[0] for p in q)/len(q);cz=sum(p[1] for p in q)/len(q)
    d=near(cx,cz,350)
    if d>350:continue
    h=b['h'] or (b['f']*3.1 if b['f'] else None)
    ob.append({'h':round(h,1) if h else 0,'c':b['c'] or '','y':round(elev(*inv(cx,cz)),1),'p':[[round(a,1),round(c,1)] for a,c in q[:-1]]})
data={'name':'Sint-Truiden','pts':[[round(x,1),round(zz,1),round(h,2)] for (x,zz),h in zip(res,H)],'streets':segs,
 'grid':{'x0':round(minx,1),'z0':round(minz,1),'s':S,'nx':nx,'nz':nz,'h':grid},'roads':oroads,'buildings':ob,
 'wp':[{'n':w['n'],'i':min(range(N),key=lambda i:math.dist(res[i],P(w['ll'][1],w['ll'][0])))} for w in WP],
 'credit':'Kaartdata © OpenStreetMap-bijdragers via Overture Maps · Hoogte: Mapzen Terrain Tiles (AWS)'}
json.dump(data,open('/tmp/build/sinttruiden.json','w'),separators=(',',':'))
L=sum(math.dist(res[i],res[(i+1)%N]) for i in range(N))
g=[(H[(i+5)%N]-H[i])/20 for i in range(N)]
print('len',round(L),'pts',N,'elev',round(min(H)),round(max(H)),'maxgrade',round(max(map(abs,g))*100,1),'buildings',len(ob),'roads',len(oroads),'grid',nx,nz)
print([s[1] for s in segs])
