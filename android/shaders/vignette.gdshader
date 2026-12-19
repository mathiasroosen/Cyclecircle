shader_type canvas_item;
uniform float strength = 0.35;
void fragment() {
	vec2 p = UV - 0.5;
	float v = smoothstep(0.35, 0.85, length(p * vec2(1.2, 1.0)));
	COLOR = vec4(0.0, 0.0, 0.0, v * strength);
}
