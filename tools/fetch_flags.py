# Overture: bruggen en tunnels in een bbox (voor het wegprofiel). python fetch_flags.py x0 y0 x1 y1 out.json
import pyarrow.dataset as ds, pyarrow.compute as pc, pyarrow.fs as fs, json, sys
from shapely import wkb
x0, y0, x1, y1 = map(float, sys.argv[1:5]); out = sys.argv[5]
s3 = fs.S3FileSystem(anonymous=True, region='us-west-2')
R = 'overturemaps-us-west-2/release/2026-11-18.0'
bb = (pc.field('bbox', 'xmin') < x1) & (pc.field('bbox', 'xmax') > x0) & (pc.field('bbox', 'ymin') < y1) & (pc.field('bbox', 'ymax') > y0)
t = ds.dataset(f'{R}/theme=transportation/type=segment', filesystem=s3, format='parquet').to_table(columns=['class', 'geometry', 'road_flags'], filter=bb & (pc.field('subtype') == 'road'))
from shapely.ops import substring
res = []
for r in t.to_pylist():
    if r['class'] not in ('primary', 'secondary', 'tertiary', 'trunk', 'residential', 'unclassified'): continue
    g = wkb.loads(r['geometry'])
    for f in (r.get('road_flags') or []):
        fl = set(f.get('values') or []) & {'is_tunnel', 'is_bridge', 'is_covered'}
        if not fl: continue
        a, b = f.get('between') or (0, 1)  # alleen het stuk dat echt brug/tunnel is
        part = substring(g, a, b, normalized=True)
        if part.geom_type == 'LineString' and part.length > 0:
            res.append({'f': sorted(fl), 'p': [[round(x, 6), round(y, 6)] for x, y in part.coords]})
json.dump(res, open(out, 'w')); print(len(res))
