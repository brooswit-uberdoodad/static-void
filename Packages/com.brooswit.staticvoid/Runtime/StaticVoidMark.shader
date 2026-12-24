// Plain marks on the ground (StaticVoidFields): one colour, its outline more
// solid than its inside. The mesh says which is which: red where there is a
// floor to lie on, green on the outline.
Shader "Static Void/Mark"
{
    Properties
    {
        _Color ("Colour", Color) = (0.7, 0.7, 0.7, 1)
        _Line ("Outline", Range(0, 1)) = 0.9
        _Fill ("Inside", Range(0, 1)) = 0.12
    }
    SubShader
    {
        // After the sea, so that one in shallow water shows.
        Tags { "RenderType"="Transparent" "Queue"="Transparent-5" "IgnoreProjector"="True" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off
        Cull Off
        Offset -1, -1
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"

            struct appdata { float4 vertex : POSITION; fixed4 color : COLOR; };
            struct v2f { float4 pos : SV_POSITION; fixed4 color : COLOR; };
            fixed4 _Color;
            float _Line, _Fill;

            v2f vert(appdata v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.color = v.color;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                return fixed4(_Color.rgb, i.color.r * lerp(_Fill, _Line, i.color.g));
            }
            ENDCG
        }
    }
}
