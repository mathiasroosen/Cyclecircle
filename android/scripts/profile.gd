extends Control
## Hoogteprofiel onderaan, gekleurd per helling, met de positie van de renner.

var pos := 0.0
var _w: Node
var _pts := PackedVector2Array()   # (afstand, hoogte)
var _ymin := 0.0
var _ymax := 1.0

func setup(world: Node) -> void:
	_w = world
	_pts.clear()
	var n := 400
	for i in n + 1:
		var d: float = world.length * i / n
		_pts.append(Vector2(d, world.pos_at(d).y))
	_ymin = _pts[0].y
	_ymax = _pts[0].y
	for p in _pts:
		_ymin = minf(_ymin, p.y)
		_ymax = maxf(_ymax, p.y)
	queue_redraw()

func _draw() -> void:
	if _w == null or _pts.is_empty():
		return
	var w := size.x
	var h := size.y
	draw_rect(Rect2(0, 0, w, h), Color(0.04, 0.06, 0.09, 0.55))
	var L: float = _w.length
	var X := func(d): return d / L * w
	var Y := func(y): return h - 8.0 - (y - _ymin) / (_ymax - _ymin) * (h - 22.0)
	for i in _pts.size() - 1:
		var a := _pts[i]
		var b := _pts[i + 1]
		var a2 := _pts[maxi(0, i - 3)]
		var b2 := _pts[mini(_pts.size() - 1, i + 4)]
		var g := (b2.y - a2.y) / maxf(1.0, b2.x - a2.x) * 100.0
		var c := _col(g)
		var poly := PackedVector2Array([Vector2(X.call(a.x), h), Vector2(X.call(a.x), Y.call(a.y)), Vector2(X.call(b.x) + 0.6, Y.call(b.y)), Vector2(X.call(b.x) + 0.6, h)])
		draw_colored_polygon(poly, Color(c, 0.8 if a.x <= pos else 0.5))
	var px: float = X.call(pos)
	draw_line(Vector2(px, 0), Vector2(px, h), Color.WHITE, 2.0)
	draw_circle(Vector2(px, Y.call(_w.pos_at(pos).y)), 6.0, Color(1, 0.82, 0.2))

func _col(g: float) -> Color:
	if g < 2.0:
		return Color(0.55, 0.65, 0.7)
	if g < 5.0:
		return Color(0.9, 0.75, 0.2)
	if g < 8.0:
		return Color(0.95, 0.5, 0.15)
	return Color(0.9, 0.25, 0.25)
