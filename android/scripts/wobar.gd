extends Control
## Balk met de blokken van de lopende training (hoogte = doelvermogen), en waar je nu zit.
var wo: CCWorkout

func _draw() -> void:
	if wo == null or wo.cur.is_empty():
		return
	var tot := wo.total()
	var mx := 1.0
	for b in wo.cur["blocks"]:
		mx = maxf(mx, maxf(wo.target_at(b, 0.0), wo.target_at(b, 1.0)))
	draw_rect(Rect2(Vector2.ZERO, size), Color(0, 0, 0, 0.35))
	var x := 0.0
	for b in wo.cur["blocks"]:
		var w: float = size.x * b[0] / tot
		var h0: float = size.y * wo.target_at(b, 0.0) / mx
		var h1: float = size.y * wo.target_at(b, 1.0) / mx
		var f: float = (wo.target_at(b, 0.0) + wo.target_at(b, 1.0)) * 0.5 / (wo.ftp if not wo.cur.get("abs", false) else 300.0)
		var c := Color(0.45, 0.6, 0.75) if f < 0.6 else Color(0.35, 0.75, 0.45) if f < 0.76 else Color(0.95, 0.8, 0.25) if f < 0.91 else Color(1.0, 0.55, 0.2) if f < 1.05 else Color(0.95, 0.3, 0.3)
		draw_colored_polygon(PackedVector2Array([Vector2(x, size.y), Vector2(x + w, size.y), Vector2(x + w, size.y - h1), Vector2(x, size.y - h0)]), Color(c, 0.85))
		x += w
	var px := size.x * clampf(wo.t / tot, 0.0, 1.0)
	draw_line(Vector2(px, 0), Vector2(px, size.y), Color.WHITE, 2.0)
