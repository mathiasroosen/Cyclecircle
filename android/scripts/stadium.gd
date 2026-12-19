class_name CCStadium
extends Node3D
## Stayen op matchdag: veld, vier tribunes vol Kanaries, lichtmasten, scorebord en supporters langs de weg.

const YELLOW := Color(1.0, 0.83, 0.0)
const BLUE := Color(0.04, 0.24, 0.57)
var center := Vector2.ZERO
var y0 := 0.0
var score_lbl: Label3D
var _mats: Array[ShaderMaterial] = []

func _mat(c: Color, rough := 0.85) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = rough
	return m

func _box(size: Vector3, pos: Vector3, m: Material, parent: Node3D, rot_x := 0.0) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = m
	mi.position = pos
	mi.rotation.x = rot_x
	parent.add_child(mi)
	return mi

func _fan_mat() -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = preload("res://shaders/fan.gdshader")
	_mats.append(m)
	return m

func set_excite(e: float) -> void:
	for m in _mats:
		m.set_shader_parameter("excite", e)

func build(st: Dictionary, fans_bytes: PackedByteArray) -> void:
	center = Vector2(st["c"][0], st["c"][1])
	y0 = st["y0"]
	var L: float = st["L"]
	var B: float = st["B"]
	var g := Node3D.new()
	g.position = Vector3(center.x, y0, center.y)
	g.rotation.y = atan2(st["ax"][0], st["ax"][1]) - PI / 2.0
	add_child(g)
	# veld met maaistroken en lijnen (shader)
	var pitch := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(L + 6.0, B + 6.0)
	pitch.mesh = pm
	var psm := ShaderMaterial.new()
	psm.shader = preload("res://shaders/pitch.gdshader")
	psm.set_shader_parameter("dims", Vector2(L + 6.0, B + 6.0))
	psm.set_shader_parameter("field", Vector2(L, B))
	pitch.material_override = psm
	pitch.position.y = 0.3
	g.add_child(pitch)
	# doelen
	var post := _mat(Color.WHITE, 0.4)
	for s in [-1.0, 1.0]:
		for z in [-3.66, 3.66]:
			_box(Vector3(0.12, 2.44, 0.12), Vector3(s * L / 2.0, 1.52, z), post, g)
		_box(Vector3(0.12, 0.12, 7.44), Vector3(s * L / 2.0, 2.74, 0), post, g)
	# tribunes
	var seat := _mat(BLUE.darkened(0.15))
	var wall := _mat(BLUE)
	var roofm := _mat(Color(0.23, 0.25, 0.28), 0.6)
	var crowd: Array = []
	var rng := RandomNumberGenerator.new()
	rng.seed = 4242
	var stands := [[L, B / 2.0 + 7.0, 0.0, "STVV"], [L, B / 2.0 + 7.0, PI, "KANARIES"], [B, L / 2.0 + 7.0, PI / 2.0, ""], [B, L / 2.0 + 7.0, -PI / 2.0, ""]]
	var depth := 20.0
	var hgt := 13.0
	for s in stands:
		var sg := Node3D.new()
		sg.rotation.y = s[2]
		g.add_child(sg)
		var slope_len := sqrt(depth * depth + hgt * hgt)
		_box(Vector3(s[0], 0.4, slope_len), Vector3(0, hgt / 2.0 + 0.8, -(s[1] + depth / 2.0)), seat, sg, atan2(hgt, depth))
		_box(Vector3(s[0], hgt + 5.0, 0.6), Vector3(0, (hgt + 5.0) / 2.0, -(s[1] + depth + 0.3)), wall, sg)
		_box(Vector3(s[0] + 2.0, 0.5, depth + 6.0), Vector3(0, hgt + 6.0, -(s[1] + depth / 2.0 - 2.0)), roofm, sg, -0.06)
		for sd in [-1.0, 1.0]:
			_box(Vector3(0.6, hgt + 5.0, depth), Vector3(sd * s[0] / 2.0, (hgt + 5.0) / 2.0, -(s[1] + depth / 2.0)), wall, sg)
		if s[3] != "":
			var t := Label3D.new()
			t.text = s[3]
			t.font_size = 256
			t.pixel_size = 0.03
			t.modulate = YELLOW
			t.outline_size = 0
			t.position = Vector3(0, hgt + 4.0, -(s[1] + 0.2) + 1.6)
			t.rotation.y = 0.0
			t.double_sided = true
			sg.add_child(t)
		# toeschouwers: rijen op de helling
		for row in 14:
			var tt := (row + 0.5) / 14.0
			var n := int(s[0] / 0.9)
			for i in n:
				if rng.randf() < 0.18:
					continue
				var p := Vector3(-s[0] / 2.0 + 0.5 + i * 0.9, 1.4 + tt * hgt + 0.31, -(s[1] + 0.5 + tt * depth)).rotated(Vector3.UP, s[2])
				crowd.append([p, s[2]])
	# toeschouwers in de tribunes als één MultiMesh
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.use_custom_data = true
	var cb := BoxMesh.new()
	cb.size = Vector3(0.42, 0.62, 0.32)
	mm.mesh = cb
	mm.instance_count = crowd.size()
	for i in crowd.size():
		mm.set_instance_transform(i, Transform3D(Basis(Vector3.UP, crowd[i][1]), crowd[i][0]))
		var v := rng.randf()
		mm.set_instance_color(i, YELLOW if v < 0.62 else BLUE if v < 0.9 else Color.WHITE if v < 0.95 else Color(0.16, 0.16, 0.16))
		mm.set_instance_custom_data(i, Color(rng.randf() * 6.28, 0.45, 0, 0))
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	mmi.material_override = _fan_mat()
	mmi.visibility_range_end = 1200.0
	g.add_child(mmi)
	# lichtmasten
	var mast := _mat(Color(0.6, 0.64, 0.67), 0.5)
	var lamp := StandardMaterial3D.new()
	lamp.albedo_color = Color(1, 0.98, 0.9)
	lamp.emission_enabled = true
	lamp.emission = Color(1, 0.97, 0.85)
	lamp.emission_energy_multiplier = 2.0
	for sx in [-1.0, 1.0]:
		for sz in [-1.0, 1.0]:
			var x: float = sx * (L / 2.0 + 16.0)
			var z: float = sz * (B / 2.0 + 26.0)
			var m := MeshInstance3D.new()
			var cm := CylinderMesh.new()
			cm.top_radius = 0.5
			cm.bottom_radius = 0.8
			cm.height = 40.0
			m.mesh = cm
			m.material_override = mast
			m.position = Vector3(x, 20, z)
			g.add_child(m)
			var pnl := _box(Vector3(5, 3.5, 0.6), Vector3(x, 41, z), lamp, g)
			pnl.look_at_from_position(pnl.position, Vector3(0, 0, 0))
	# scorebord boven de tribune achter het doel
	var sbx := Node3D.new()
	sbx.rotation.y = PI / 2.0
	g.add_child(sbx)
	_box(Vector3(14, 4.5, 0.6), Vector3(0, hgt + 10.0, -(L / 2.0 + 7.0 + depth - 3.0)), _mat(Color(0.05, 0.05, 0.06)), sbx)
	score_lbl = Label3D.new()
	score_lbl.font_size = 128
	score_lbl.pixel_size = 0.022
	score_lbl.modulate = Color(1, 0.75, 0.2)
	score_lbl.position = Vector3(0, hgt + 10.0, -(L / 2.0 + 7.0 + depth - 3.0) + 0.35)
	score_lbl.text = "STVV 0 - 0"
	sbx.add_child(score_lbl)
	_build_fans(fans_bytes, rng)

func _build_fans(b: PackedByteArray, rng: RandomNumberGenerator) -> void:
	var f := b.to_float32_array()
	var n := f.size() / 4
	if n == 0:
		return
	var skins := [Color(0.95, 0.78, 0.65), Color(0.88, 0.67, 0.53), Color(0.78, 0.54, 0.38), Color(0.55, 0.35, 0.23)]
	var jeans := [Color(0.13, 0.2, 0.3), Color(0.1, 0.11, 0.13), Color(0.23, 0.29, 0.39), Color(0.29, 0.25, 0.21)]
	var parts := []
	var legs := BoxMesh.new()
	legs.size = Vector3(0.34, 0.85, 0.2)
	var body := CapsuleMesh.new()
	body.radius = 0.2
	body.height = 0.82
	var head := SphereMesh.new()
	head.radius = 0.13
	head.height = 0.26
	parts = [[legs, 0.43], [body, 1.18], [head, 1.66]]
	var cols := []
	for i in n:
		var sh := rng.randf()
		var shirt := YELLOW if sh < 0.55 else BLUE if sh < 0.85 else Color.WHITE if sh < 0.93 else Color(0.13, 0.15, 0.17)
		cols.append([jeans[rng.randi() % 4], shirt, skins[rng.randi() % 4], rng.randf() * 6.28, 0.92 + rng.randf() * 0.16])
	for k in 3:
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = true
		mm.use_custom_data = true
		mm.mesh = parts[k][0]
		mm.instance_count = n
		for i in n:
			var s: float = cols[i][4]
			var p := Vector3(f[i * 4], f[i * 4 + 1] + parts[k][1] * s, f[i * 4 + 2])
			mm.set_instance_transform(i, Transform3D(Basis(Vector3.UP, f[i * 4 + 3]).scaled(Vector3(s, s, s)), p))
			mm.set_instance_color(i, cols[i][k])
			mm.set_instance_custom_data(i, Color(cols[i][3], 0.35, 0, 0))
		var mi := MultiMeshInstance3D.new()
		mi.multimesh = mm
		mi.material_override = _fan_mat()
		mi.visibility_range_end = 700.0
		add_child(mi)

func set_score(t: String) -> void:
	if score_lbl:
		score_lbl.text = t
