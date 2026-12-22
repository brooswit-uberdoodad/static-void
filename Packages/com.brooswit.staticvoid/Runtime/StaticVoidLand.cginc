// Distant land for any ground shader (Runtime/FarMesh.cs has the reasoning).
// A tile's vertices carry what the next coarser level would draw there; call
// StaticVoidBend in the vertex shader to ease into it with distance, or tiles
// crack where levels meet and jump when they change.
//
// #include "Packages/com.brooswit.staticvoid/Runtime/StaticVoidLand.cginc"
// struct appdata { float4 vertex : POSITION; float3 normal : NORMAL; fixed4 color : COLOR;
//                  float4 coarse : TEXCOORD0; float4 tint : TEXCOORD1; };
//
// _StaticVoidView is how far this player's land is drawn, in cells; 0 when none
// is, and in worlds that have none. Fade out by it: StaticVoidHaze is 1 there.
#ifndef STATIC_VOID_LAND
#define STATIC_VOID_LAND

float _StaticVoidView;

// coarse: height, slope x, slope z, and the distance bending starts.
// tint: colour, and the distance it ends.
void StaticVoidBend(inout float4 vertex, inout float3 normal, inout float3 color, float4 coarse, float4 tint)
{
    float2 away = abs(mul(unity_ObjectToWorld, float4(vertex.xyz, 1)).xz - _WorldSpaceCameraPos.xz);
    float k = saturate((max(away.x, away.y) - coarse.w) / (tint.w - coarse.w));
    vertex.y = lerp(vertex.y, coarse.x, k);
    normal = normalize(lerp(normal, normalize(float3(-coarse.y, 1, -coarse.z)), k));
    color = lerp(color, tint.rgb, k);
}

// 0 near, rising to 1 at the edge of the view, so its last tiles come out of
// the haze. Most of it falls in the last third, which keeps far hills clear.
float StaticVoidHaze(float3 world)
{
    if (_StaticVoidView <= 0) return 0;
    float d = saturate(distance(world, _WorldSpaceCameraPos) / _StaticVoidView);
    return saturate(.35 * d + .65 * smoothstep(.6, 1, d));
}

#endif
