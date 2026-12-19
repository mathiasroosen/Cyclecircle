class_name CCWorld
extends Node3D
## Bouwt een wereld uit de data van tools/android_prep.py: terrein met luchtfoto's, weg, bomen, gebouwen, licht en lucht.

signal progress(frac: float, text: String)

const HI_NEAR := 1600.0   # scherpe luchtfoto laden binnen deze afstand
const HI_FAR := 2300.0    # en weer vrijgeven voorbij deze afstand

var dir := ""
var meta: Dictionary
var blob: PackedByteArray
var route: PackedVector3Array     # x, y (hoogte), z
var route_s: PackedFloat32Array   # afstand langs de route
var length := 0.0
var quality := 1                  # 0 laag, 1 middel, 2 hoog

var terrain_shader: Shader = preload("res://shaders/terrain.gdshader")
var detail_tex: Texture2D = preload("res://tex/detail.png")
var grass_d: Texture2D = preload("res://tex/grass_detail.png")
var rock_d: Texture2D = preload("res://tex/rock_detail.png")
var _idx_cache := {}
var _uv_cache := {}
var _hi_chunks: Array = []        # [{mat, path, lo, center, state}]
var sun: DirectionalLight3D
var loop := false
var stadium: CCStadium = null
var alpine := true
var ortho_url := ""
var ortho_key := ""
var _remote: Array = []      # [{mat, z, x, y, center, level}] luchtfoto's die we van internet halen
var _http: Array = []
var _tile_jobs: Array = []   # wachtrij van tegels
var _tile_busy := {}
var env: Environment

func _slice(r: Array) -> PackedByteArray:
	return blob.slice(int(r[0]), int(r[0]) + int(r[1]))

func load_world(path: String, q: int) -> void:
	dir = path
	quality = q
	meta = JSON.parse_string(FileAccess.get_file_as_string(dir + "/meta.json"))
	blob = FileAccess.get_file_as_bytes(dir + "/mesh.bin")
	route = FileAccess.get_file_as_bytes(dir + "/route.bin").to_float32_array().to_byte_array().to_vector3_array()
	route_s.resize(route.size())
	var s := 0.0
	for i in route.size():
		if i > 0:
			var a := route[i - 1]
			var b := route[i]
			s += Vector2(b.x - a.x, b.z - a.z).length()
		route_s[i] = s
	length = s
	loop = bool(meta.get("loop", false))
	alpine = str(meta.get("biome", "")) in ["alpen", "berg"]
	ortho_url = str(meta.get("url", ""))
	ortho_key = str(meta.get("ortho", "x"))
	var hm: Dictionary = meta["heights"]
	_hf = _u16(_slice(hm["fine"]))
	_hF = _u16(_slice(hm["far"]))
	_gf = hm["gf"]
	_gF = hm["gF"]
	progress.emit(0.05, "Licht en lucht")
	await get_tree().process_frame
	_build_env()
	progress.emit(0.1, "Terrein")
	await get_tree().process_frame
	var chunks: Array = meta["chunks"]
	for i in chunks.size():
		_build_chunk(chunks[i])
		if i % 12 == 0:
			progress.emit(0.1 + 0.5 * i / chunks.size(), "Terrein en luchtfoto's")
			await get_tree().process_frame
	progress.emit(0.62, "Weg")
	await get_tree().process_frame
	_build_roads()
	_build_walls()
	progress.emit(0.68, "Gras")
	await get_tree().process_frame
	_build_grass()
	progress.emit(0.75, "Bomen")
	await get_tree().process_frame
	_build_trees()
	progress.emit(0.85, "Gebouwen")
	await get_tree().process_frame
	_build_buildings()
	if meta.get("stadium") != null:
		stadium = CCStadium.new()
		add_child(stadium)
		stadium.build(meta["stadium"], _slice(meta["stadium"]["fans"]))
	progress.emit(1.0, "Klaar")

# ---------- licht en lucht ----------
func _build_env() -> void:
	var we := WorldEnvironment.new()
	env = Environment.new()
	var sky := Sky.new()
	var sm := ShaderMaterial.new()
	sm.shader = preload("res://shaders/sky.gdshader")
	sm.set_shader_parameter("noise", detail_tex)
	sky.sky_material = sm
	sky.radiance_size = Sky.RADIANCE_SIZE_64
	sky.process_mode = Sky.PROCESS_MODE_INCREMENTAL
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = 0.7
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 0.95
	env.glow_enabled = quality >= 1
	env.glow_intensity = 0.35
	env.glow_bloom = 0.04
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_EXPONENTIAL
	env.fog_light_color = Color(0.72, 0.79, 0.88)
	env.fog_density = 0.00006
	env.fog_aerial_perspective = 0.7
	env.fog_sky_affect = 0.15
	env.fog_height = 2200.0
	env.fog_height_density = 0.0
	env.adjustment_enabled = true
	env.adjustment_saturation = 1.12
	env.adjustment_contrast = 1.04
	we.environment = env
	add_child(we)
	sun = DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-42, -150, 0)
	sun.light_energy = 1.05
	sun.light_color = Color(1.0, 0.95, 0.88)
	sun.shadow_enabled = quality >= 1
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS if quality >= 2 else DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	sun.directional_shadow_max_distance = 260.0 if quality >= 2 else 160.0
	sun.shadow_blur = 1.2
	sun.light_angular_distance = 0.6
	add_child(sun)

# ---------- terrein ----------
func _grid_indices(n: int) -> PackedInt32Array:
	if _idx_cache.has(n):
		return _idx_cache[n]
	var N := n + 3
	var idx := PackedInt32Array()
	idx.resize((N - 1) * (N - 1) * 6)
	var k := 0
	for j in N - 1:
		for i in N - 1:
			var a := j * N + i
			idx[k] = a; idx[k + 1] = a + 1; idx[k + 2] = a + N
			idx[k + 3] = a + 1; idx[k + 4] = a + N + 1; idx[k + 5] = a + N
			k += 6
	_idx_cache[n] = idx
	return idx

func _grid_uvs(n: int) -> PackedVector2Array:
	if _uv_cache.has(n):
		return _uv_cache[n]
	var N := n + 3
	var uv := PackedVector2Array()
	uv.resize(N * N)
	for j in N:
		for i in N:
			uv[j * N + i] = Vector2(clampf(float(i - 1) / n, 0.0, 1.0), clampf(float(j - 1) / n, 0.0, 1.0))
	_uv_cache[n] = uv
	return uv

func _terrain_mesh(pos_r: Array, nrm_r: Array, n: int) -> ArrayMesh:
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = _slice(pos_r).to_vector3_array()
	arr[Mesh.ARRAY_NORMAL] = _slice(nrm_r).to_vector3_array()
	arr[Mesh.ARRAY_TEX_UV] = _grid_uvs(n)
	arr[Mesh.ARRAY_INDEX] = _grid_indices(n)
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return m

func _tex(path: String) -> Texture2D:
	if ResourceLoader.exists(path):
		return load(path)
	return null

func _build_chunk(c: Dictionary) -> void:
	var mat := ShaderMaterial.new()
	mat.shader = terrain_shader
	mat.set_shader_parameter("detail", detail_tex)
	mat.set_shader_parameter("grass_d", grass_d)
	mat.set_shader_parameter("rock_d", rock_d)
	var name: String = "%d_%d_%d" % [int(c["z"]), int(c["x"]), int(c["y"])]
	var hi := int(c["tex"]) == 17
	var base_path := dir + "/ortho/" + name + ("_lo.jpg" if hi else ".jpg")
	var t := _tex(base_path) if c["img"] != null else null
	if t and not c.get("blank", false):
		mat.set_shader_parameter("ortho", t)
		mat.set_shader_parameter("has_ortho", 1.0)
	else:
		mat.set_shader_parameter("has_ortho", 0.0)
	var b: Array = c["b"]
	var center := Vector3((b[0] + b[2]) * 0.5, (c["ymin"] + c["ymax"]) * 0.5, (b[1] + b[3]) * 0.5)
	if int(c.get("remote", 0)) == 1 and ortho_url != "":
		_remote.append({"mat": mat, "z": int(c["z"]), "x": int(c["x"]), "y": int(c["y"]), "center": center, "level": 0, "hi": hi})
	if hi and t:
		_hi_chunks.append({"mat": mat, "path": dir + "/ortho/" + name + ".jpg", "lo": t, "center": center, "state": 0})
	var n := int(c["n"])
	var org := Vector3(c["org"][0], c["org"][1], c["org"][2])
	var mi := MeshInstance3D.new()
	mi.position = org
	mi.mesh = _terrain_mesh(c["pos"], c["nrm"], n)
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	add_child(mi)
	if c.has("pos2"):
		var lod_d := 2600.0 if int(c["z"]) == 15 else 7000.0
		mi.visibility_range_end = lod_d
		mi.visibility_range_end_margin = 200.0
		var mi2 := MeshInstance3D.new()
		mi2.position = org
		mi2.mesh = _terrain_mesh(c["pos2"], c["nrm2"], int(c["n2"]))
		mi2.material_override = mat
		mi2.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mi2.visibility_range_begin = lod_d
		mi2.visibility_range_begin_margin = 200.0
		add_child(mi2)

func streaming_busy() -> bool:
	if not _tile_jobs.is_empty() or not _tile_busy.is_empty():
		return true
	for r in _remote:
		if int(r["level"]) == 1:
			return true
	for h in _hi_chunks:
		if int(h["state"]) == 1:
			return true
	return false

## Scherpe luchtfoto's in de buurt van de camera laden, verre weer vrijgeven.
func update_streaming(cam: Vector3) -> void:
	_update_remote(cam)
	for h in _hi_chunks:
		var c: Vector3 = h["center"]
		var d := Vector2(c.x - cam.x, c.z - cam.z).length()
		match int(h["state"]):
			0:
				if d < HI_NEAR:
					ResourceLoader.load_threaded_request(h["path"], "Texture2D")
					h["state"] = 1
			1:
				var st := ResourceLoader.load_threaded_get_status(h["path"])
				if st == ResourceLoader.THREAD_LOAD_LOADED:
					h["mat"].set_shader_parameter("ortho", ResourceLoader.load_threaded_get(h["path"]))
					h["state"] = 2
				elif st == ResourceLoader.THREAD_LOAD_FAILED or st == ResourceLoader.THREAD_LOAD_INVALID_RESOURCE:
					h["state"] = 3
			2:
				if d > HI_FAR:
					h["mat"].set_shader_parameter("ortho", h["lo"])
					h["state"] = 0

# ---------- luchtfoto's van internet (Vlaanderen, Frankrijk) ----------
func _tile_url(z: int, x: int, y: int) -> String:
	return ortho_url.replace("{z}", str(z)).replace("{x}", str(x)).replace("{y}", str(y))

func _tile_path(z: int, x: int, y: int) -> String:
	return "user://tiles/%s/%d_%d_%d.img" % [ortho_key, z, x, y]

func _update_remote(cam: Vector3) -> void:
	if _remote.is_empty():
		return
	if _http.is_empty():
		DirAccess.make_dir_recursive_absolute("user://tiles/" + ortho_key)
		for i in 6:
			var h := HTTPRequest.new()
			h.timeout = 20.0
			add_child(h)
			_http.append(h)
	# eerst een grove foto voor elk stuk, daarna scherpe rond de camera (dichtstbijzijnde eerst)
	var list := _remote.duplicate()
	list.sort_custom(func(a, b): return _d2(a["center"], cam) < _d2(b["center"], cam))
	for r in list:
		var d := sqrt(_d2(r["center"], cam))
		var lv := int(r["level"])
		if lv == 0:
			r["level"] = 1
			_request_chunk(r, int(r["z"]), 1)
		elif lv == 2 and bool(r["hi"]) and d < HI_NEAR:
			r["level"] = 3
			_request_chunk(r, int(r["z"]) + 2, 4)
		elif lv == 4 and d > HI_FAR:
			r["level"] = 1
			_request_chunk(r, int(r["z"]), 1)
	_pump_tiles()

func _d2(c: Vector3, cam: Vector3) -> float:
	return (c.x - cam.x) * (c.x - cam.x) + (c.z - cam.z) * (c.z - cam.z)

func _request_chunk(r: Dictionary, z: int, m: int) -> void:
	var job := {"r": r, "z": z, "m": m, "tiles": {}, "left": m * m}
	for i in m:
		for j in m:
			var key := Vector3i(r["x"] * m + i, r["y"] * m + j, z)
			var path := _tile_path(z, key.x, key.y)
			if FileAccess.file_exists(path):
				job["tiles"][Vector2i(i, j)] = FileAccess.get_file_as_bytes(path)
				job["left"] -= 1
			else:
				_tile_jobs.append({"job": job, "i": i, "j": j, "z": z, "x": key.x, "y": key.y})
	if int(job["left"]) == 0:
		_finish_chunk(job)

func _pump_tiles() -> void:
	for h in _http:
		if _tile_jobs.is_empty():
			return
		if _tile_busy.has(h):
			continue
		var t: Dictionary = _tile_jobs.pop_front()
		_tile_busy[h] = t
		var cb := func(result: int, code: int, _hd: PackedStringArray, body: PackedByteArray):
			_tile_busy.erase(h)
			var job: Dictionary = t["job"]
			if result == HTTPRequest.RESULT_SUCCESS and code == 200 and body.size() > 800:
				var f := FileAccess.open(_tile_path(t["z"], t["x"], t["y"]), FileAccess.WRITE)
				if f:
					f.store_buffer(body)
					f.close()
				job["tiles"][Vector2i(t["i"], t["j"])] = body
			job["left"] -= 1
			if int(job["left"]) <= 0:
				_finish_chunk(job)
			_pump_tiles()
		for c in h.request_completed.get_connections():
			h.request_completed.disconnect(c["callable"])
		h.request_completed.connect(cb, CONNECT_ONE_SHOT)
		if h.request(_tile_url(t["z"], t["x"], t["y"])) != OK:
			_tile_busy.erase(h)

func _decode(b: PackedByteArray) -> Image:
	var img := Image.new()
	if img.load_jpg_from_buffer(b) != OK:
		if img.load_png_from_buffer(b) != OK:
			if img.load_webp_from_buffer(b) != OK:
				return null
	img.convert(Image.FORMAT_RGB8)
	return img

func _finish_chunk(job: Dictionary) -> void:
	var r: Dictionary = job["r"]
	var m: int = job["m"]
	var out := Image.create(256 * m, 256 * m, false, Image.FORMAT_RGB8)
	var got := 0
	for key in job["tiles"]:
		var img := _decode(job["tiles"][key])
		if img == null:
			continue
		if img.get_width() != 256:
			img.resize(256, 256)
		out.blit_rect(img, Rect2i(0, 0, 256, 256), Vector2i(key.x * 256, key.y * 256))
		got += 1
	if got == 0:
		r["level"] = 9
		return
	out.generate_mipmaps()
	var tex := ImageTexture.create_from_image(out)
	r["mat"].set_shader_parameter("ortho", tex)
	r["mat"].set_shader_parameter("has_ortho", 1.0)
	r["level"] = 4 if m > 1 else 2

# ---------- weg ----------
func _build_roads() -> void:
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://shaders/road.gdshader")
	mat.set_shader_parameter("asphalt", preload("res://tex/asphalt.png"))
	mat.set_shader_parameter("detail", detail_tex)
	var cobmat := mat.duplicate()
	cobmat.set_shader_parameter("cob", 1.0)
	cobmat.set_shader_parameter("cobble", preload("res://tex/cobble.webp"))
	for r in meta["roads"]:
		var arr := []
		arr.resize(Mesh.ARRAY_MAX)
		var pos := _slice(r["pos"]).to_vector3_array()
		var nrm := PackedVector3Array()
		nrm.resize(pos.size())
		nrm.fill(Vector3.UP)
		arr[Mesh.ARRAY_VERTEX] = pos
		arr[Mesh.ARRAY_NORMAL] = nrm
		arr[Mesh.ARRAY_TEX_UV] = _slice(r["uv"]).to_vector2_array()
		arr[Mesh.ARRAY_INDEX] = _slice(r["idx"]).to_int32_array()
		var m := ArrayMesh.new()
		m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
		var mi := MeshInstance3D.new()
		mi.position = Vector3(r["org"][0], r["org"][1], r["org"][2])
		mi.mesh = m
		mi.material_override = cobmat if int(r.get("cob", 0)) == 1 else mat
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mi.visibility_range_end = 5000.0
		add_child(mi)

# ---------- muurtjes ----------
func _build_walls() -> void:
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://shaders/wall.gdshader")
	mat.set_shader_parameter("stone", preload("res://tex/stonewall.png"))
	mat.set_shader_parameter("stone_n", preload("res://tex/stonewall_n.png"))
	mat.set_shader_parameter("detail", detail_tex)
	for r in meta.get("walls", []):
		var arr := []
		arr.resize(Mesh.ARRAY_MAX)
		arr[Mesh.ARRAY_VERTEX] = _slice(r["pos"]).to_vector3_array()
		arr[Mesh.ARRAY_NORMAL] = _slice(r["nrm"]).to_vector3_array()
		arr[Mesh.ARRAY_TEX_UV] = _slice(r["uv"]).to_vector2_array()
		arr[Mesh.ARRAY_INDEX] = _slice(r["idx"]).to_int32_array()
		var m := ArrayMesh.new()
		m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
		m.regen_normal_maps()
		var mi := MeshInstance3D.new()
		mi.position = Vector3(r["org"][0], r["org"][1], r["org"][2])
		mi.mesh = m
		mi.material_override = mat
		mi.visibility_range_end = 2500.0
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(mi)

# ---------- gras langs de weg ----------
func _grass_mesh() -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for k in 3:
		var a := PI / 3.0 * k
		var dx := Vector3(cos(a), 0, sin(a)) * 0.5
		var up := Vector3(0, 0.55, 0)
		var q := [[-dx, Vector2(0, 1)], [dx, Vector2(1, 1)], [dx + up, Vector2(1, 0)], [-dx, Vector2(0, 1)], [dx + up, Vector2(1, 0)], [-dx + up, Vector2(0, 0)]]
		for v in q:
			st.set_uv(v[1])
			st.set_normal(Vector3.UP)
			st.add_vertex(v[0])
	return st.commit()

func _build_grass() -> void:
	if quality == 0 or not meta.has("grass"):
		return
	var n := int(meta["ngrass"])
	var data := _slice(meta["grass"]).to_float32_array()
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://shaders/grass.gdshader")
	mat.set_shader_parameter("tex", preload("res://tex/grass.png"))
	var mesh := _grass_mesh()
	var cells := {}
	for i in n:
		var key := Vector2i(int(floor(data[i * 6] / 150.0)), int(floor(data[i * 6 + 2] / 150.0)))
		if not cells.has(key):
			cells[key] = []
		cells[key].append(i)
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	var per := 2 if quality >= 2 else 1
	for key in cells:
		var list: Array = cells[key]
		var cen := Vector3((key.x + 0.5) * 150.0, data[list[0] * 6 + 1], (key.y + 0.5) * 150.0)
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_custom_data = true
		mm.mesh = mesh
		mm.instance_count = list.size() * per
		var k := 0
		for j in list:
			for r in per:
				var s := rng.randf_range(0.7, 1.4)
				var b := Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(s, s * rng.randf_range(0.8, 1.3), s))
				var off := Vector3(rng.randf_range(-0.5, 0.5), -0.05, rng.randf_range(-0.5, 0.5)) * float(r)
				mm.set_instance_transform(k, Transform3D(b, Vector3(data[j * 6], data[j * 6 + 1], data[j * 6 + 2]) + off - cen))
				mm.set_instance_custom_data(k, Color(data[j * 6 + 3], data[j * 6 + 4], data[j * 6 + 5], rng.randf()))
				k += 1
		var mmi := MultiMeshInstance3D.new()
		mmi.position = cen
		mmi.multimesh = mm
		mmi.material_override = mat
		mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mmi.visibility_range_end = 230.0
		add_child(mmi)

# ---------- bomen ----------
func _tree_mesh() -> ArrayMesh:
	# drie gekruiste vlakken (60 graden), hoogte 1, breedte 0.5
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for k in 3:
		var a := PI / 3.0 * k
		var dx := Vector3(cos(a), 0, sin(a)) * 0.25
		var p0 := -dx
		var p1 := dx
		var up := Vector3(0, 1.0, 0)
		var q := [[p0, Vector2(0, 1)], [p1, Vector2(1, 1)], [p1 + up, Vector2(1, 0)], [p0, Vector2(0, 1)], [p1 + up, Vector2(1, 0)], [p0 + up, Vector2(0, 0)]]
		for v in q:
			st.set_uv(v[1])
			st.set_normal(Vector3.UP)
			st.add_vertex(v[0])
	return st.commit()

func _build_trees() -> void:
	var n := int(meta["ntrees"])
	var data := _slice([meta["trees"][0], meta["trees"][1]]).to_float32_array()
	var limit: int = [9000, 18000, 30000][quality]
	var step := maxi(1, int(ceil(float(n) / limit)))
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://shaders/tree.gdshader")
	mat.set_shader_parameter("atlas", preload("res://tex/spruce.png") if alpine else preload("res://tex/broadleaf.png"))
	var wmul := 1.0 if alpine else 1.5
	var mesh := _tree_mesh()
	var cells := {}
	var i := 0
	while i < n:
		var x := data[i * 4]
		var z := data[i * 4 + 2]
		var key := Vector2i(int(floor(x / 900.0)), int(floor(z / 900.0)))
		if not cells.has(key):
			cells[key] = []
		cells[key].append(i)
		i += step
	var rng := RandomNumberGenerator.new()
	rng.seed = 42
	for key in cells:
		var list: Array = cells[key]
		var cen := Vector3((key.x + 0.5) * 900.0, data[list[0] * 4 + 1], (key.y + 0.5) * 900.0)
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_custom_data = true
		mm.mesh = mesh
		mm.instance_count = list.size()
		for k in list.size():
			var j: int = list[k]
			var h: float = data[j * 4 + 3] * 1.08
			var w := h * rng.randf_range(0.85, 1.1) * wmul
			var bas := Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(w, h, w))
			mm.set_instance_transform(k, Transform3D(bas, Vector3(data[j * 4], data[j * 4 + 1] - 0.4, data[j * 4 + 2]) - cen))
			mm.set_instance_custom_data(k, Color(float(rng.randi() % 4), rng.randf(), 0, 0))
		var mmi := MultiMeshInstance3D.new()
		mmi.position = cen
		mmi.multimesh = mm
		mmi.material_override = mat
		mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if quality >= 1 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mmi.visibility_range_end = 9000.0
		add_child(mmi)

# ---------- gebouwen ----------
const FACADE_TEX := ["brick1", "brick2", "plaster1", "plaster2", "stone", "shop", "house", "roof"]
func _build_buildings() -> void:
	var mats := []
	for i in FACADE_TEX.size():
		var m := ShaderMaterial.new()
		m.shader = preload("res://shaders/facade.gdshader")
		m.set_shader_parameter("tex", load("res://tex/fac/%s.webp" % FACADE_TEX[i]))
		m.set_shader_parameter("has_mask", 0.0 if i == 4 or i == 7 else 1.0)
		m.set_shader_parameter("rough", 0.8 if i == 7 else 0.88)
		mats.append(m)
	for b in meta["buildings"]:
		if not b.has("s"):
			continue
		var m := ArrayMesh.new()
		var surf_mats := []
		for k in b["s"]:
			var sd: Dictionary = b["s"][k]
			var arr := []
			arr.resize(Mesh.ARRAY_MAX)
			var col := _slice(sd["col"]).to_color_array()
			arr[Mesh.ARRAY_VERTEX] = _slice(sd["pos"]).to_vector3_array()
			arr[Mesh.ARRAY_NORMAL] = _slice(sd["nrm"]).to_vector3_array()
			arr[Mesh.ARRAY_TEX_UV] = _slice(sd["uv"]).to_vector2_array()
			arr[Mesh.ARRAY_COLOR] = col
			m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
			m.surface_set_material(m.get_surface_count() - 1, mats[int(k)])
		var mi := MeshInstance3D.new()
		mi.position = Vector3(b["org"][0], b["org"][1], b["org"][2])
		mi.mesh = m
		mi.visibility_range_end = 2500.0 if not alpine else 6000.0
		mi.visibility_range_end_margin = 150.0
		add_child(mi)

# ---------- hoogte ----------
var _hf: PackedFloat32Array
var _hF: PackedFloat32Array
var _gf: Array
var _gF: Array

func _u16(b: PackedByteArray) -> PackedFloat32Array:
	var n := b.size() / 2
	var out := PackedFloat32Array()
	out.resize(n)
	for i in n:
		out[i] = b.decode_u16(i * 2) * 0.1
	return out

func _bilinear(h: PackedFloat32Array, g: Array, x: float, z: float) -> float:
	var fx := (x - float(g[0])) / float(g[2])
	var fz := (z - float(g[1])) / float(g[2])
	var nx := int(g[3])
	var nz := int(g[4])
	fx = clampf(fx, 0.0, nx - 1.001)
	fz = clampf(fz, 0.0, nz - 1.001)
	var i := int(fx)
	var j := int(fz)
	var tx := fx - i
	var tz := fz - j
	var a := lerpf(h[j * nx + i], h[j * nx + i + 1], tx)
	var b := lerpf(h[(j + 1) * nx + i], h[(j + 1) * nx + i + 1], tx)
	return lerpf(a, b, tz)

## Terreinhoogte op (x, z), voor de camera.
func height_at(x: float, z: float) -> float:
	var fx := (x - float(_gf[0])) / float(_gf[2])
	var fz := (z - float(_gf[1])) / float(_gf[2])
	if fx >= 0 and fz >= 0 and fx < float(_gf[3]) - 1 and fz < float(_gf[4]) - 1:
		return _bilinear(_hf, _gf, x, z)
	return _bilinear(_hF, _gF, x, z)

# ---------- route ----------
func idx_at(d: float) -> int:
	var lo := 0
	var hi := route_s.size() - 1
	while hi - lo > 1:
		var mid := (lo + hi) >> 1
		if route_s[mid] <= d:
			lo = mid
		else:
			hi = mid
	return lo

func pos_at(d: float) -> Vector3:
	d = fposmod(d, length) if loop else clampf(d, 0.0, length)
	var i := idx_at(d)
	var j := mini(i + 1, route.size() - 1)
	var seg := route_s[j] - route_s[i]
	var t := 0.0 if seg <= 0.0 else (d - route_s[i]) / seg
	return route[i].lerp(route[j], t)

func grade_at(d: float) -> float:
	var a := pos_at(d - 15.0)
	var b := pos_at(d + 15.0)
	return (b.y - a.y) / 30.0
