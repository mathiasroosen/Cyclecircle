shader_type spatial;
uniform sampler2D detail : filter_linear_mipmap, repeat_enable;
varying vec3 wpos;
varying float roof;
varying vec3 rcol;
void vertex() { wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; roof = COLOR.r; rcol = vec3(COLOR.g, COLOR.b, COLOR.a); }
void fragment() {
	vec3 d = texture(detail, wpos.xz * 0.11 + wpos.y * 0.07).rgb;
	vec3 wall = vec3(0.86, 0.83, 0.77) * (0.88 + d.r * 0.2);
	// ramen: donkere rechthoeken op de muur
	vec2 g = vec2(UV.x * 1.0, UV.y * 1.0);
	float wx = step(0.35, fract(g.x / 1.1)) * (1.0 - step(0.75, fract(g.x / 1.1)));
	float wy = step(0.3, fract(g.y / 1.0)) * (1.0 - step(0.8, fract(g.y / 1.0)));
	vec3 win = vec3(0.12, 0.13, 0.15);
	wall = mix(wall, win, wx * wy * step(0.6, UV.y) * (1.0 - roof));
	vec3 rf = mix(vec3(0.27, 0.25, 0.24), vec3(0.36, 0.3, 0.26), d.g) * (0.85 + d.r * 0.3);
	if (rcol.r + rcol.g + rcol.b > 0.01) { rf = pow(rcol, vec3(2.2)) * 1.2 * (0.9 + d.r * 0.2); }
	ALBEDO = mix(wall, rf, roof);
	ROUGHNESS = mix(0.85, 0.7, roof);
}
