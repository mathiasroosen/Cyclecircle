shader_type spatial;
render_mode cull_disabled, diffuse_burley;

uniform sampler2D asphalt : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D detail : filter_linear_mipmap, repeat_enable;

varying vec3 wpos;
void vertex() { wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; }

void fragment() {
	float u = UV.x; float v = UV.y;
	vec3 a = texture(asphalt, vec2(u * 1.0, v * 1.0)).rgb;
	vec3 big = texture(detail, wpos.xz * 0.05).rgb;
	vec3 c = a * (1.25 + big.r * 0.35);
	// sporen van de banden: iets donkerder en gladder
	float track = smoothstep(0.12, 0.2, abs(fract(u * 2.0) - 0.5)) ;
	c *= mix(0.92, 1.0, track);
	// randen en middenlijn
	float edge = step(0.025, u) * (1.0 - step(0.065, u)) + step(0.935, u) * (1.0 - step(0.975, u));
	float mid = step(0.49, u) * (1.0 - step(0.51, u)) * step(0.45, fract(v / 2.0));
	float paint = clamp(edge + mid, 0.0, 1.0) * (0.75 + big.g * 0.3);
	c = mix(c, vec3(0.86, 0.86, 0.82), paint);
	// berm buiten de rijbaan: grind
	float shoulder = step(u, 0.0) + step(1.0, u);
	c = mix(c, vec3(0.46, 0.43, 0.38) * (0.8 + a.r * 0.8), shoulder);
	ALBEDO = c;
	ROUGHNESS = mix(0.82, 0.6, paint);
	SPECULAR = 0.35;
}
