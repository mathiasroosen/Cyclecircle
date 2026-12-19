class_name CCRider
extends Node3D
## Eenvoudige renner op een racefiets, opgebouwd uit vormen. Benen trappen mee met de cadans.

var crank := 0.0
var wheel := 0.0
var _legs := []      # [dij, scheen, voet-zijde]
var _wheels: Array[Node3D] = []
var _crank_node: Node3D
var _torso: Node3D

const WHEEL_R := 0.34
const BB := Vector3(0, 0.29, 0)          # trapas
const SADDLE := Vector3(0, 1.0, 0.18)    # z positief = achteruit
const BAR := Vector3(0, 0.98, -0.56)
const CRANK := 0.172
const THIGH := 0.44
const SHIN := 0.45

func _mat(c: Color, rough := 0.5, metal := 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = rough
	m.metallic = metal
	return m

func _tube(a: Vector3, b: Vector3, r: float, m: Material, parent: Node3D = self) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = r
	cm.bottom_radius = r
	cm.height = 1.0
	cm.radial_segments = 10
	cm.rings = 1
	mi.mesh = cm
	mi.material_override = m
	parent.add_child(mi)
	_place(mi, a, b)
	return mi

func _place(mi: Node3D, a: Vector3, b: Vector3) -> void:
	var d := b - a
	var l := d.length()
	if l < 0.0001:
		return
	var y := d / l
	var x := y.cross(Vector3.FORWARD if absf(y.dot(Vector3.FORWARD)) < 0.9 else Vector3.RIGHT).normalized()
	var z := x.cross(y)
	mi.transform = Transform3D(Basis(x, y * l, z), (a + b) * 0.5)

func _ball(p: Vector3, r: float, m: Material, parent: Node3D = self, sy := 1.0) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = r
	sm.height = r * 2.0 * sy
	sm.radial_segments = 16
	sm.rings = 8
	mi.mesh = sm
	mi.material_override = m
	mi.position = p
	parent.add_child(mi)
	return mi

func build(kit: Color = Color(0.95, 0.8, 0.1)) -> void:
	var frame := _mat(Color(0.08, 0.09, 0.1), 0.35, 0.6)
	var alu := _mat(Color(0.7, 0.7, 0.72), 0.3, 0.9)
	var tyre := _mat(Color(0.05, 0.05, 0.05), 0.8)
	var jersey := _mat(kit, 0.6)
	var shorts := _mat(Color(0.06, 0.06, 0.07), 0.55)
	var skin := _mat(Color(0.86, 0.66, 0.53), 0.6)
	var helmet := _mat(Color(0.95, 0.95, 0.95), 0.35)
	var rear := Vector3(0, WHEEL_R, 0.41)
	var front := Vector3(0, WHEEL_R, -0.6)
	# wielen
	for p in [rear, front]:
		var w := Node3D.new()
		w.position = p
		add_child(w)
		var t := MeshInstance3D.new()
		var tm := TorusMesh.new()
		tm.inner_radius = WHEEL_R - 0.025
		tm.outer_radius = WHEEL_R
		tm.rings = 32
		tm.ring_segments = 8
		t.mesh = tm
		t.material_override = tyre
		t.rotation_degrees = Vector3(0, 0, 90)
		w.add_child(t)
		var rim := MeshInstance3D.new()
		var rm := TorusMesh.new()
		rm.inner_radius = WHEEL_R - 0.06
		rm.outer_radius = WHEEL_R - 0.024
		rm.rings = 32
		rm.ring_segments = 6
		rim.mesh = rm
		rim.material_override = frame
		rim.rotation_degrees = Vector3(0, 0, 90)
		w.add_child(rim)
		for k in 6:
			var a := TAU / 6.0 * k
			_tube(Vector3.ZERO, Vector3(0, sin(a), cos(a)) * (WHEEL_R - 0.05), 0.004, alu, w)
		_wheels.append(w)
	# frame
	var head := Vector3(0, 0.82, -0.5)
	var seat := Vector3(0, 0.86, 0.12)
	_tube(BB, seat, 0.017, frame)
	_tube(BB, head + Vector3(0, -0.12, 0), 0.022, frame)
	_tube(seat, head, 0.016, frame)
	_tube(BB, rear, 0.01, frame)
	_tube(seat, rear, 0.009, frame)
	_tube(head + Vector3(0, -0.12, 0), front, 0.012, frame)
	_tube(head, BAR + Vector3(0, 0, 0.02), 0.014, frame)
	_tube(seat, SADDLE + Vector3(0, -0.02, 0), 0.012, alu)
	_tube(SADDLE + Vector3(0, 0.0, 0.08), SADDLE + Vector3(0, 0.0, -0.16), 0.035, frame)
	_tube(BAR + Vector3(-0.2, 0, 0), BAR + Vector3(0.2, 0, 0), 0.012, frame)
	for sx in [-0.2, 0.2]:
		_tube(BAR + Vector3(sx, 0, 0), BAR + Vector3(sx, -0.12, -0.08), 0.012, frame)
	# trapas en crank
	_crank_node = Node3D.new()
	_crank_node.position = BB
	add_child(_crank_node)
	var ring := MeshInstance3D.new()
	var rc := CylinderMesh.new()
	rc.top_radius = 0.1
	rc.bottom_radius = 0.1
	rc.height = 0.006
	ring.mesh = rc
	ring.material_override = alu
	ring.rotation_degrees = Vector3(0, 0, 90)
	ring.position = Vector3(0.05, 0, 0)
	_crank_node.add_child(ring)
	# renner: romp, hoofd, armen
	_torso = Node3D.new()
	add_child(_torso)
	var hip := SADDLE + Vector3(0, 0.06, 0.02)
	var shoulder := Vector3(0, 1.32, -0.3)
	_tube(hip, shoulder, 0.13, jersey, _torso)
	_ball(hip, 0.15, shorts, _torso, 0.8)
	_ball(shoulder, 0.15, jersey, _torso, 0.75)
	var head_p := shoulder + Vector3(0, 0.15, -0.14)
	_ball(head_p, 0.1, skin, _torso)
	var hm := _ball(head_p + Vector3(0, 0.04, 0.01), 0.125, helmet, _torso, 0.85)
	hm.scale = Vector3(1, 0.85, 1.2)
	for sx in [-0.19, 0.19]:
		var sh := shoulder + Vector3(sx, -0.02, 0)
		var hand := BAR + Vector3(sx * 1.0, 0.02, -0.02)
		var elbow := (sh + hand) * 0.5 + Vector3(0, -0.02, 0.07)
		_tube(sh, elbow, 0.045, jersey, _torso)
		_tube(elbow, hand, 0.035, skin, _torso)
		_ball(hand, 0.04, shorts, _torso)
	# benen (worden elk frame gezet)
	for side in [-1, 1]:
		var thigh := _tube(Vector3.ZERO, Vector3.UP, 0.075, shorts)
		var shin := _tube(Vector3.ZERO, Vector3.UP, 0.05, skin)
		var foot := _tube(Vector3.ZERO, Vector3.UP, 0.04, shorts)
		var knee := _ball(Vector3.ZERO, 0.06, skin)
		_legs.append([thigh, shin, foot, knee, side])
	_pose()
	for c in get_children():
		_shadows(c)

func _shadows(n: Node) -> void:
	if n is GeometryInstance3D:
		n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	for c in n.get_children():
		_shadows(c)

func _pose() -> void:
	var hip := SADDLE + Vector3(0, 0.02, 0.02)
	for L in _legs:
		var side: int = L[4]
		var a := crank + (PI if side > 0 else 0.0)
		var pedal := BB + Vector3(side * 0.12, -cos(a) * CRANK, -sin(a) * CRANK)
		var h := hip + Vector3(side * 0.1, 0, 0)
		# tweebeens-IK in het zijvlak, knie naar voren
		var d := pedal - h
		var l := clampf(d.length(), 0.05, THIGH + SHIN - 0.001)
		var dn := d.normalized()
		var ca := (THIGH * THIGH + l * l - SHIN * SHIN) / (2.0 * THIGH * l)
		var ang := acos(clampf(ca, -1.0, 1.0))
		var perp := Vector3(0, dn.z, -dn.y).normalized()  # loodrecht in het yz-vlak
		if perp.z > 0:
			perp = -perp
		var knee := h + dn * cos(ang) * THIGH + perp * sin(ang) * THIGH
		_place(L[0], h, knee)
		_place(L[1], knee, pedal)
		_place(L[2], pedal + Vector3(0, 0, 0.05), pedal + Vector3(0, 0.01, -0.12))
		L[3].position = knee

func animate(dt: float, cadence: float, speed: float) -> void:
	crank += cadence / 60.0 * TAU * dt
	wheel += speed / WHEEL_R * dt
	for w in _wheels:
		w.rotation = Vector3(-wheel, 0, 0)
	_crank_node.rotation = Vector3(-crank, 0, 0)
	_torso.position.y = sin(crank * 2.0) * 0.004 if cadence > 1.0 else 0.0
	_pose()
