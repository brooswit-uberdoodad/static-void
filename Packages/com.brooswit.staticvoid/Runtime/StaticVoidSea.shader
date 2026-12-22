// The sea: one flat sheet at the world's sea level, see-through near the
// viewer so the shallows and beach show under it, solid further out, and gone
// into the distance colour where the land is.
Shader "Static Void/Sea"
{
    Properties
    {
        _Color ("Water", Color) = (0.10, 0.27, 0.38, 1)
        _Clear ("See-through near", Range(0, 1)) = 0.45
        _Fog ("Distance colour", Color) = (0.62, 0.72, 0.82, 1)
    }
    SubShader
    {
        Tags { "RenderType"="Transparent" "Queue"="Transparent-10" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off
        Cull Off
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            #include "Packages/com.brooswit.staticvoid/Runtime/StaticVoidLand.cginc"

            struct appdata { float4 vertex : POSITION; };
            struct v2f { float4 pos : SV_POSITION; float3 world : TEXCOORD0; };
            fixed4 _Color, _Fog;
            float _Clear;

            v2f vert(appdata v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.world = mul(unity_ObjectToWorld, v.vertex).xyz;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                float3 to = i.world - _WorldSpaceCameraPos;
                float d = length(to);
                // Looking along the water shows its surface, looking down shows the bottom.
                float steep = saturate(abs(to.y) / max(d, .001) * 2);
                float alpha = 1 - _Clear * steep * saturate(1 - d / 64);
                return fixed4(lerp(_Color.rgb, _Fog.rgb, StaticVoidHaze(i.world)), alpha);
            }
            ENDCG
        }
    }
}
