// Distant buildings: the colour in the mesh, shaded there by the way each face
// looks, and the same fade into the distance colour as the land they stand on.
Shader "Static Void/Distant Built"
{
    Properties
    {
        _Fog ("Distance colour", Color) = (0.62, 0.72, 0.82, 1)
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" "Queue"="Geometry" }
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            #include "Packages/com.brooswit.staticvoid/Runtime/StaticVoidLand.cginc"

            struct appdata { float4 vertex : POSITION; fixed4 color : COLOR; };
            struct v2f { float4 pos : SV_POSITION; float3 world : TEXCOORD0; fixed4 color : COLOR; };
            fixed4 _Fog;

            v2f vert(appdata v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.world = mul(unity_ObjectToWorld, v.vertex).xyz;
                o.color = v.color;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                return fixed4(lerp(i.color.rgb, _Fog.rgb, StaticVoidHaze(i.world)), 1);
            }
            ENDCG
        }
    }
}
