shader_type spatial;
render_mode cull_disabled;
// gevel- of daktextuur; alfa = tintmasker (0,5 = niet tinten, 1 = volledig vertexkleur)
uniform sampler2D tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform float has_mask = 1.0;
uniform float rough = 0.85;
uniform float spec = 0.3;
varying vec3 vcol;
void vertex() { vcol = pow(COLOR.rgb, vec3(2.2)); }
void fragment() {
	vec4 t = texture(tex, UV);
	float m = has_mask > 0.5 ? clamp(t.a * 2.0 - 1.0, 0.0, 1.0) : 1.0;
	vec3 c = t.rgb * mix(vec3(1.0), vcol, m);
	ALBEDO = c;
	// ramen (niet getint, donker) iets glanzender
	float glass = (1.0 - m) * step(t.r + t.g + t.b, 1.2) * has_mask;
	ROUGHNESS = mix(rough, 0.25, glass);
	SPECULAR = mix(spec, 0.6, glass);
}
