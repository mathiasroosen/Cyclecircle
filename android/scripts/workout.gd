class_name CCWorkout
extends RefCounted
## Trainingen met blokken en doelvermogen (zoals js/workout.js in de web-app).
## Blok: [duur s, deel van FTP begin, einde, naam]; bij "abs" zijn het watts.

static func _rep(k: int, blocks: Array) -> Array:
	var out := []
	for i in k:
		for b in blocks:
			out.append([b[0], b[1], b[2], "%s %d/%d" % [b[3], i + 1, k]])
	return out

static func _ramp() -> Array:
	var r := [[300, 100, 100, "Opwarmen"]]
	for w in range(120, 601, 20):
		r.append([60, w, w, "Ramp %d W" % w])
	return r

static func builtin() -> Array:
	return [
		{"id": "rustig", "name": "Rustige duurrit", "info": "Lang en gelijkmatig in zone 2. Goed voor je basis.", "blocks": [[300, 0.5, 0.65, "Opwarmen"], [2100, 0.66, 0.66, "Duur"], [300, 0.6, 0.45, "Uitbollen"]]},
		{"id": "ss", "name": "Sweet spot 3×8", "info": "Drie blokken net onder je drempel. Veel winst voor weinig tijd.", "blocks": [[480, 0.5, 0.75, "Opwarmen"]] + _rep(3, [[480, 0.9, 0.9, "Sweet spot"], [240, 0.55, 0.55, "Herstel"]]) + [[300, 0.6, 0.45, "Uitbollen"]]},
		{"id": "vo2", "name": "VO2max 5×3", "info": "Vijf harde blokjes boven je drempel. Zwaar maar kort.", "blocks": [[600, 0.5, 0.75, "Opwarmen"]] + _rep(5, [[180, 1.15, 1.15, "Vol gas"], [180, 0.5, 0.5, "Herstel"]]) + [[360, 0.6, 0.45, "Uitbollen"]]},
		{"id": "sprint", "name": "Sprintjes 8×30 s", "info": "Acht korte sprints met ruim herstel. Explosiviteit.", "blocks": [[600, 0.5, 0.75, "Opwarmen"]] + _rep(8, [[30, 1.6, 1.6, "Sprint"], [150, 0.5, 0.5, "Herstel"]]) + [[300, 0.6, 0.45, "Uitbollen"]]},
		{"id": "ramp", "name": "FTP-test (ramp)", "info": "Elke minuut 20 W zwaarder tot je niet meer kan. Je FTP is 75% van je beste minuut.", "abs": true, "test": true, "blocks": _ramp()},
	]

var cur: Dictionary = {}
var ftp := 200.0
var t := 0.0
var bi := 0
var in_block := 0.0
var best60 := 0.0
var _win: Array = []
var low_for := 0.0
var done := false
var events: Array[String] = []   # te melden (stem / toast)
var beeps := 0                   # piepjes om af te spelen

func active() -> bool:
	return not cur.is_empty() and not done

func start(w: Dictionary, ftp_w: float) -> void:
	cur = w
	ftp = ftp_w
	t = 0.0
	bi = 0
	in_block = 0.0
	best60 = 0.0
	_win.clear()
	done = false
	events.append("%s. Eerste blok: %s, %s." % [w["name"], w["blocks"][0][3], dur_txt(w["blocks"][0][0])])

func total() -> float:
	var s := 0.0
	for b in cur.get("blocks", []):
		s += b[0]
	return s

func target_at(b: Array, f: float) -> float:
	var k := 1.0 if cur.get("abs", false) else ftp
	return k * (b[1] + (b[2] - b[1]) * f)

func target() -> float:
	if not active():
		return 0.0
	var b: Array = cur["blocks"][bi]
	return target_at(b, clampf(in_block / b[0], 0.0, 1.0))

func block_left() -> float:
	return cur["blocks"][bi][0] - in_block if active() else 0.0

func block_name() -> String:
	return cur["blocks"][bi][3] if active() else ""

## Elke frame tijdens het fietsen. De klok loopt alleen als er getrapt wordt.
func tick(dt: float, power: float, pedalling: bool) -> void:
	if not active() or not pedalling:
		return
	t += dt
	in_block += dt
	_win.append([t, power])
	while _win.size() > 0 and _win[0][0] < t - 60.0:
		_win.pop_front()
	if t > 60.0:
		var s := 0.0
		for x in _win:
			s += x[1]
		best60 = maxf(best60, s / _win.size())
	var b: Array = cur["blocks"][bi]
	var left: float = b[0] - in_block
	var sec := ceili(left)
	if sec <= 3 and sec >= 1 and ceili(left + dt) != sec:
		beeps += 1
	# ramp-test: stoppen als je een halve minuut ver onder het doel zit
	if cur.get("test", false) and bi > 0:
		low_for = low_for + dt if power < target() * 0.7 else 0.0
		if low_for > 15.0:
			_finish()
			return
	if in_block >= b[0]:
		in_block -= b[0]
		bi += 1
		if bi >= cur["blocks"].size():
			_finish()
			return
		var nb: Array = cur["blocks"][bi]
		beeps += 2
		events.append("%s: %d watt, %s." % [nb[3], int(round(target_at(nb, 0.0))), dur_txt(nb[0])])

func _finish() -> void:
	done = true
	if cur.get("test", false):
		if best60 >= 80.0:
			events.append("FTP-test klaar. Je beste minuut was %d watt, je FTP is ongeveer %d watt." % [int(best60), int(best60 * 0.75)])
		else:
			events.append("FTP-test gestopt voor er genoeg gegevens waren.")
	else:
		events.append("Training klaar. Goed gedaan!")

func new_ftp() -> int:
	return int(round(best60 * 0.75)) if cur.get("test", false) and best60 >= 80.0 else 0

static func dur_txt(s: float) -> String:
	var m := int(s) / 60
	var r := int(s) % 60
	if m == 0:
		return "%d seconden" % r
	if r == 0:
		return "%d minuut" % m if m == 1 else "%d minuten" % m
	return "%d min %d s" % [m, r]
