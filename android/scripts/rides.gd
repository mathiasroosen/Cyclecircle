class_name CCRides
extends RefCounted
## Ritgeschiedenis op het toestel (user://rides.json).
const PATH := "user://rides.json"

static func load_all() -> Array:
	if not FileAccess.file_exists(PATH):
		return []
	var v = JSON.parse_string(FileAccess.get_file_as_string(PATH))
	return v if v is Array else []

static func add(r: Dictionary) -> void:
	var all := load_all()
	all.append(r)
	var f := FileAccess.open(PATH, FileAccess.WRITE)
	if f:
		f.store_string(JSON.stringify(all))
		f.close()
