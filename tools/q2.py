import pyarrow.dataset as ds, pyarrow.compute as pc, pyarrow.fs as fs, pyarrow.parquet as pq, json, sys
from shapely import wkb
s3=fs.S3FileSystem(anonymous=True,region='us-west-2')
R='overturemaps-us-west-2/release/2026-11-18.0'
def get(path,cols,extra=None):
    d=ds.dataset(f'{R}/{path}',filesystem=s3,format='parquet')
    b=pc.field('bbox')
    f=(pc.field('bbox','xmin')<5.215)&(pc.field('bbox','xmax')>5.160)&(pc.field('bbox','ymin')<50.833)&(pc.field('bbox','ymax')>50.800)
    if extra is not None: f=f&extra
    return d.to_table(columns=cols,filter=f)
t=get('theme=transportation/type=segment',['id','names','class','subtype','geometry','connectors'],pc.field('subtype')=='road')
out=[]
for r in t.to_pylist():
    g=wkb.loads(r['geometry'])
    out.append({'id':r['id'],'n':(r['names'] or {}).get('primary'),'c':r['class'],'p':[[round(x,6),round(y,6)] for x,y in g.coords],'k':[c['connector_id'] for c in (r['connectors'] or [])]})
json.dump(out,open('/tmp/st/roads.json','w'));print('roads',len(out))
t=get('theme=buildings/type=building',['height','num_floors','class','geometry'])
out=[]
for r in t.to_pylist():
    g=wkb.loads(r['geometry'])
    if g.geom_type=='MultiPolygon': g=max(g.geoms,key=lambda a:a.area)
    out.append({'h':r['height'],'f':r['num_floors'],'c':r['class'],'p':[[round(x,6),round(y,6)] for x,y in g.exterior.coords]})
json.dump(out,open('/tmp/st/buildings.json','w'));print('buildings',len(out))
