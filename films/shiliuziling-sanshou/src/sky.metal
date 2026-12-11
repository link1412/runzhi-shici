
struct FSOut { float4 pos [[position]]; float2 ndc; };
vertex FSOut fsV(uint vid [[vertex_id]]) {
  float2 p = float2((vid << 1) & 2, vid & 2)*2.0 - 1.0;
  FSOut o; o.pos = float4(p, 1.0, 1.0); o.ndc = p; return o;
}
static float3 rayDir(constant Frame& F, float2 ndc) {
  float4 w = F.invViewProj * float4(ndc, 0.5, 1.0); return normalize(w.xyz/w.w - F.eye.xyz);
}
// 刻出的星: 菱形刀痕
static float stars(float3 d, float scale, float prob, float t, float pxAng) {
  float el = asin(clamp(d.y, -1.0, 1.0)); float az = atan2(d.x, -d.z);
  float row = floor(el*scale); float cw = max(cos((row+0.5)/scale), 0.15);
  float2 g = float2(az*scale*cw, el*scale); float2 id = floor(g); float acc = 0.0;
  for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++) {
    float2 c = id + float2(i,j); float2 r = hash22(c + 17.0);
    if (hash21(c*1.37+3.1) > prob) continue;
    float2 q = g - (c + 0.15 + 0.7*r);
    float m = pow(hash21(c+91.7), 3.0);
    float rad = (0.035 + 0.14*m) * (0.85 + 0.15*sin(t*(3.0+5.0*r.x) + r.y*20.0));
    float s = pow(abs(q.x)+1e-5, 0.72) + pow(abs(q.y)+1e-5, 0.72);
    float aa = pxAng*scale*1.2;
    acc = max(acc, saturate((pow(rad,0.72) - s)/(aa*2.0+0.02) + 0.35) * (0.45 + 0.55*m));
  }
  return acc;
}
static float3 skyColor(constant Frame& F, float3 d, float pxAng) {
  int mode = int(F.sky.x + 0.5); float t = F.eye.w;
  float el = d.y; float az = atan2(d.x, -d.z);
  if (mode == 1) {           // 夜
    float3 col = mix(F.horizon.rgb, F.zenith.rgb, smoothstep(-0.02, 0.45, el));
    // 近地平的横刀
    float wig = fbm3(float2(az*3.0, el*9.0));
    float ph = el*95.0 + wig*3.5;
    float band = smoothstep(0.30, 0.0, el) * smoothstep(-0.08, 0.03, el);
    float dash = smoothstep(0.42, 0.62, fbm3(float2(az*7.0 + floor(ph)*3.7, floor(ph))));
    col = mix(col, F.accent.rgb*0.55, stripes(ph, band*dash*0.65, 1.0));
    // 银河: 刻线星云
    float3 nrm = normalize(float3(0.55, 0.45, 0.70));
    float md = dot(d, nrm) + (fbm5(float2(az*4.0, el*6.0))-0.5)*0.22;
    float mw = exp(-md*md/0.016);
    float3 tang = normalize(cross(nrm, float3(0,1,0))); float along = atan2(dot(d, cross(nrm,tang)), dot(d,tang));
    float mph = md*120.0 + fbm3(float2(along*9.0, md*20.0))*5.0;
    float mdash = smoothstep(0.45, 0.75, fbm5(float2(along*22.0 + floor(mph)*1.9, md*30.0)));
    col = mix(col, float3(0.62,0.64,0.66), stripes(mph, mw*mdash*0.75, 1.0)*F.sky.y);
    float st = stars(d, 38.0, 0.30, t, pxAng) + stars(d, 90.0, 0.22 + 0.5*mw, t*1.3, pxAng)*0.8 + stars(d, 15.0, 0.12, t*0.7, pxAng);
    col = mix(col, float3(0.97,0.93,0.82), saturate(st*F.sky.y*smoothstep(-0.01,0.08,el)));
    if (F.sunDisk.w > 0.0) {       // 月: 版刻月面
      float3 md3 = F.sunDisk.xyz; float ang = acos(clamp(dot(d, md3), -1.0, 1.0)); float R = F.sunDisk.w;
      col = mix(col, float3(0.50,0.52,0.58), exp(-max(ang - R, 0.0)/(R*0.55))*0.28);
      float disk = saturate((R - ang)/max(pxAng,1e-5) + 0.5);
      if (disk > 0.0) {
        float3 tx = normalize(cross(md3, float3(0,1,0))); float3 ty = cross(tx, md3);
        float2 mp = float2(dot(d, tx), dot(d, ty))/R;
        float maria = smoothstep(0.42, 0.72, fbm5(mp*1.9 + 4.3));
        float ph = (mp.y + 0.35*mp.x*mp.x + fbm3(mp*3.0)*0.35)*24.0;
        float lw = saturate(maria*0.62 + smoothstep(0.55, 1.0, length(mp))*0.22 - 0.04);
        float3 mc = mix(float3(0.95,0.92,0.82), float3(0.30,0.31,0.38), stripes(ph, lw, 1.0));
        col = mix(col, mc, disk);
      }
    }
    return col;
  }
  if (mode == 2) {           // 晓: 朱天
    float3 col = mix(F.horizon.rgb, F.accent.rgb, smoothstep(0.0, 0.13, el));
    col = mix(col, F.zenith.rgb, smoothstep(0.14, 0.55, el));
    float3 sd = F.sunDisk.xyz; float sang = acos(clamp(dot(d, sd), -1.0, 1.0));
    float disk = smoothstep(F.sunDisk.w + pxAng, F.sunDisk.w - pxAng, sang);
    col = mix(col, float3(1.0,0.90,0.66), disk);
    // 云: 拉长的版刻云带
    float2 q = float2(az*2.2 - t*0.05, el*11.0);
    float c = fbm5(q + float2(fbm3(q*0.6)*2.0, 0));
    float cl = smoothstep(0.46, 0.74, c) * smoothstep(0.0, 0.07, el);
    float ph = el*130.0 + fbm3(float2(az*5.0 - t*0.1, el*14.0))*6.0;
    float3 cc = mix(float3(0.98,0.84,0.60), F.ink.rgb, smoothstep(0.17, 0.42, el));
    col = mix(col, cc, stripes(ph, cl*0.95, 1.0)*F.sky.z);
    float ph2 = el*210.0 + sin(az*9.0 + el*20.0)*0.8;
    col = mix(col, F.ink.rgb, stripes(ph2, smoothstep(0.28, 0.75, el)*0.5, 1.0));
    return col;
  }
  if (mode == 3) {           // 裂天之后的虚空
    float3 col = float3(0.028,0.024,0.030);
    float st = stars(d, 45.0, 0.2, t, pxAng) + stars(d, 100.0, 0.18, t, pxAng)*0.7;
    col = mix(col, float3(0.9,0.86,0.76), saturate(st*F.sky.y));
    float gd = F.fx.z;
    if (gd > 0.0) {
      float3 gcol = mix(float3(0.78,0.30,0.08), float3(1.0,0.86,0.52), smoothstep(0.35, -0.02, el));
      float ph = el*80.0 + fbm3(float2(az*4.0 - t*0.12, el*7.0))*5.0;
      float w = saturate(smoothstep(0.6,-0.05,el)*1.2);
      col = mix(col, gcol, (stripes(ph, w, 1.0)*0.9 + 0.1*w)*gd);
    }
    return col;
  }
  if (F.sky.w > 0.0 && d.y < -0.001) {     // 终幕纸面延伸到画外
    float2 p = F.eye.xz + d.xz*(-F.eye.y/d.y); float2 uv = p/F.sky.w + 0.5;
    float pp = (0.94 + 0.12*fbm5(uv*float2(420.0, 90.0)))*(0.97 + 0.06*vnoise(uv*1500.0));
    return F.horizon.rgb*mix(1.0, pp, 1.0 - smoothstep(0.45, 0.95, F.fx.x));
  }
  return F.horizon.rgb;
}
fragment FOut skyF(FSOut in [[stage_in]], constant Frame& F [[buffer(0)]]) {
  float3 d = rayDir(F, in.ndc);
  float3 d2 = rayDir(F, in.ndc + float2(0.0, 2.0/F.res.y));
  float pxAng = length(d2 - d);
  FOut o; o.color = float4(skyColor(F, d, pxAng), 1); o.aux = float2(10000.0, 0.0); return o;
}
