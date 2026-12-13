# Haal Overture-wegen, gebouwen en sportterreinen voor een bbox
import pyarrow.dataset as ds, pyarrow.compute as pc, pyarrow.fs as fs, json, sys
from shapely import wkb
x0,y0,x1,y1=map(float,sys.argv[1:5]);out=sys.argv[5]
s3=fs.S3FileSystem(anonymous=True,region='us-west-2')
R='overturemaps-us-west-2/release/2026-11-18.0'
bb=(pc.field('bbox','xmin')<x1)&(pc.field('bbox','xmax')>x0)&(pc.field('bbox','ymin')<y1)&(pc.field('bbox','ymax')>y0)
def tab(p,cols,f=None):return ds.dataset(f'{R}/{p}',filesystem=s3,format='parquet').to_table(columns=cols,filter=bb if f is None else bb&f)
roads=[]
for r in tab('theme=transportation/type=segment',['names','class','geometry','road_surface'],pc.field('subtype')=='road').to_pylist():
    g=wkb.loads(r['geometry']);surf=None
    rs=r.get('road_surface')
    if rs: surf=rs[0].get('value') if isinstance(rs,list) and rs else None
    roads.append({'n':(r['names'] or {}).get('primary'),'c':r['class'],'s':surf,'p':[[round(x,6),round(y,6)] for x,y in g.coords]})
bl=[]
for r in tab('theme=buildings/type=building',['height','num_floors','class','geometry']).to_pylist():
    g=wkb.loads(r['geometry'])
    if g.geom_type=='MultiPolygon':g=max(g.geoms,key=lambda a:a.area)
    bl.append({'h':r['height'],'f':r['num_floors'],'c':r['class'],'p':[[round(x,6),round(y,6)] for x,y in g.exterior.coords]})
lu=[]
for r in tab('theme=base/type=land_use',['names','class','geometry'],pc.field('class').isin(['stadium','pitch','orchard','farmland','meadow','park','grass','forest'])).to_pylist():
    g=wkb.loads(r['geometry'])
    if g.geom_type=='MultiPolygon':g=max(g.geoms,key=lambda a:a.area)
    if g.geom_type!='Polygon':continue
    lu.append({'n':(r['names'] or {}).get('primary'),'c':r['class'],'p':[[round(x,6),round(y,6)] for x,y in g.exterior.coords]})
json.dump({'roads':roads,'buildings':bl,'landuse':lu},open(out,'w'))
print(len(roads),len(bl),len(lu))
