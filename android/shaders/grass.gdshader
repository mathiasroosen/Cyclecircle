shader_type spatial;
render_mode cull_disabled, diffuse_lambert_wrap, alpha_to_coverage;

uniform sampler2D tex : source_color, filter_linear_mipmap, repeat_disable;
varying vec3 tint;
void vertex() {
	tint = INSTANCE_CUSTOM.rgb;
	float t = TIME * 1.6 + INSTANCE_CUSTOM.a * 30.0;
	VERTEX.x += sin(t) * 0.05 * (1.0 - UV.y);
	VERTEX.z += cos(t * 0.7) * 0.04 * (1.0 - UV.y);
	NORMAL = vec3(0.0, 1.0, 0.0);
}
void fragment() {
	vec4 c = texture(tex, UV);
	float cd = length(VERTEX);
	ALPHA = c.a * (1.0 - smoothstep(38.0, 55.0, cd));
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	ALPHA_ANTIALIASING_EDGE = 0.3;
	// kleur van de luchtfoto op die plek, gras-textuur geeft de structuur
	vec3 lin = pow(tint, vec3(2.2));
	float l = dot(c.rgb, vec3(0.3, 0.6, 0.1));
	ALBEDO = lin * clamp(l / 0.11, 0.35, 1.7) * mix(vec3(1.0), c.rgb / max(vec3(0.001), vec3(l)), 0.25);
	ROUGHNESS = 0.85;
	SPECULAR = 0.2;
	BACKLIGHT = vec3(0.25, 0.3, 0.1);
}
