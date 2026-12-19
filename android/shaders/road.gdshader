shader_type spatial;
render_mode cull_disabled, diffuse_burley;

uniform sampler2D asphalt : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D detail : filter_linear_mipmap, repeat_enable;
uniform sampler2D cobble : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform float cob = 0.0;

varying vec3 wpos;
void vertex() { wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; }

void fragment() {
	float u = UV.x; float v = UV.y;
	vec3 a = texture(asphalt, vec2(u * 0.8, v * 0.8)).rgb;
	vec3 a2 = texture(asphalt, wpos.xz * 0.37).rgb;
	vec3 big = texture(detail, wpos.xz * 0.04).rgb;
	vec3 fine = texture(detail, wpos.xz * 0.6).rgb;
	// lichtgrijs, verweerd alpenasfalt met herstelde vlakken
	vec3 c = mix(a, a2, 0.5) * 2.5;
	c *= 0.9 + (big.r - 0.5) * 0.35;
	float patchm = smoothstep(0.62, 0.66, big.g);
	c = mix(c, c * 0.72, patchm);
	// bandensporen: iets donkerder en gladder
	float tr = exp(-pow((fract(u * 2.0) - 0.28) * 8.0, 2.0));
	c *= 1.0 - tr * 0.08;
	// verflijnen aan de rand, versleten
	float edge = smoothstep(0.03, 0.035, u) * (1.0 - smoothstep(0.055, 0.06, u)) + smoothstep(0.94, 0.945, u) * (1.0 - smoothstep(0.965, 0.97, u));
	float mid = smoothstep(0.494, 0.498, u) * (1.0 - smoothstep(0.502, 0.506, u)) * step(0.5, fract(v / 2.2));
	float wear = smoothstep(0.25, 0.6, fine.r + big.b * 0.4);
	float paint = clamp(edge + mid, 0.0, 1.0) * wear;
	c = mix(c, vec3(0.8, 0.8, 0.77), paint * 0.9);
	if (cob > 0.5) {
		vec3 k = texture(cobble, vec2(u * 3.5, v * 1.9)).rgb;
		c = k * (0.85 + big.r * 0.3);
		paint = 0.0;
	}
	// berm: grind en aarde, loopt uit in het terrein
	float shoulder = 1.0 - smoothstep(-0.005, 0.01, u) + smoothstep(0.99, 1.005, u);
	vec3 grit = vec3(0.5, 0.46, 0.4) * (0.7 + fine.g * 0.6);
	c = mix(c, grit, shoulder);
	ALBEDO = c;
	ROUGHNESS = mix(0.88, 0.65, paint) - tr * 0.08;
	SPECULAR = 0.35;
}
