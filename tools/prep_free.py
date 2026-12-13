# Vrij-rijden-data: wegennet als kruispunten + wegvakken, met alle gebouwen in de bbox
import json,math,os,sys,urllib.request
from PIL import Image
raw,out,name=sys.argv[1:4];GS=20
LAT0,LON0=50.8166,5.1866
KX=111320*math.cos(math.radians(LAT0));KZ=110574
P=lambda lon,lat:((lon-LON0)*KX,-(lat-LAT0)*KZ)
inv=lambda x,z:(x/KX+LON0,-z/KZ+LAT0)
D=json.load(open(raw))
Z=14;tiles={}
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
RIDE={'primary','secondary','tertiary','residential','unclassified','living_street','cycleway','pedestrian','service','unknown','track'}
key=lambda p:(round(p[0],6),round(p[1],6))
adj={};segs=[]
for r in D['roads']:
    if r['c'] not in RIDE:continue
    if r['c']=='track' and r.get('s') not in ('paved','asphalt','concrete'):continue
    pts=[key(p) for p in r['p']]
    for a,b in zip(pts,pts[1:]):
        if a==b:continue
        adj.setdefault(a,set()).add(b);adj.setdefault(b,set()).add(a)
        segs.append((a,b,r['n'],r['c']))
info={}
for a,b,n,c in segs:info[(a,b)]=info[(b,a)]=(n,c)
# knopen = alles met graad != 2
junction={k for k,v in adj.items() if len(v)!=2}
nid={};nodes=[]
def node(k):
    if k not in nid:nid[k]=len(nodes);x,z=P(*k);nodes.append([round(x,1),round(z,1)])
    return nid[k]
seen=set();edges=[]
for j in junction:
    for nb in adj[j]:
        if (j,nb) in seen:continue
        path=[j,nb];prev,cur=j,nb
        while cur not in junction:
            nxt=[x for x in adj[cur] if x!=prev]
            if not nxt:break
            prev,cur=cur,nxt[0];path.append(cur)
            if cur==j:break
        for a,b in zip(path,path[1:]):seen.add((a,b));seen.add((b,a))
        pl=[P(*k) for k in path];L=sum(math.dist(pl[i],pl[i+1]) for i in range(len(pl)-1))
        if L<1:continue
        # hersamplen per 4 m
        res=[pl[0]]
        for i in range(len(pl)-1):
            a,b=pl[i],pl[i+1];l=math.dist(a,b);t=4
            while t<l:res.append((a[0]+(b[0]-a[0])*t/l,a[1]+(b[1]-a[1])*t/l));t+=4
            res.append(b)
        H=[elev(*inv(*p)) for p in res]
        for _ in range(6):H=[H[0]]+[(H[i-1]+2*H[i]+H[i+1])/4 for i in range(1,len(H)-1)]+[H[-1]]
        n,c=info[(path[0],path[1])]
        edges.append({'a':node(path[0]),'b':node(path[-1]),'n':n,'c':c,'p':[[round(x,1),round(z,1),round(h,2)] for (x,z),h in zip(res,H)]})
# node heights = average of edge ends
nh=[[] for _ in nodes]
for e in edges:nh[e['a']].append(e['p'][0][2]);nh[e['b']].append(e['p'][-1][2])
for e in edges:
    e['p'][0][2]=round(sum(nh[e['a']])/len(nh[e['a']]),2);e['p'][-1][2]=round(sum(nh[e['b']])/len(nh[e['b']]),2)
xs=[n[0] for n in nodes];zs=[n[1] for n in nodes]
minx,maxx,minz,maxz=min(xs)-300,max(xs)+300,min(zs)-300,max(zs)+300
nx=int((maxx-minx)/GS)+1;nz=int((maxz-minz)/GS)+1
grid=[round(elev(*inv(minx+i*GS,minz+j*GS)),1) for j in range(nz) for i in range(nx)]
ob=[]
for b in D['buildings']:
    q=[P(*a) for a in b['p']];cx=sum(p[0] for p in q)/len(q);cz=sum(p[1] for p in q)/len(q)
    h=b['h'] or (b['f']*3.1 if b['f'] else None)
    ob.append({'h':round(h,1) if h else 0,'c':b['c'] or '','y':round(elev(*inv(cx,cz)),1),'p':[[round(a,1),round(c,1)] for a,c in q[:-1]]})
lu=[]
for l in D['landuse']:
    q=[P(*a) for a in l['p']];cx=sum(p[0] for p in q)/len(q);cz=sum(p[1] for p in q)/len(q)
    if l['c'] in('stadium','pitch'):lu.append({'c':l['c'],'n':l['n'],'p':[[round(a,1),round(c,1)] for a,c in q[:-1]],'y':round(elev(*inv(cx,cz)),1)})
    elif l['c'] in('orchard','forest','park') and len(q)<400:lu.append({'c':l['c'],'p':[[round(a,1),round(c,1)] for a,c in q[:-1]]})
starts=[('Grote Markt',50.8166,5.1866),('Stayen',50.8128,5.1693),('Station',50.8185,5.1797),('Begijnhof',50.8222,5.1922),('Speelhof',50.8128,5.1955)]
def nearest_node(lat,lon):
    p=P(lon,lat);return min(range(len(nodes)),key=lambda i:math.dist(nodes[i],p))
data={'name':name,'free':True,'nodes':nodes,'edges':edges,'starts':[{'n':n,'node':nearest_node(a,b)} for n,a,b in starts],
 'grid':{'x0':round(minx,1),'z0':round(minz,1),'s':GS,'nx':nx,'nz':nz,'h':grid},'buildings':ob,'landuse':lu,
 'credit':'Kaartdata © OpenStreetMap-bijdragers via Overture Maps · Hoogte: Mapzen Terrain Tiles (AWS)'}
json.dump(data,open(out,'w'),separators=(',',':'))
print('nodes',len(nodes),'edges',len(edges),'bld',len(ob),'lu',len(lu),'grid',nx,nz,'size',os.path.getsize(out))
