shader_type spatial;
// grasmat met maaistroken en witte lijnen
uniform vec2 dims = vec2(111.0, 74.0);
uniform vec2 field = vec2(105.0, 68.0);
uniform sampler2D detail : filter_linear_mipmap, repeat_enable;
float line(float d, float w) { return 1.0 - smoothstep(w * 0.5, w * 0.5 + 0.04, abs(d)); }
void fragment() {
	vec2 p = (UV - 0.5) * dims;           // meter, midden = middenstip
	vec2 h = field * 0.5;
	float stripe = step(0.5, fract((p.x + h.x) / (field.x / 18.0)));
	vec3 c = mix(vec3(0.05, 0.16, 0.03), vec3(0.07, 0.2, 0.04), stripe);
	float w = 0.12;
	float l = 0.0;
	vec2 a = abs(p);
	if (a.x <= h.x + 0.1 && a.y <= h.y + 0.1) {
		l = max(l, line(a.x - h.x, w) * step(a.y, h.y));
		l = max(l, line(a.y - h.y, w) * step(a.x, h.x));
		l = max(l, line(p.x, w));
		l = max(l, line(length(p) - 9.15, w));
		// strafschopgebied 16,5 x 40,3 en doelgebied 5,5 x 18,3
		l = max(l, line(a.x - (h.x - 16.5), w) * step(a.y, 20.15));
		l = max(l, line(a.y - 20.15, w) * step(h.x - 16.5, a.x));
		l = max(l, line(a.x - (h.x - 5.5), w) * step(a.y, 9.15));
		l = max(l, line(a.y - 9.15, w) * step(h.x - 5.5, a.x));
		l = max(l, 1.0 - smoothstep(0.15, 0.2, length(p)));
	}
	ALBEDO = mix(c, vec3(0.85), l);
	ROUGHNESS = 0.9;
	SPECULAR = 0.2;
}
