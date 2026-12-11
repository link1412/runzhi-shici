#include <metal_stdlib>
using namespace metal;

struct Frame {
  float4x4 viewProj;
  float4x4 invViewProj;
  float4 eye;       // xyz, t
  float4 res;       // W, H, px(=H/2160), aspect
  float4 sun;       // dir, strength
  float4 ink;
  float4 paper;
  float4 accent;
  float4 horizon;
  float4 zenith;
  float4 fog;       // rgb, density
  float4 fogP;      // hBase, hFall, dStart, dRange
  float4 sky;       // mode, stars, clouds, seed
  float4 look;      // toneGain, ambient, rim, lineSpacing(px@2160)
  float4 sunDisk;   // dir, angular radius
  float4 fx;        // morph, write, gold, glint
  float4 wave;      // amp, time, roll, choppy
  float4 post;      // flash, fade, vignette, grain
  float4 flashColor;
  float4 outline;   // strength, topLight, widthPx, gap
  float4 outlineColor;
  float4 misc;      // torchGain, crackR, crackW, mend
  float4 camR;      // camera right
  float4 camU;
  float4 impact;    // rgb 文字侧压色, 强度
  float4 shock;     // 冲击波中心(世界), 距撞击的秒数(负=无)
};
struct FOut { float4 color [[color(0)]]; float2 aux [[color(1)]]; };

constexpr sampler smp(filter::linear, mip_filter::linear, address::clamp_to_edge);
constexpr sampler smpR(filter::linear, mip_filter::linear, address::repeat);
constexpr sampler smpN(filter::nearest, address::clamp_to_edge);

static inline float hash21(float2 p) { float3 p3 = fract(float3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
static inline float2 hash22(float2 p) { float3 p3 = fract(float3(p.xyx) * float3(.1031,.1030,.0973)); p3 += dot(p3, p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
static inline float vnoise(float2 p) { float2 i = floor(p), f = fract(p); float2 u = f*f*(3-2*f);
  return mix(mix(hash21(i), hash21(i+float2(1,0)), u.x), mix(hash21(i+float2(0,1)), hash21(i+float2(1,1)), u.x), u.y); }
static inline float fbm3(float2 p) { return vnoise(p)*0.55 + vnoise(p*2.13+7.1)*0.3 + vnoise(p*4.41+3.3)*0.15; }
static inline float fbm5(float2 p) { float s=0, a=0.5; for (int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.07+float2(11.7,5.3); a*=0.5;} return s; }
// 覆盖率: 线心距离场 d (0=线心,1=两线中点), 宽度 w
static inline float lineCov(float w, float d, float aa) { return saturate((w - d)/max(aa,1e-4) + 0.5) * saturate(w/clamp(aa, 0.03, 0.2)); }
// 周期线
static inline float stripes(float phase, float w, float aaScale) { float d = abs(fract(phase)-0.5)*2.0; float aa = fwidth(phase)*2.0*aaScale + 1e-4; return lineCov(w, d, aa); }
static inline float3 pal(float3 a, float3 b, float t) { return mix(a,b,saturate(t)); }
