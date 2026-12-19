extends Node
## Cyclecircle voor Android: menu, rit, fysica, camera en HUD.

const WorldScript := preload("res://scripts/world.gd")
const RiderScript := preload("res://scripts/rider.gd")
const BleScript := preload("res://scripts/ble.gd")
## Werelden: map, titel, korte uitleg, rondje of klim
const WORLDS := [
	["stelvio", "Passo dello Stelvio", "Prato → Passo · 24,3 km · 1.850 hm · LiDAR, luchtfoto's en 30.000 echte bomen", "Echte bergen"],
	["ventoux", "Mont Ventoux", "Bédoin → top en terug · 54 km · IGN-luchtfoto's", "Echte bergen"],
	["sinttruiden", "Sint-Truiden", "Rondje van 6,9 km langs Grote Markt en Stayen · gebouwen met echte daken (LiDAR)", "Haspengouw"],
	["haspengouw", "Haspengouw", "Lus van 44,6 km door de fruitstreek", "Haspengouw"],
	["tongeren", "Sint-Truiden – Tongeren", "49,8 km naar de oudste stad van België en terug", "Haspengouw"],
	["muur", "Muur van Geraardsbergen", "Lus van 2,2 km over de kasseien naar de kapel", "Klassiekers"],
	["ronde", "Ronde van Vlaanderen", "34,7 km met Oude Kwaremont en Paterberg", "Klassiekers"],
	["huy", "Mur de Huy", "5,4 km · de muur van de Waalse Pijl", "Klassiekers"],
	["redoute", "La Redoute", "7,3 km · Luik–Bastenaken–Luik", "Klassiekers"],
	["cauberg", "Cauberg", "6,8 km · Valkenburg, Amstel Gold Race", "Klassiekers"],
]
var world_id := "stelvio"
var world_btns := {}
var title_lbl: Label
var sub_lbl: Label
var load_title: Label
var laps := 0
## Gangmakers zoals in de web-app: [naam, W/kg, truikleur]
const BOTS := [["Kanarie", 2.2, Color(1.0, 0.83, 0.0)], ["Haspengouwer", 2.8, Color(0.84, 0.15, 0.24)], ["Borgloonse Bergkoning", 3.5, Color(0.11, 0.11, 0.11)]]
var bots_on := true
var bots: Array = []
var drafting := false
# matchdag op Stayen (gesimuleerde match: 1 speelminuut = 8 s)
var mt := {"min": 0, "home": 0, "away": 0, "goal_at": -99.0, "last": "", "offset": 0.0}
var _crowd: AudioStreamPlayer
var _fx: AudioStreamPlayer
var _chant_t := 12.0
var _welcomed := false
var _t := 0.0
var wo := CCWorkout.new()
var wo_id := ""
var ftp := 200.0
var wo_btn: OptionButton
var ftp_spin: SpinBox
var wo_panel: Control
var wo_bar: Control
var toast_lbl: Label
var _toast_t := 0.0
var rides_panel: Control
var max_p := 0.0
var _beep_player: AudioStreamPlayer
var _beep_left := 0.0
var _voice := ""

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
		if a.begins_with("--wo="):
			wo_id = a.substr(5)
		if a.begins_with("--world="):
			world_id = a.substr(8)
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
		world_id = cf.get_value("ride", "world", "stelvio")
		ftp = cf.get_value("rider", "ftp", 200.0)
		bots_on = cf.get_value("ride", "bots", true)
	if not _has_world(world_id):
		world_id = "stelvio"

func _save_settings() -> void:
	var cf := ConfigFile.new()
	cf.load("user://settings.cfg")
	cf.set_value("rider", "weight", weight)
	cf.set_value("gfx", "quality", quality)
	cf.set_value("ride", "world", world_id)
	cf.set_value("rider", "ftp", ftp)
	cf.set_value("ride", "bots", bots_on)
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
	var margin := MarginContainer.new()
	margin.set_anchors_preset(Control.PRESET_FULL_RECT)
	for side in ["left", "right", "top", "bottom"]:
		margin.add_theme_constant_override("margin_" + side, 28)
	home.add_child(margin)
	var cols := HBoxContainer.new()
	cols.add_theme_constant_override("separation", 34)
	margin.add_child(cols)
	# links: wereldkeuze
	var lv0 := VBoxContainer.new()
	lv0.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lv0.size_flags_stretch_ratio = 0.9
	lv0.add_theme_constant_override("separation", 8)
	cols.add_child(lv0)
	lv0.add_child(_label("Cyclecircle", 46, Color(0.98, 0.8, 0.15)))
	lv0.add_child(_label("Kies je rit", 20, Color(0.65, 0.7, 0.75)))
	var sc := ScrollContainer.new()
	sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	lv0.add_child(sc)
	var wl := VBoxContainer.new()
	wl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	wl.add_theme_constant_override("separation", 6)
	sc.add_child(wl)
	var group := ""
	for w in WORLDS:
		if not _has_world(w[0]):
			continue
		if w[3] != group:
			group = w[3]
			wl.add_child(_label(group, 16, Color(0.98, 0.8, 0.15)))
		var wid: String = w[0]
		var b := _button(w[1], func(): _pick_world(wid), 21)
		b.toggle_mode = true
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		wl.add_child(b)
		world_btns[wid] = b
	# rechts: fiets, instellingen, start
	var center := CenterContainer.new()
	center.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	cols.add_child(center)
	var pc := PanelContainer.new()
	pc.add_theme_stylebox_override("panel", _panel_style(0.0))
	pc.custom_minimum_size = Vector2(620, 0)
	center.add_child(pc)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	pc.add_child(v)
	title_lbl = _label("", 34, Color.WHITE)
	v.add_child(title_lbl)
	sub_lbl = _label("", 17, Color(0.7, 0.75, 0.8))
	sub_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	sub_lbl.custom_minimum_size = Vector2(600, 0)
	v.add_child(sub_lbl)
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
	var row2 := HBoxContainer.new()
	row2.add_theme_constant_override("separation", 14)
	v.add_child(row2)
	row2.add_child(_label("Training", 20))
	wo_btn = OptionButton.new()
	wo_btn.add_theme_font_size_override("font_size", 20)
	wo_btn.add_item("Vrij rijden")
	for w in CCWorkout.builtin():
		wo_btn.add_item(w["name"])
	wo_btn.item_selected.connect(func(i): wo_id = "" if i == 0 else CCWorkout.builtin()[i - 1]["id"])
	row2.add_child(wo_btn)
	row2.add_child(_label("   FTP (W)", 20))
	ftp_spin = SpinBox.new()
	ftp_spin.min_value = 80
	ftp_spin.max_value = 500
	ftp_spin.value = ftp
	ftp_spin.value_changed.connect(func(x): ftp = x; _save_settings())
	row2.add_child(ftp_spin)
	var bc := CheckButton.new()
	bc.text = "Gangmakers"
	bc.add_theme_font_size_override("font_size", 20)
	bc.button_pressed = bots_on
	bc.toggled.connect(func(on): bots_on = on; _save_settings())
	row2.add_child(bc)
	var row3 := HBoxContainer.new()
	row3.add_theme_constant_override("separation", 10)
	v.add_child(row3)
	var sb := _button("Start de rit", _start_ride, 26, true)
	sb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row3.add_child(sb)
	row3.add_child(_button("Mijn ritten", _show_rides, 22))
	if _has_world("sinttruiden"):
		v.add_child(_button("Matchdag op Stayen (Sint-Truiden, vlak voor het stadion)", _go_stayen, 20))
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
	load_title = _label("", 24)
	lv.add_child(load_title)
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
	wo_panel = PanelContainer.new()
	wo_panel.add_theme_stylebox_override("panel", _panel_style())
	wo_panel.set_anchors_preset(Control.PRESET_CENTER_TOP)
	wo_panel.position = Vector2(-230, 52)
	wo_panel.custom_minimum_size = Vector2(460, 0)
	wo_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud.add_child(wo_panel)
	var wv := VBoxContainer.new()
	wv.add_theme_constant_override("separation", 2)
	wo_panel.add_child(wv)
	var wh := HBoxContainer.new()
	wh.add_theme_constant_override("separation", 18)
	wv.add_child(wh)
	lbl["wo_target"] = _label("", 40, Color(1, 0.82, 0.2))
	wh.add_child(lbl["wo_target"])
	var wv2 := VBoxContainer.new()
	wv2.add_theme_constant_override("separation", -4)
	wh.add_child(wv2)
	lbl["wo_name"] = _label("", 18, Color.WHITE)
	wv2.add_child(lbl["wo_name"])
	lbl["wo_left"] = _label("", 18, Color(0.75, 0.8, 0.85))
	wv2.add_child(lbl["wo_left"])
	wo_bar = preload("res://scripts/wobar.gd").new()
	wo_bar.custom_minimum_size = Vector2(440, 46)
	wo_bar.wo = wo
	wv.add_child(wo_bar)
	toast_lbl = _label("", 22, Color.WHITE)
	toast_lbl.set_anchors_preset(Control.PRESET_CENTER)
	toast_lbl.position = Vector2(-300, -140)
	toast_lbl.custom_minimum_size = Vector2(600, 0)
	toast_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	toast_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	toast_lbl.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.8))
	toast_lbl.add_theme_constant_override("outline_size", 6)
	hud.add_child(toast_lbl)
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
	finish_panel = _overlay("Aangekomen!", [["Terug naar menu", _quit_ride]])
	rides_panel = _overlay("Mijn ritten", [["Sluiten", func(): rides_panel.visible = false]])
	_beep_player = AudioStreamPlayer.new()
	var gen := AudioStreamGenerator.new()
	gen.mix_rate = 22050.0
	gen.buffer_length = 0.3
	_beep_player.stream = gen
	add_child(_beep_player)
	_crowd = AudioStreamPlayer.new()
	var cs: AudioStreamWAV = load("res://snd/crowd.wav")
	cs.loop_mode = AudioStreamWAV.LOOP_FORWARD
	cs.loop_begin = 0
	cs.loop_end = cs.data.size() / 2
	_crowd.stream = cs
	add_child(_crowd)
	_fx = AudioStreamPlayer.new()
	add_child(_fx)
	var voices := DisplayServer.tts_get_voices_for_language("nl")
	if voices.size() > 0:
		_voice = voices[0]
	_pick_world(world_id)

var start_at := 0.0
func _go_stayen() -> void:
	_pick_world("sinttruiden")
	start_at = 4350.0
	_start_ride()

func _has_world(id: String) -> bool:
	return FileAccess.file_exists("res://data/%s/meta.json" % id)

func _world_info(id: String) -> Array:
	for w in WORLDS:
		if w[0] == id:
			return w
	return WORLDS[0]

func _pick_world(id: String) -> void:
	world_id = id
	for k in world_btns:
		world_btns[k].button_pressed = k == id
	var w := _world_info(id)
	title_lbl.text = w[1]
	sub_lbl.text = w[2]
	_save_settings()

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
	var tl := _label(title, 30, Color(0.98, 0.8, 0.15))
	tl.name = "Title"
	v.add_child(tl)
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
	load_title.text = _world_info(world_id)[1] + " wordt opgebouwd…"
	await world.load_world("res://data/" + world_id, quality)
	(finish_panel.find_child("Title", true, false) as Label).text = ("Top bereikt!" if world.alpine else "Aangekomen!")
	rider = RiderScript.new()
	world.add_child(rider)
	rider.build()
	bots.clear()
	if bots_on:
		for i in BOTS.size():
			var b: Array = BOTS[i]
			var r: CCRider = RiderScript.new()
			world.add_child(r)
			r.build(b[2])
			var tag := Label3D.new()
			tag.text = "%s · %s W/kg" % [b[0], str(b[1]).replace(".", ",")]
			tag.billboard = BaseMaterial3D.BILLBOARD_ENABLED
			tag.font_size = 40
			tag.pixel_size = 0.006
			tag.outline_size = 10
			tag.no_depth_test = true
			tag.position = Vector3(0, 2.3, 0)
			r.add_child(tag)
			bots.append({"r": r, "tag": tag, "wkg": b[1], "dist": 0.0, "speed": 0.0, "ph": randf() * 100.0})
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
	dist = maxf(0.0, shot_at) if shot_at >= 0.0 else start_at
	start_at = 0.0
	for i in bots.size():
		bots[i]["dist"] = dist + 25.0 + i * 30.0
		bots[i]["speed"] = 0.0
	speed = 0.0
	elapsed = 0.0
	energy = 0.0
	climbed = 0.0
	last_y = NAN
	finished = false
	laps = 0
	max_p = 0.0
	wo = CCWorkout.new()
	wo_bar.wo = wo
	for w in CCWorkout.builtin():
		if w["id"] == wo_id:
			wo.start(w, ftp)
	wo_panel.visible = wo.active()
	_toast_t = 0.0
	toast_lbl.text = ""
	_welcomed = false
	mt = {"min": 0, "home": 0, "away": 0, "goal_at": -99.0, "last": "", "offset": randf_range(10.0, 60.0) * 8.0}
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

func _save_ride() -> void:
	if elapsed < 60.0 or world == null:
		return
	CCRides.add({"date": Time.get_datetime_string_from_system(false, true), "world": _world_info(world_id)[1], "dist": snappedf(dist, 1.0), "time": int(elapsed),
		"avg": int(energy / maxf(1.0, elapsed)), "max": int(max_p), "climb": int(climbed), "kj": int(energy / 1000.0), "wo": wo.cur.get("name", "")})

func _show_rides() -> void:
	var all := CCRides.load_all()
	var lines := []
	var tot_d := 0.0
	var tot_t := 0
	for r in all:
		tot_d += float(r["dist"])
		tot_t += int(r["time"])
	all.reverse()
	for r in all.slice(0, 12):
		lines.append("%s   %s   %.1f km   %s   %d W gem.%s" % [str(r["date"]).substr(0, 10), r["world"], float(r["dist"]) / 1000.0, _fmt_time(r["time"]), int(r["avg"]), ("   · " + str(r["wo"])) if str(r.get("wo", "")) != "" else ""])
	var info := (rides_panel.find_child("Info", true, false) as Label)
	info.add_theme_font_size_override("font_size", 17)
	info.text = ("Totaal: %d ritten · %.0f km · %s\n\n" % [all.size(), tot_d / 1000.0, _fmt_time(tot_t)] + "\n".join(lines)) if all.size() > 0 else "Nog geen ritten. Ritten langer dan een minuut worden hier bewaard."
	rides_panel.visible = true

func _quit_ride() -> void:
	_save_ride()
	_crowd.stop()
	_fx.stop()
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
	_t += dt
	drafting = false
	for b in bots:
		var gap: float = b["dist"] - dist
		if gap > 0.8 and gap < 7.0:
			drafting = true
	speed = _step(P, speed, dist, weight + bike_kg, 0.22 if drafting else 0.32, dt)
	dist += speed * dt
	for b in bots:
		var bp: float = b["wkg"] * 72.0 * (1.0 + sin((_t + b["ph"]) * 0.2) * 0.06)
		b["speed"] = _step(bp, b["speed"], b["dist"], 82.0, 0.32, dt)
		b["dist"] += b["speed"] * dt
		if world.loop:
			if b["dist"] - dist > world.length / 2.0:
				b["dist"] -= world.length
			if dist - b["dist"] > world.length / 2.0:
				b["dist"] += world.length
		else:
			b["dist"] = minf(b["dist"], world.length - 2.0)
	energy += P * dt
	max_p = maxf(max_p, P)
	wo.tick(dt, P, P > 5.0)
	elapsed += dt
	var y := world.pos_at(dist).y
	if not is_nan(last_y) and y > last_y:
		climbed += y - last_y
	last_y = y
	if world.loop:
		laps = int(dist / world.length)
	elif dist >= world.length - 1.0 and not finished:
		finished = true
		dist = world.length - 1.0
		(finish_panel.find_child("Info", true, false) as Label).text = _summary()
		finish_panel.visible = true

func _step(P: float, sp: float, d: float, m: float, cda: float, dt: float) -> float:
	var th := atan(world.grade_at(d))
	var v := maxf(sp, 0.6)
	var F := P / v - 0.5 * 1.2 * cda * sp * sp - m * 9.81 * (0.0045 * cos(th) + sin(th))
	sp = maxf(0.0, sp + F / (m + 1.5) * dt)
	if P < 1.0 and sp < 0.3:
		sp = 0.0
	return sp

func _place_bots(dt: float) -> void:
	for b in bots:
		var r: CCRider = b["r"]
		var d: float = b["dist"]
		var a: Vector3 = world.pos_at(d - 4.0)
		var c: Vector3 = world.pos_at(d + 4.0)
		var f := Vector3(c.x - a.x, 0, c.z - a.z).normalized()
		if f.length() < 0.5:
			continue
		var right := f.cross(Vector3.UP).normalized()
		var p: Vector3 = world.pos_at(d) + right * 0.7
		var fwd := (f + Vector3(0, world.grade_at(d), 0)).normalized()
		r.global_transform = Transform3D(Basis.looking_at(fwd, Vector3.UP), p)
		r.animate(dt, (82.0 + b["wkg"] * 3.0) if b["speed"] > 0.3 else 0.0, b["speed"])
		(b["tag"] as Label3D).visible = p.distance_to(cam.global_position) > 9.0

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
		4:
			# testbeeld van het stadion
			var sc: Vector2 = world.stadium.center if world.stadium else Vector2(p.x, p.z)
			cp = Vector3(sc.x + 90, world.height_at(sc.x, sc.y) + 70, sc.y + 150)
			target_look = Vector3(sc.x, world.height_at(sc.x, sc.y), sc.y)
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
	_place_bots(dt if not paused else 0.0)
	_stream_t -= dt
	if _stream_t <= 0.0:
		_stream_t = 0.5
		world.update_streaming(cam.global_position)
	_update_hud()
	_workout_feedback(dt)
	_matchday(dt)

func _play(name: String, db := 0.0) -> void:
	_fx.stream = load("res://snd/%s.wav" % name)
	_fx.volume_db = db
	_fx.play()

func _score_text() -> String:
	var m: int = mt["min"]
	return "STVV %d - %d Bezoekers  ·  %s" % [mt["home"], mt["away"], "rust" if m == 45 else "einde" if m > 90 else str(m) + "'"]

func _matchday(dt: float) -> void:
	if world == null or world.stadium == null:
		if _crowd.playing:
			_crowd.stop()
		return
	var p := rider.global_position
	var sd := Vector2(p.x, p.z).distance_to(world.stadium.center)
	var m := int((_t + mt["offset"]) / 8.0) % 100
	if m < int(mt["min"]):
		mt["home"] = 0
		mt["away"] = 0
	var near := sd < 600.0
	if m != int(mt["min"]):
		mt["min"] = m
		if m > 2 and m <= 90 and _t - mt["goal_at"] > 60.0:
			var r := randf()
			if r < 0.035 or (near and r < 0.12 and mt["home"] == 0):
				_goal("home", near)
			elif r < 0.047:
				_goal("away", near)
	var excite := maxf(0.0, 1.0 - (_t - mt["goal_at"]) / 14.0) if mt["last"] == "home" else 0.0
	world.stadium.set_excite(excite)
	world.stadium.set_score("STVV %d - %d" % [mt["home"], mt["away"]])
	# geluid: geroezemoes luider naarmate je dichterbij komt
	var vol := -6.0 - clampf((sd - 120.0) / 600.0, 0.0, 1.0) * 40.0 + excite * 6.0
	if sd < 900.0 and not paused:
		if not _crowd.playing:
			_crowd.play()
		_crowd.volume_db = vol
	elif _crowd.playing:
		_crowd.stop()
	if near:
		if not _welcomed and sd < 400.0:
			_welcomed = true
			_say("Welkom op Stayen. Allez Kanaries!")
			_toast("Matchdag op Stayen! " + _score_text(), 5.0)
		_chant_t -= dt
		if _chant_t <= 0.0 and not _fx.playing:
			_chant_t = randf_range(18.0, 34.0)
			_play("chant", vol + 2.0)
		lbl["street"].text = "Stayen  ·  " + _score_text()

func _goal(side: String, near: bool) -> void:
	mt[side] += 1
	mt["goal_at"] = _t
	mt["last"] = side
	if not near:
		return
	if side == "home":
		_play("goal", 0.0)
		_toast("GOAL voor STVV! %d - %d" % [mt["home"], mt["away"]], 4.0)
		_say("Goal voor STVV!")
	else:
		_play("groan", -4.0)
		_toast("Tegendoelpunt… %d - %d. Kom op Kanaries!" % [mt["home"], mt["away"]], 3.5)

func _toast(t: String, secs := 4.0) -> void:
	toast_lbl.text = t
	_toast_t = secs

func _say(t: String) -> void:
	if _voice != "":
		DisplayServer.tts_stop()
		DisplayServer.tts_speak(t, _voice, 60, 1.0, 1.05)

func _workout_feedback(dt: float) -> void:
	if _toast_t > 0.0:
		_toast_t -= dt
		if _toast_t <= 0.0:
			toast_lbl.text = ""
	while wo.events.size() > 0:
		var e: String = wo.events.pop_front()
		_toast(e, 5.0)
		_say(e)
	if wo.done and wo.new_ftp() > 0 and int(ftp) != wo.new_ftp():
		ftp = wo.new_ftp()
		ftp_spin.value = ftp
		_save_settings()
	if wo.beeps > 0:
		_beep(0.12 if wo.beeps == 1 else 0.35)
		wo.beeps = 0
	_beep_left = maxf(0.0, _beep_left - dt)
	if wo_panel.visible:
		if wo.active():
			lbl["wo_target"].text = "%d W" % int(round(wo.target()))
			lbl["wo_name"].text = wo.block_name()
			lbl["wo_left"].text = "nog " + _fmt_time(wo.block_left()) + "  ·  totaal " + _fmt_time(maxf(0.0, wo.total() - wo.t))
			var tg := wo.target()
			var pw := float(lbl["power"].text)
			lbl["power"].add_theme_color_override("font_color", Color(0.4, 0.9, 0.5) if absf(pw - tg) <= tg * 0.1 else (Color(0.5, 0.75, 1.0) if pw < tg else Color(1.0, 0.45, 0.35)))
		else:
			lbl["wo_target"].text = "Klaar"
			lbl["wo_name"].text = wo.cur.get("name", "")
			lbl["wo_left"].text = ""
			lbl["power"].add_theme_color_override("font_color", Color(1, 0.82, 0.2))
		wo_bar.queue_redraw()

func _beep(len_s: float) -> void:
	if not _beep_player.playing:
		_beep_player.play()
	var pb := _beep_player.get_stream_playback() as AudioStreamGeneratorPlayback
	if pb == null:
		return
	var n := mini(int(22050 * len_s), pb.get_frames_available())
	for i in n:
		var a := sin(TAU * 880.0 * i / 22050.0) * 0.35 * minf(1.0, (n - i) / 400.0)
		pb.push_frame(Vector2(a, a))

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
	if world.loop:
		lbl["togo"].text = "Ronde %d  ·  nog %.1f km" % [laps + 1, (world.length - fposmod(dist, world.length)) / 1000.0]
		lbl["alt"].text = "Hoogte %d m" % int(p.y) + ("  ·  in de zog" if drafting else "")
	else:
		var top: Vector3 = world.pos_at(world.length)
		lbl["togo"].text = ("Nog %.1f km tot de top" if world.alpine else "Nog %.1f km") % ((world.length - dist) / 1000.0)
		lbl["alt"].text = "Hoogte %d m  ·  nog %d hm" % [int(p.y), int(maxf(0.0, top.y - p.y))] + ("  ·  in de zog" if drafting else "")
	lbl["street"].text = _place_name()
	profile.pos = fposmod(dist, world.length) if world.loop else dist
	profile.queue_redraw()

func _place_name() -> String:
	var i: int = world.idx_at(fposmod(dist, world.length) if world.loop else dist)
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
