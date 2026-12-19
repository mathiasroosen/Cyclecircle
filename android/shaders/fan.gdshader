shader_type spatial;
// supporters: kleur per instantie, huppelen (harder als er gescoord is)
uniform float excite = 0.0;
varying vec3 col;
void vertex() {
	float ph = INSTANCE_CUSTOM.r;
	float amp = INSTANCE_CUSTOM.g;
	float hop = excite > 0.5 ? max(0.0, sin(TIME * 8.5 + ph)) * amp : max(0.0, sin(TIME * 2.4 + ph)) * 0.04;
	VERTEX.y += hop / max(0.5, length(MODEL_MATRIX[1].xyz));
	col = pow(COLOR.rgb, vec3(2.2));
}
void fragment() {
	ALBEDO = col;
	ROUGHNESS = 0.85;
}
