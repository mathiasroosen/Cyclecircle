class_name CCBle
extends Node
## Brug naar de Java-plugin CyclecircleBle (Android). Zonder plugin (pc) kan alleen de demomodus.

var plugin: Object = null
var state := {}
var devices: Array = []
var power := 0.0
var cadence := 0.0
var hr := 0
var connected := false
var status_text := "Niet verbonden"
var demo := false
var demo_target := 180.0
var _t := 0.0
var _poll := 0.0

func _ready() -> void:
	if Engine.has_singleton("CyclecircleBle"):
		plugin = Engine.get_singleton("CyclecircleBle")

func available() -> bool:
	return plugin != null

func scan() -> void:
	if plugin:
		plugin.startScan()

func stop_scan() -> void:
	if plugin:
		plugin.stopScan()

func connect_to(address: String) -> void:
	if plugin:
		plugin.connectDevice(address)

func disconnect_bike() -> void:
	if plugin:
		plugin.disconnectDevice()

func last_address() -> String:
	var cf := ConfigFile.new()
	if cf.load("user://settings.cfg") == OK:
		return cf.get_value("bike", "address", "")
	return ""

func save_address(a: String, n: String) -> void:
	var cf := ConfigFile.new()
	cf.load("user://settings.cfg")
	cf.set_value("bike", "address", a)
	cf.set_value("bike", "name", n)
	cf.save("user://settings.cfg")

func _process(dt: float) -> void:
	_t += dt
	if demo:
		power = maxf(0.0, demo_target + sin(_t * 1.7) * 10.0 + randf_range(-6, 6))
		cadence = 0.0 if demo_target < 5 else minf(115.0, 70.0 + demo_target / 12.0 + sin(_t * 0.6) * 3.0)
		hr = int(70 + demo_target * 0.42)
		return
	if plugin == null:
		return
	_poll -= dt
	if _poll > 0:
		return
	_poll = 0.1
	var s = JSON.parse_string(plugin.getState())
	if s is Dictionary:
		state = s
		connected = s.get("st", "") == "connected"
		status_text = s.get("msg", "")
		# oude waarden laten wegvallen
		power = float(s.get("p", 0)) if float(s.get("pAge", 99999)) < 3500 else 0.0
		cadence = float(s.get("c", 0)) if float(s.get("cAge", 99999)) < 3500 else 0.0
		hr = int(s.get("hr", 0)) if float(s.get("hrAge", 99999)) < 5000 else 0
	var d = JSON.parse_string(plugin.getDevices())
	if d is Array:
		devices = d
