Shader "Static Void/Samples/Survey"
{
    SubShader
    {
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            struct v2f { float4 position : SV_POSITION; fixed4 tint : COLOR; };
            v2f vert(float4 position : POSITION, fixed4 tint : COLOR)
            {
                v2f output;
                output.position = UnityObjectToClipPos(position);
                output.tint = tint;
                return output;
            }
            fixed4 frag(v2f input) : SV_Target { return input.tint; }
            ENDCG
        }
    }
}
