shader_type spatial;
uniform sampler2D stone : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D stone_n : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D detail : filter_linear_mipmap, repeat_enable;
varying vec3 wpos;
void vertex() { wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; }
void fragment() {
	vec2 uv = UV * vec2(0.6, 0.6);
	vec3 c = texture(stone, uv).rgb;
	float d = texture(detail, wpos.xz * 0.03).r;
	c = c * (0.8 + d * 0.4);
	// vocht- en vuilstrepen onderaan
	c *= mix(0.7, 1.0, smoothstep(2.2, 0.3, UV.y) * 0.5 + 0.5);
	// bovenkant: lichter, verweerd
	ALBEDO = c;
	NORMAL_MAP = texture(stone_n, uv).rgb;
	ROUGHNESS = 0.9;
}
