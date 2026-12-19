shader_type sky;
render_mode use_half_res_pass;

uniform vec3 zenith : source_color = vec3(0.26, 0.45, 0.78);
uniform vec3 horizon : source_color = vec3(0.72, 0.80, 0.90);
uniform vec3 ground : source_color = vec3(0.42, 0.45, 0.44);
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
uniform float cover = 0.45;

void sky() {
	vec3 d = EYEDIR;
	float h = clamp(d.y, 0.0, 1.0);
	vec3 col = mix(horizon, zenith, pow(h, 0.45));
	float sd = max(dot(d, LIGHT0_DIRECTION), 0.0);
	col += LIGHT0_COLOR * (pow(sd, 6.0) * 0.18 + pow(sd, 60.0) * 0.35);
	if (!AT_CUBEMAP_PASS) {
		col += LIGHT0_COLOR * smoothstep(0.9997, 0.99985, sd) * 25.0;
	}
	if (d.y > 0.0) {
		vec2 uv = d.xz / (d.y + 0.08) * 0.09 + vec2(TIME * 0.0015, TIME * 0.0006);
		float n = texture(noise, uv).g * 0.55 + texture(noise, uv * 2.7).r * 0.3 + texture(noise, uv * 7.0).r * 0.15;
		float c = smoothstep(1.0 - cover, 1.0 - cover + 0.28, n) * smoothstep(0.0, 0.12, d.y);
		float thick = smoothstep(1.0 - cover, 1.0, n);
		vec3 cc = mix(vec3(1.0, 0.99, 0.97), vec3(0.62, 0.66, 0.72), thick * 0.8);
		cc += LIGHT0_COLOR * pow(sd, 10.0) * 0.4;
		col = mix(col, cc, c * 0.92);
	} else {
		col = mix(horizon * 0.95, ground, smoothstep(0.0, 0.25, -d.y));
	}
	COLOR = col;
}
