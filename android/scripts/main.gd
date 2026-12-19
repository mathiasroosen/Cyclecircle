extends Node
## Cyclecircle voor Android: menu, rit, fysica, camera en HUD.

const WorldScript := preload("res://scripts/world.gd")
const RiderScript := preload("res://scripts/rider.gd")
const BleScript := preload("res://scripts/ble.gd")
const WORLD_DIR := "res://data/stelvio"

var world: CCWorld
var rider: CCRider
var cam: Camera3D
var ble: CCBle

var riding := false
var paused := false
var finished := false
var dist := 0.0
var speed := 0.0
var elapsed := 0.0
var energy := 0.0
var climbed := 0.0
var last_y := NAN
var weight := 75.0
var bike_kg := 9.0
var quality := 1
var cam_mode := 1
var heading := Vector3.FORWARD
var _p_hist: Array[float] = []
var _stream_t := 0.0
var shot_at := -1.0
var nostream := false
var shot_list: Array[float] = []

# UI
var ui: CanvasLayer
var home: Control
var loading: Control
var load_bar: ProgressBar
var load_text: Label
var hud: Control
var lbl := {}
var dev_box: VBoxContainer
var bike_status: Label
var ble_log: Label
var _auto_tried := false
var profile: Control
var pause_panel: Control
var finish_panel: Control
var demo_box: Control
var quality_btn: OptionButton
var weight_spin: SpinBox

func _ready() -> void:
	DisplayServer.screen_set_keep_on(true)
	ble = BleScript.new()
	add_child(ble)
	_load_settings()
	var args := OS.get_cmdline_user_args()
	for a in args:
		if a == "--nostream":
			nostream = true
		if a.begins_with("--shot="):
			for x in a.substr(7).split(","):
				shot_list.append(float(x))
			shot_at = shot_list[0]
		if a.begins_with("--q="):
			quality = int(a.substr(4))
		if a.begins_with("--dbg="):
			RenderingServer.global_shader_parameter_set("dbg", float(a.substr(6)))
		if a.begins_with("--cam="):
			cam_mode = int(a.substr(6))
	_build_ui()
	if "--homeshot" in args:
		for i in 20:
			await get_tree().process_frame
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png("/tmp/shots/home.png")
		get_tree().quit()
		return
	if shot_at >= 0.0:
		ble.demo = true
		_start_ride()

func _load_settings() -> void:
	var cf := ConfigFile.new()
	if cf.load("user://settings.cfg") == OK:
		weight = cf.get_value("rider", "weight", 75.0)
		quality = cf.get_value("gfx", "quality", 1)

func _save_settings() -> void:
	var cf := ConfigFile.new()
	cf.load("user://settings.cfg")
	cf.set_value("rider", "weight", weight)
	cf.set_value("gfx", "quality", quality)
	cf.save("user://settings.cfg")

# ---------------- UI ----------------
func _panel_style(alpha := 0.72) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.05, 0.07, 0.1, alpha)
	sb.set_corner_radius_all(14)
	sb.content_margin_left = 18
	sb.content_margin_right = 18
	sb.content_margin_top = 14
	sb.content_margin_bottom = 14
	return sb

func _label(t: String, size := 20, col := Color.WHITE) -> Label:
	var l := Label.new()
	l.text = t
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", col)
	return l

func _button(t: String, cb: Callable, size := 22, accent := false) -> Button:
	var b := Button.new()
	b.text = t
	b.add_theme_font_size_override("font_size", size)
	b.custom_minimum_size = Vector2(0, 54)
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.95, 0.75, 0.1) if accent else Color(0.18, 0.22, 0.28)
	sb.set_corner_radius_all(10)
	sb.content_margin_left = 16
	sb.content_margin_right = 16
	b.add_theme_stylebox_override("normal", sb)
	var sh := sb.duplicate()
	sh.bg_color = sb.bg_color.lightened(0.15)
	b.add_theme_stylebox_override("hover", sh)
	b.add_theme_stylebox_override("pressed", sh)
	if accent:
		b.add_theme_color_override("font_color", Color(0.08, 0.08, 0.08))
		b.add_theme_color_override("font_hover_color", Color(0.08, 0.08, 0.08))
		b.add_theme_color_override("font_pressed_color", Color(0.08, 0.08, 0.08))
	b.pressed.connect(cb)
	return b

func _build_ui() -> void:
	ui = CanvasLayer.new()
	add_child(ui)
	# --- startscherm ---
	home = Control.new()
	home.set_anchors_preset(Control.PRESET_FULL_RECT)
	ui.add_child(home)
	var bg := ColorRect.new()
	bg.color = Color(0.06, 0.08, 0.11)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	home.add_child(bg)
	var center := CenterContainer.new()
	center.set_anchors_preset(Control.PRESET_FULL_RECT)
	home.add_child(center)
	var pc := PanelContainer.new()
	pc.add_theme_stylebox_override("panel", _panel_style(0.0))
	pc.custom_minimum_size = Vector2(620, 0)
	center.add_child(pc)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	pc.add_child(v)
	v.add_child(_label("Cyclecircle", 46, Color(0.98, 0.8, 0.15)))
	v.add_child(_label("Passo dello Stelvio  ·  Prato → Passo  ·  24,3 km  ·  1.850 hm", 20, Color(0.85, 0.88, 0.92)))
	v.add_child(_label("Echte hoogte (LiDAR), luchtfoto's en 30.000 bomen op hun echte plek.", 16, Color(0.6, 0.65, 0.7)))
	v.add_child(HSeparator.new())
	bike_status = _label("Fiets: niet verbonden", 20)
	v.add_child(bike_status)
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 10)
	v.add_child(hb)
	hb.add_child(_button("Zoek fiets", _on_scan))
	var last: String = ble.last_address()
	if last != "":
		hb.add_child(_button("Laatste fiets", func(): _connect(last, "")))
	hb.add_child(_button("Demo zonder fiets", _on_demo))
	dev_box = VBoxContainer.new()
	v.add_child(dev_box)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 14)
	v.add_child(row)
	row.add_child(_label("Grafisch", 20))
	quality_btn = OptionButton.new()
	quality_btn.add_theme_font_size_override("font_size", 20)
	for q in ["Laag (snel)", "Middel", "Hoog (mooist)"]:
		quality_btn.add_item(q)
	quality_btn.selected = quality
	quality_btn.item_selected.connect(func(i): quality = i; _save_settings())
	row.add_child(quality_btn)
	row.add_child(_label("   Gewicht (kg)", 20))
	weight_spin = SpinBox.new()
	weight_spin.min_value = 35
	weight_spin.max_value = 160
	weight_spin.value = weight
	weight_spin.value_changed.connect(func(x): weight = x; _save_settings())
	row.add_child(weight_spin)
	v.add_child(_button("Start de klim", _start_ride, 26, true))
	ble_log = _label("", 13, Color(0.55, 0.6, 0.66))
	ble_log.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	ble_log.custom_minimum_size = Vector2(600, 0)
	v.add_child(ble_log)
	if not ble.available():
		v.add_child(_label("Bluetooth werkt alleen in de Android-app. Hier kan je de demo rijden.", 15, Color(0.6, 0.65, 0.7)))
	# --- laden ---
	loading = Control.new()
	loading.set_anchors_preset(Control.PRESET_FULL_RECT)
	loading.visible = false
	ui.add_child(loading)
	var lbg := ColorRect.new()
	lbg.color = Color(0.06, 0.08, 0.11)
	lbg.set_anchors_preset(Control.PRESET_FULL_RECT)
	loading.add_child(lbg)
	var lc := CenterContainer.new()
	lc.set_anchors_preset(Control.PRESET_FULL_RECT)
	loading.add_child(lc)
	var lv := VBoxContainer.new()
	lv.custom_minimum_size = Vector2(520, 0)
	lc.add_child(lv)
	lv.add_child(_label("Passo dello Stelvio wordt opgebouwd…", 24))
	load_bar = ProgressBar.new()
	load_bar.custom_minimum_size = Vector2(500, 26)
	load_bar.max_value = 1.0
	lv.add_child(load_bar)
	load_text = _label("", 18, Color(0.7, 0.75, 0.8))
	lv.add_child(load_text)
	# --- HUD ---
	hud = Control.new()
	hud.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud.visible = false
	ui.add_child(hud)
	var stats := PanelContainer.new()
	stats.add_theme_stylebox_override("panel", _panel_style())
	stats.position = Vector2(16, 16)
	hud.add_child(stats)
	var g := GridContainer.new()
	g.columns = 2
	g.add_theme_constant_override("h_separation", 22)
	g.add_theme_constant_override("v_separation", 2)
	stats.add_child(g)
	for k in [["power", "W", Color(1, 0.82, 0.2)], ["speed", "km/u", Color.WHITE], ["cad", "rpm", Color(0.6, 0.85, 1)], ["hr", "bpm", Color(1, 0.45, 0.45)], ["time", "", Color.WHITE], ["dist", "km", Color.WHITE]]:
		var cell := VBoxContainer.new()
		cell.add_theme_constant_override("separation", -6)
		var val := _label("0", 40, k[2])
		cell.add_child(val)
		cell.add_child(_label(k[1] if k[1] != "" else "tijd", 14, Color(0.65, 0.7, 0.75)))
		g.add_child(cell)
		lbl[k[0]] = val
	var gb := PanelContainer.new()
	gb.add_theme_stylebox_override("panel", _panel_style())
	gb.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	gb.position = Vector2(-250, 16)
	gb.custom_minimum_size = Vector2(230, 0)
	hud.add_child(gb)
	var gv := VBoxContainer.new()
	gv.add_theme_constant_override("separation", -4)
	gb.add_child(gv)
	lbl["grade"] = _label("0.0 %", 44, Color.WHITE)
	gv.add_child(lbl["grade"])
	lbl["togo"] = _label("", 16, Color(0.75, 0.8, 0.85))
	gv.add_child(lbl["togo"])
	lbl["alt"] = _label("", 16, Color(0.75, 0.8, 0.85))
	gv.add_child(lbl["alt"])
	lbl["street"] = _label("", 16, Color(0.95, 0.9, 0.7))
	lbl["street"].set_anchors_preset(Control.PRESET_CENTER_TOP)
	lbl["street"].position = Vector2(-160, 20)
	hud.add_child(lbl["street"])
	var btns := HBoxContainer.new()
	btns.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	btns.position = Vector2(-250, 160)
	btns.add_theme_constant_override("separation", 8)
	hud.add_child(btns)
	btns.add_child(_button("Camera", func(): cam_mode = (cam_mode + 1) % 3, 18))
	btns.add_child(_button("Pauze", _toggle_pause, 18))
	demo_box = HBoxContainer.new()
	demo_box.set_anchors_preset(Control.PRESET_CENTER_LEFT)
	demo_box.position = Vector2(16, 40)
	demo_box.add_theme_constant_override("separation", 8)
	hud.add_child(demo_box)
	demo_box.add_child(_button("−25 W", func(): ble.demo_target = maxf(0, ble.demo_target - 25), 18))
	demo_box.add_child(_button("+25 W", func(): ble.demo_target = minf(600, ble.demo_target + 25), 18))
	var vig := ColorRect.new()
	vig.set_anchors_preset(Control.PRESET_FULL_RECT)
	vig.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var vm := ShaderMaterial.new()
	vm.shader = preload("res://shaders/vignette.gdshader")
	vig.material = vm
	hud.add_child(vig)
	hud.move_child(vig, 0)
	profile = preload("res://scripts/profile.gd").new()
	profile.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	profile.offset_top = -120
	profile.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud.add_child(profile)
	# --- pauze ---
	pause_panel = _overlay("Pauze", [["Verder fietsen", _toggle_pause], ["Stoppen en terug naar menu", _quit_ride]])
	finish_panel = _overlay("Passo dello Stelvio bereikt!", [["Terug naar menu", _quit_ride]])

func _overlay(title: String, items: Array) -> Control:
	var c := CenterContainer.new()
	c.set_anchors_preset(Control.PRESET_FULL_RECT)
	c.visible = false
	ui.add_child(c)
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", _panel_style(0.86))
	p.custom_minimum_size = Vector2(460, 0)
	c.add_child(p)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	p.add_child(v)
	v.add_child(_label(title, 30, Color(0.98, 0.8, 0.15)))
	var info := _label("", 20)
	info.name = "Info"
	v.add_child(info)
	for it in items:
		v.add_child(_button(it[0], it[1]))
	return c

func _on_scan() -> void:
	if not ble.available():
		bike_status.text = "Bluetooth werkt alleen in de Android-app (plugin niet geladen)."
		return
	_auto_tried = false
	ble.demo = false
	ble.scan()
	bike_status.text = "Fiets zoeken… (trap even zodat hij wakker wordt)"

func _on_demo() -> void:
	ble.demo = true
	ble.stop_scan()
	bike_status.text = "Demo: vermogen met de knoppen −25 W / +25 W"

func _connect(addr: String, name: String) -> void:
	ble.demo = false
	ble.stop_scan()
	ble.connect_to(addr)
	ble.save_address(addr, name)
	bike_status.text = "Verbinden met " + (name if name != "" else addr) + "…"

var _dev_shown := ""
func _refresh_devices() -> void:
	var key := JSON.stringify(ble.devices)
	if key == _dev_shown:
		return
	_dev_shown = key
	for c in dev_box.get_children():
		c.queue_free()
	var list: Array = ble.devices.duplicate()
	list.sort_custom(func(a, b): return int(a.get("bike", 0)) > int(b.get("bike", 0)) or (int(a.get("bike", 0)) == int(b.get("bike", 0)) and int(a.get("r", -200)) > int(b.get("r", -200))))
	for d in list.slice(0, 6):
		var n: String = d.get("n", "")
		var a: String = d.get("a", "")
		var t := (n if n != "" else "Onbekend toestel") + "   (" + str(d.get("r", "")) + " dBm)"
		if int(d.get("bike", 0)) == 1:
			t = "Fiets · " + t
		if int(d.get("known", 0)) == 1:
			t = t.replace("(-1 dBm)", "(gekoppeld)")
		dev_box.add_child(_button(t, func(): _connect(a, n), 18))

# ---------------- rit ----------------
func _start_ride() -> void:
	ble.stop_scan()
	if not ble.connected:
		ble.demo = true
	home.visible = false
	loading.visible = true
	world = WorldScript.new()
	add_child(world)
	world.progress.connect(func(f, t): load_bar.value = f; load_text.text = t)
	await world.load_world(WORLD_DIR, quality)
	rider = RiderScript.new()
	world.add_child(rider)
	rider.build()
	cam = Camera3D.new()
	cam.fov = 68.0
	cam.near = 0.15
	cam.far = 30000.0
	world.add_child(cam)
	cam.current = true
	var vp := get_viewport()
	vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR if quality == 0 else Viewport.SCALING_3D_MODE_BILINEAR
	vp.scaling_3d_scale = [0.7, 0.9, 1.0][quality]
	vp.msaa_3d = [Viewport.MSAA_DISABLED, Viewport.MSAA_2X, Viewport.MSAA_4X][quality]
	dist = maxf(0.0, shot_at)
	speed = 0.0
	elapsed = 0.0
	energy = 0.0
	climbed = 0.0
	last_y = NAN
	finished = false
	profile.setup(world)
	heading = _dir_at(dist)
	_update_rider(0.0)
	loading.visible = false
	hud.visible = true
	demo_box.visible = ble.demo
	riding = true
	if shot_at >= 0.0:
		_take_shots()

func _take_shots() -> void:
	# testmodus: een paar frames laten opbouwen, dan schermafdruk en stoppen
	for sd in shot_list:
		dist = sd
		_update_rider(0.0)
		for i in 400:
			if not nostream:
				world.update_streaming(cam.global_position)
			await get_tree().process_frame
			if i > 30 and not world.streaming_busy():
				break
		await RenderingServer.frame_post_draw
		var img := get_viewport().get_texture().get_image()
		img.save_png("/tmp/shots/shot_%d_c%d.png" % [int(sd), cam_mode])
		print("SHOT ", sd, " cam ", cam.global_position, " rider ", rider.global_position, " h_cam ", world.height_at(cam.global_position.x, cam.global_position.z), " h_rider ", world.height_at(rider.global_position.x, rider.global_position.z), " heading ", heading)
	get_tree().quit()

func _toggle_pause() -> void:
	paused = not paused
	pause_panel.visible = paused
	(pause_panel.find_child("Info", true, false) as Label).text = _summary()

func _quit_ride() -> void:
	riding = false
	paused = false
	pause_panel.visible = false
	finish_panel.visible = false
	hud.visible = false
	if world:
		world.queue_free()
		world = null
	home.visible = true

func _summary() -> String:
	var avg := energy / maxf(1.0, elapsed)
	return "Afstand %.2f km\nTijd %s\nGemiddeld %d W\nGeklommen %d m" % [dist / 1000.0, _fmt_time(elapsed), int(avg), int(climbed)]

func _fmt_time(t: float) -> String:
	var s := int(t)
	return "%d:%02d:%02d" % [s / 3600, (s / 60) % 60, s % 60] if s >= 3600 else "%d:%02d" % [s / 60, s % 60]

func _physics(dt: float) -> void:
	var P := ble.power
	var g := world.grade_at(dist)
	var th := atan(g)
	var m := weight + bike_kg
	var v := maxf(speed, 0.6)
	var F := P / v - 0.5 * 1.2 * 0.32 * speed * speed - m * 9.81 * (0.0045 * cos(th) + sin(th))
	speed = maxf(0.0, speed + F / (m + 1.5) * dt)
	if P < 1.0 and speed < 0.3:
		speed = 0.0
	dist += speed * dt
	energy += P * dt
	elapsed += dt
	var y := world.pos_at(dist).y
	if not is_nan(last_y) and y > last_y:
		climbed += y - last_y
	last_y = y
	if dist >= world.length - 1.0 and not finished:
		finished = true
		dist = world.length - 1.0
		(finish_panel.find_child("Info", true, false) as Label).text = _summary()
		finish_panel.visible = true

func _dir_at(d: float) -> Vector3:
	var a: Vector3 = world.pos_at(d - 4.0)
	var b: Vector3 = world.pos_at(d + 4.0)
	var f := Vector3(b.x - a.x, 0, b.z - a.z)
	return f.normalized() if f.length() > 0.01 else heading

func _update_rider(dt: float) -> void:
	var target := _dir_at(dist)
	heading = target if dt == 0.0 else heading.slerp(target, clampf(dt * 4.0, 0.0, 1.0)).normalized()
	var right := heading.cross(Vector3.UP).normalized()
	var p: Vector3 = world.pos_at(dist) + right * 1.5
	var g := world.grade_at(dist)
	var fwd := (heading + Vector3(0, g, 0)).normalized()
	rider.global_transform = Transform3D(Basis.looking_at(fwd, Vector3.UP), p)
	rider.animate(dt, ble.cadence, speed)
	# camera
	var look_ahead: Vector3 = world.pos_at(dist + 12.0) + right * 1.2
	var cp: Vector3
	var target_look: Vector3
	match cam_mode:
		0:
			# achter de renner, en altijd boven het terrein (haarspeldbochten tegen de helling)
			cp = p - heading * 5.0 + right * 0.3 + Vector3(0, 2.1, 0)
			var gh := world.height_at(cp.x, cp.z)
			cp.y = maxf(cp.y, gh + 1.6)
			var mid := (cp + p) * 0.5
			cp.y = maxf(cp.y, world.height_at(mid.x, mid.z) + 2.0)
			target_look = (p + heading * 7.0).lerp(look_ahead, 0.35) + Vector3(0, 1.0, 0)
		1:
			# ooghoogte zoals een fietsvideo, met lichte deining op het ritme van de trapbeweging
			var bob := sin(rider.crank * 2.0) * 0.012 * minf(1.0, ble.cadence / 60.0)
			var sway := sin(rider.crank) * 0.018 * minf(1.0, ble.power / 250.0)
			cp = p + Vector3(0, 1.62 + bob, 0) + heading * 0.15 + right * sway
			var ahead: Vector3 = world.pos_at(dist + 22.0) + right * 1.2
			target_look = (p + heading * 22.0).lerp(ahead, 0.55) + Vector3(0, 1.2, 0)
		3:
			cp = p + Vector3(0, 700, 1)
			target_look = p
		_:
			cp = p - heading * 9.0 + right * 3.5 + Vector3(0, 4.0, 0)
			cp.y = maxf(cp.y, world.height_at(cp.x, cp.z) + 2.0)
			target_look = p + Vector3(0, 0.8, 0) + heading * 3.0
	if dt == 0.0:
		cam.global_position = cp
	else:
		cam.global_position = cam.global_position.lerp(cp, clampf(dt * 5.0, 0.0, 1.0))
	cam.look_at(target_look, Vector3.UP)
	rider.visible = cam_mode != 1
	if world.sun:
		# schaduwbereik volgt de camera vanzelf; zon iets mee draaien is niet nodig
		pass

func _process(dt: float) -> void:
	if home.visible and ble.available():
		_refresh_devices()
		var lg: Array = ble.state.get("log", [])
		ble_log.text = "Bluetooth-logboek:\n" + "\n".join(lg.slice(maxi(0, lg.size() - 6))) if lg.size() > 0 else ""
		# de Sense-fiets (HaoBoo) meteen verbinden zodra hij gevonden is
		if not _auto_tried and not ble.connected and str(ble.state.get("st", "")) == "scanning":
			for d in ble.devices:
				var nm := str(d.get("n", "")).to_lower()
				if nm.begins_with("haoboo") or nm.begins_with("sense"):
					_auto_tried = true
					_connect(str(d.get("a", "")), str(d.get("n", "")))
					break
		if ble.connected:
			bike_status.text = "Fiets: verbonden met " + str(ble.state.get("name", "")) + "  ·  " + str(int(ble.power)) + " W  ·  " + str(int(ble.cadence)) + " rpm"
		elif ble.status_text != "":
			bike_status.text = "Fiets: " + ble.status_text
	if not riding or world == null:
		return
	dt = minf(dt, 0.1)
	if not paused and not finished:
		_physics(dt)
	_update_rider(dt if not paused else 0.0001)
	_stream_t -= dt
	if _stream_t <= 0.0:
		_stream_t = 0.5
		world.update_streaming(cam.global_position)
	_update_hud()

func _update_hud() -> void:
	_p_hist.append(ble.power)
	if _p_hist.size() > 30:
		_p_hist.pop_front()
	var p3 := 0.0
	for x in _p_hist:
		p3 += x
	p3 /= maxf(1, _p_hist.size())
	lbl["power"].text = str(int(round(p3)))
	lbl["speed"].text = "%.1f" % (speed * 3.6)
	lbl["cad"].text = str(int(round(ble.cadence)))
	lbl["hr"].text = str(ble.hr) if ble.hr > 0 else "–"
	lbl["time"].text = _fmt_time(elapsed)
	lbl["dist"].text = "%.2f" % (dist / 1000.0)
	var g := world.grade_at(dist) * 100.0
	lbl["grade"].text = "%.1f %%" % g
	lbl["grade"].add_theme_color_override("font_color", _grade_color(g))
	var p: Vector3 = world.pos_at(dist)
	var top: Vector3 = world.pos_at(world.length)
	lbl["togo"].text = "Nog %.1f km tot de pas" % ((world.length - dist) / 1000.0)
	lbl["alt"].text = "Hoogte %d m  ·  nog %d hm" % [int(p.y), int(maxf(0.0, top.y - p.y))]
	lbl["street"].text = _place_name()
	profile.pos = dist
	profile.queue_redraw()

func _place_name() -> String:
	var i: int = world.idx_at(dist)
	var best := ""
	for w in world.meta["wp"]:
		if int(w["i"]) <= i:
			best = w["n"]
	for h in world.meta["hairpins"]:
		if absi(int(h[0]) - i) < 40:
			return "Tornante %d" % int(h[1])
	return best

static func _grade_color(g: float) -> Color:
	if g < -2.0:
		return Color(0.4, 0.7, 1.0)
	if g < 2.0:
		return Color.WHITE
	if g < 5.0:
		return Color(1.0, 0.85, 0.3)
	if g < 8.0:
		return Color(1.0, 0.6, 0.2)
	return Color(1.0, 0.35, 0.35)

func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_GO_BACK_REQUEST:
		if riding and not paused:
			_toggle_pause()
		elif riding:
			_quit_ride()
