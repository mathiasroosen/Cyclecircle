shader_type spatial;
render_mode cull_back, diffuse_burley, specular_schlick_ggx;

uniform sampler2D ortho : source_color, filter_linear_mipmap, repeat_disable;
uniform sampler2D detail : filter_linear_mipmap, repeat_enable;
uniform sampler2D grass_d : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D rock_d : filter_linear_mipmap_anisotropic, repeat_enable;
uniform float has_ortho = 1.0;
uniform float near_detail = 1.0;
global uniform float dbg;

varying vec3 wpos;
varying vec3 wnrm;

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnrm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

vec3 fallback(float h, float slope, float n, vec2 xz) {
	// zonder luchtfoto: weiland, akkers en bos in vlakken, rots op steile stukken (lineaire kleuren)
	float f = texture(detail, xz * 0.0021).g;
	float f2 = texture(detail, xz * 0.0047 + vec2(0.3, 0.7)).b;
	vec3 meadow = mix(vec3(0.075, 0.13, 0.035), vec3(0.11, 0.16, 0.05), n);
	vec3 crop = mix(vec3(0.2, 0.17, 0.07), vec3(0.15, 0.17, 0.06), f2);
	vec3 soil = vec3(0.16, 0.11, 0.07);
	vec3 c = meadow;
	c = mix(c, crop, smoothstep(0.55, 0.6, f));
	c = mix(c, soil, smoothstep(0.62, 0.66, f2) * smoothstep(0.5, 0.55, f));
	c = mix(c, vec3(0.04, 0.07, 0.025), smoothstep(0.3, 0.26, f) * 0.8);
	c = mix(c, vec3(0.13, 0.13, 0.07), smoothstep(1800.0, 2500.0, h));
	vec3 rock = mix(vec3(0.18, 0.17, 0.15), vec3(0.28, 0.27, 0.24), n);
	c = mix(c, rock, smoothstep(0.45, 0.7, slope));
	c = mix(c, vec3(0.8, 0.83, 0.88), smoothstep(2950.0, 3200.0, h + n * 150.0) * (1.0 - smoothstep(0.6, 0.85, slope)));
	return c;
}

void fragment() {
	vec3 d1 = texture(detail, wpos.xz * 0.21).rgb;
	vec3 d2 = texture(detail, wpos.xz * 0.023).rgb;
	float slope = 1.0 - clamp(wnrm.y, 0.0, 1.0);
	vec3 c = textureLod(ortho, UV, 0.0).rgb;
	c = mix(fallback(wpos.y, slope, d2.g, wpos.xz), c, has_ortho);
	float dist = length(wpos - CAMERA_POSITION_WORLD);
	// luchtfoto's hebben schaduw al ingebakken: wat ophalen en de fijne korrel toevoegen
	// blauwe schaduwen uit de luchtfoto wat neutraler maken
	float lum = dot(c, vec3(0.3, 0.55, 0.15));
	float blue = clamp((c.b - max(c.r, c.g)) * 6.0, 0.0, 1.0) * (1.0 - smoothstep(0.08, 0.25, lum));
	c = mix(c, vec3(lum * 0.85, lum * 1.05, lum * 0.7), blue * 0.7);
	float nearf = (1.0 - smoothstep(40.0, 260.0, dist)) * near_detail;
	// steile taluds en rotswanden: de luchtfoto is daar uitgerekt, dus rots tonen
	float steep = smoothstep(0.42, 0.62, slope);
	vec3 rockc = vec3(0.36, 0.33, 0.28) * (0.75 + d2.r * 0.5);
	c = mix(c, mix(rockc, c * vec3(0.85, 0.85, 0.75), 0.3), steep);
	// van dichtbij: echte gras- of grindstructuur, kleur blijft die van de luchtfoto
	float green = smoothstep(0.0, 0.05, c.g - max(c.r, c.b) * 0.98) * (1.0 - steep);
	float gd = texture(grass_d, wpos.xz * 0.9).r * 0.6 + texture(grass_d, wpos.xz * 0.23).r * 0.4;
	float rd = texture(rock_d, wpos.xz * 0.45).r * 0.65 + texture(rock_d, wpos.xz * 0.11).r * 0.35;
	float det = mix(rd, gd, green) * 2.0;
	c *= mix(1.0, det, nearf * 0.7);
	// grote vlekken op middenafstand tegen het herhalen
	c *= 1.0 + (d2.b - 0.5) * 0.16 + (d2.g - 0.5) * 0.12 * (1.0 - nearf);
	ALBEDO = c;
	if (dbg > 0.5) { EMISSION = texture(ortho, UV).rgb; ALBEDO = vec3(0.0); }
	ROUGHNESS = 1.0;
	SPECULAR = 0.0;
}
