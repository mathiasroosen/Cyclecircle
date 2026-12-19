shader_type spatial;
render_mode cull_disabled, diffuse_lambert_wrap, alpha_to_coverage;

uniform sampler2D atlas : source_color, filter_linear_mipmap, repeat_disable;
uniform float scissor = 0.5;

varying float variant;
varying float tint;
void vertex() {
	variant = INSTANCE_CUSTOM.x;
	tint = INSTANCE_CUSTOM.y;
	// wind: top beweegt licht
	float t = TIME * 0.9 + INSTANCE_CUSTOM.y * 20.0;
	VERTEX.x += sin(t) * 0.015 * VERTEX.y * VERTEX.y;
	VERTEX.z += cos(t * 0.8) * 0.012 * VERTEX.y * VERTEX.y;
	// bolvormige normalen: de kegel wordt rond belicht
	vec3 n = normalize(vec3(VERTEX.x * 2.0, 0.55 - VERTEX.y * 0.15, VERTEX.z * 2.0));
	NORMAL = n;
}
void fragment() {
	vec2 uv = vec2((floor(variant) + UV.x) * 0.25, UV.y);
	vec4 c = texture(atlas, uv);
	// bomen vlak voor de camera doorzichtig maken
	float cd = length(VERTEX);
	ALPHA = c.a * smoothstep(4.0, 9.0, cd);
	ALPHA_SCISSOR_THRESHOLD = scissor;
	ALPHA_ANTIALIASING_EDGE = 0.25;
	ALBEDO = c.rgb * (0.85 + tint * 0.3);
	ROUGHNESS = 0.9;
	SPECULAR = 0.15;
	BACKLIGHT = vec3(0.12, 0.16, 0.08);
}
