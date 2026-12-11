
struct TerrU { float4 a;  // W, M(strokes), hScale, gridN
               float4 b;  // yOffset, inkMode, waveAmpScale, texN
               float4 inkBg; float4 inkFg; };
struct TOut { float4 pos [[position]]; float3 wp; float2 uv; float crest; };

// 海浪位移(与 CPU 端 seaWave() 一致)
static inline float3 seaWave(float3 p, float amp, float t, float choppy) {
  if (amp <= 0.0) return p;
  float2 d1 = normalize(float2(0.25, 1.0)), d2 = normalize(float2(-0.55, 0.83));
  float k1 = 0.36, k2 = 0.61;
  float ph1 = dot(p.xz, d1)*k1 - t*3.1 + sin(p.x*0.07)*1.6;
  float ph2 = dot(p.xz, d2)*k2 - t*4.3 + sin(p.x*0.11+2.0)*1.2;
  float hf = clamp(p.y/5.0, 0.15, 1.25);
  float s1 = sin(ph1), s2 = sin(ph2);
  float y = amp*hf*(1.25*(pow(0.5+0.5*s1, 2.2)-0.35) + 0.45*s2);
  p.xz += d1 * (amp*hf*choppy*1.5*cos(ph1)) + d2*(amp*hf*choppy*0.5*cos(ph2));
  p.y += y;
  return p;
}

vertex TOut terrainV(uint vid [[vertex_id]], constant Frame& F [[buffer(0)]], constant TerrU& T [[buffer(1)]],
                     texture2d<float> H [[texture(0)]]) {
  uint n = uint(T.a.w); uint i = vid % n, j = vid / n;
  float2 uv = float2(i, j) / float(n-1);
  float2 xz = (uv - 0.5) * T.a.x;
  float h = H.sample(smp, uv, level(0)).r;
  float3 p = float3(xz.x, h*T.a.z + T.b.x, xz.y);
  float3 q = seaWave(p, F.wave.x*T.b.z, F.wave.y, F.wave.w);
  TOut o; o.pos = F.viewProj * float4(q, 1); o.wp = q; o.uv = uv; o.crest = q.y - p.y; return o;
}

static float engrave(texture2d<float> S, float2 uv, float tone, float M, float spacingPx) {
  float2 tuv = uv*M; float2 dx = dfdx(tuv), dy = dfdy(tuv);
  float a = length(dx), b = length(dy);
  float lo = max(min(a,b), 1e-4), hi = max(max(a,b), 1e-4);
  float fp = exp2(mix(log2(lo), log2(hi), 0.3));
  float lvl = log2(max(spacingPx*fp/5.0, 1e-3));
  float mip = max(0.0, log2(fp) - 0.6);
  float4 d = S.sample(smp, uv, level(mip));
  float l = clamp(lvl, 0.0, 3.0); int l0 = int(floor(l)); int l1 = min(l0+1, 3);
  float t = smoothstep(0.3, 0.7, l - float(l0));
  float sp0 = 5.0*exp2(float(l0)), sp1 = 5.0*exp2(float(l1));
  float c0 = lineCov(tone*1.1 - 0.03, d[l0], fp*2.2/sp0);
  float c1 = lineCov(tone*1.1 - 0.03, d[l1], fp*2.2/sp1);
  float c = mix(c0, c1, t);
  return mix(c, saturate(tone), smoothstep(3.1, 4.3, lvl));
}

fragment FOut terrainF(TOut in [[stage_in]], constant Frame& F [[buffer(0)]], constant TerrU& T [[buffer(1)]],
    texture2d<float> H [[texture(0)]], texture2d<float> Aux [[texture(1)]], texture2d<float> S [[texture(2)]],
    texture2d<float> Ink [[texture(3)]], texture2d<float> Torch [[texture(4)]]) {
  float2 uv = in.uv; float e = 1.0/T.b.w;
  float hl = H.sample(smp, uv - float2(e,0), level(0)).r, hr = H.sample(smp, uv + float2(e,0), level(0)).r;
  float hd = H.sample(smp, uv - float2(0,e), level(0)).r, hu = H.sample(smp, uv + float2(0,e), level(0)).r;
  float k = T.a.z / (2.0*e*T.a.x);
  float3 n = normalize(float3(-(hr-hl)*k, 1.0, -(hu-hd)*k));
  if (F.wave.x*T.b.z > 0.01) {
    float3 gn = normalize(cross(dfdy(in.wp), dfdx(in.wp))); if (gn.y < 0) gn = -gn;
    n = normalize(mix(n, gn, 0.45));
  }
  float4 ax = Aux.sample(smp, uv);
  float sh = mix(1.0, ax.r, saturate(T.a.z)); float ao = mix(1.0, ax.g, saturate(T.a.z));
  float3 L = F.sun.xyz; float3 V = normalize(F.eye.xyz - in.wp);
  float diff = saturate(dot(n, L));
  float tone = diff*sh*F.sun.w + F.look.y*ao*ao*(0.35+0.65*n.y);
  float back = saturate(dot(-V.xz, L.xz)*0.5+0.5);
  float rim = pow(1.0 - saturate(dot(n, V)), 3.0);
  tone += rim*F.look.z*(0.35+0.65*back)*ao;
  tone += (ax.b - 0.55)*0.55*(0.25 + sh);
  tone += (ax.a - 0.5)*0.16;
  float brk = fbm3(float2(in.wp.x*1.9 + in.wp.z*1.4, in.wp.y*3.3));
  tone += (brk - 0.5)*0.42*smoothstep(0.1, 0.6, tone);
  tone = saturate(tone*F.look.x);
  tone = smoothstep(0.04, 1.02, tone);
  tone = max(tone, F.look.y*0.9*saturate(fbm3(in.wp.xz*0.7 + in.wp.y*0.9)*2.0 - 0.62));
  if (int(F.sky.x + 0.5) == 1) tone *= 0.72 + 0.28*smoothstep(6.0, 15.0, distance(in.wp, F.eye.xyz));
  float strokeK = 0.0;
  if (T.b.y > 0.5) { float sd = Ink.sample(smp, uv).a; strokeK = smoothstep(0.40, 0.58, sd);
    tone = saturate(mix(tone*0.42, tone*0.98 + 0.08 + 0.06*diff, strokeK)); }
  float px = F.res.z;
  bool pageMode = T.b.y > 1.5;
  float ridgeK = 0.0, nearK = 0.0;
  if (pageMode) {                      // 墨山: 笔画处山体浓墨, 只有受光脊线留白
    float sd = Ink.sample(smp, uv).a;
    ridgeK = smoothstep(0.33, 0.52, sd); nearK = smoothstep(0.05, 0.50, sd);
    float lit = smoothstep(0.55, 1.0, diff*sh)*smoothstep(0.2, 0.9, in.wp.y/3.2);
    tone = mix(tone, 0.05 + 0.50*lit + 0.12*(ax.b-0.4), ridgeK);
  }
  float cov = engrave(S, uv, tone, T.a.y, F.look.w*px);
  float3 light = mix(F.accent.rgb, F.paper.rgb, smoothstep(0.42, 0.86, tone));
  float3 col = mix(F.ink.rgb, light, cov);
  // 木版纹
  float grain = vnoise(float2(in.wp.x*1.3 + in.wp.z*0.4, in.wp.y*22.0));
  col += (grain-0.5)*0.035*(1.0-cov);
  // 火把照明
  float tl = Torch.sample(smp, uv).r * F.misc.x;
  tl = 0.52*(1.0 - exp(-tl*1.6));                  // 多支火把叠加也不过曝
  if (tl > 0.003) {
    float tc = engrave(S, uv, saturate(tl*1.25*(0.45+0.6*ao) - 0.06), T.a.y, F.look.w*px);
    float3 warm = mix(float3(0.62,0.13,0.06), float3(0.98,0.60,0.24), saturate(tl*1.7-0.2));
    col = mix(col, warm, tc*saturate(tl*1.9));
    col += float3(0.22,0.06,0.015)*tl*0.28;
  }
  // 高度雾: 刻线云气
  float dist = distance(in.wp, F.eye.xyz);
  if (pageMode) {                      // 云海
    float nz = fbm3(in.wp.xz*float2(0.055, 0.14) + float2(F.eye.w*0.25, 1.0));
    float sea = smoothstep(1.35, 0.35, in.wp.y + (nz-0.5)*1.1)*(1.0 - ridgeK)*(1.0 - 0.45*nearK);
    float ph = in.wp.z*0.95 + in.wp.x*0.10 + nz*5.5 + vnoise(in.wp.xz*0.35)*1.2;
    float mc = stripes(ph, saturate((nz-0.40)*1.9), 1.0);
    float3 cloud = mix(F.fog.rgb, F.accent.rgb*1.02, mc*0.75);
    col = mix(col, cloud, sea*saturate(F.fx.x*1.6));
  } else if (F.fog.w > 0.0) {
    float drift = fbm3(in.wp.xz*0.11 + float2(F.eye.w*0.12, 0));
    float hm = saturate((F.fogP.x + (drift-0.5)*F.fogP.y*1.6 - in.wp.y)/F.fogP.y);
    if (int(F.sky.x + 0.5) == 1) hm *= smoothstep(9.0, 19.0, dist);   // 只限夜景: 白天的近景云海要保留
    if (hm > 0.0) {
      float nzA = fbm3(in.wp.xz*float2(0.13, 0.30) + float2(F.eye.w*0.22, 3.0));
      float phase = in.wp.y*2.2 + in.wp.z*1.45 + in.wp.x*0.12 + nzA*4.2 + vnoise(in.wp.xz*0.8)*0.7;
      float mc = stripes(phase, saturate(hm*1.1 - 0.08 + (nzA-0.5)*0.75), 1.0);
      float3 mist = mix(F.horizon.rgb, F.fog.rgb, mc);
      col = mix(col, mist, saturate(hm*1.3)*F.fog.w);
    }
  }
  float da = saturate((dist - F.fogP.z)/F.fogP.w);
  col = mix(col, F.horizon.rgb, da*da*(3.0-2.0*da)*0.92);
  if (F.shock.w > -0.3) {               // 破土与撞天的两道震波
    float rr = length(in.wp.xz) + (vnoise(in.wp.xz*0.35)-0.5)*2.5;
    for (int q = 0; q < 2; q++) {
      float ga = F.shock.w + (q == 0 ? 0.29 : -0.05); if (ga < 0.0) continue;
      float ringP = exp(-pow((rr - 3.0 - ga*34.0)/(1.4 + ga*3.0), 2.0))*exp(-ga*1.7);
      col = mix(col, F.paper.rgb, stripes(rr*1.15, saturate(ringP*1.3), 1.0)*saturate(ringP*2.2));
    }
  }
  // 字 -> 山: 平纸墨迹 <-> 刻线山体
  if (T.b.y > 0.5) {
    float4 ik = Ink.sample(smp, uv);
    float4 ikn = Ink.sample(smpN, uv, level(0));
    float arr = (ikn.g*255.0*256.0 + ikn.b*255.0)/65535.0;
    float wr = F.fx.y; float vis = smoothstep(arr - 0.015, arr + 0.015, wr*1.03);
    float rough = (vnoise(uv*900.0)-0.5)*0.014 + (vnoise(uv*2600.0)-0.5)*0.008;
    float aaw = fwidth(ik.a)*0.7+0.001;
    float s = smoothstep(0.503-aaw, 0.503+aaw, ik.a + rough) * vis;
    float3 paperCol = T.inkBg.rgb * (0.94 + 0.12*fbm5(uv*float2(420.0, 90.0)));
    paperCol *= 0.97 + 0.06*vnoise(uv*1500.0);
    float3 fg = T.inkFg.rgb * (0.92 + 0.16*vnoise(uv*float2(60.0,700.0)));
    float front = smoothstep(0.09, 0.0, wr*1.03 - arr) * step(arr, wr*1.03) * step(wr, 0.999);
    float lightInk = step(0.3, dot(T.inkFg.rgb, float3(0.3, 0.6, 0.1)));
    fg = mix(fg, float3(1.0,0.84,0.45), front*mix(0.22, 0.75, lightInk));   // 红纸黑字上的湿笔尖只带一点暖光
    float3 flatCol = mix(paperCol, fg, s);
    float m = F.fx.x;
    // 隆起过程: 山体由墨迹处先"醒来"
    float wake = saturate(m*1.7 - 0.35 + (ik.a - 0.5)*0.9*step(0.001,m)*(1.0-m) - fbm3(uv*18.0)*0.35*(1.0-m));
    if (pageMode) wake = saturate(m*2.2 - 0.25 - (ik.a - 0.45)*0.9*(1.0-m))*smoothstep(0.0, 0.14, m);   // 压平时墨迹最后"留下"
    if (pageMode) {                      // 压印: 纸面由四围向字心揭开, 边缘如刀刻
      float2 rel = abs(in.wp.xz)/float2(T.inkBg.w, T.inkFg.w);
      float thr = 0.17 + 0.42*saturate((max(rel.x, rel.y) - 0.5)/1.0) + (fbm5(in.wp.xz*0.085) - 0.5)*0.36 + (vnoise(in.wp.xz*float2(0.5, 3.2)) - 0.5)*0.07;
      wake = smoothstep(thr - 0.035, thr + 0.035, m)*smoothstep(0.0, 0.08, m);
    }
    col = mix(flatCol, col, smoothstep(0.0, 1.0, wake));
  }
  FOut o; o.color = float4(col, 1); o.aux = float2(dist, 1.0); return o;
}
