
// ---------- 剑峰 ----------
struct MV { float4 pos; float4 nrm; float4 uv; };     // uv: u(绕), v(高 0..1), edge(0..1), crevice
struct SwordU { float4 offset; float4 glint; float4 edgeCol; };   // offset xyz; glint: y, gain, edgeGold, foam
struct SOut { float4 pos [[position]]; float3 wp; float3 n; float4 uv; };
vertex SOut swordV(uint vid [[vertex_id]], constant Frame& F [[buffer(0)]], const device MV* V [[buffer(1)]], constant SwordU& U [[buffer(2)]]) {
  SOut o; float3 wp = V[vid].pos.xyz + U.offset.xyz; o.pos = F.viewProj*float4(wp,1); o.wp = wp; o.n = V[vid].nrm.xyz; o.uv = V[vid].uv; return o;
}
fragment FOut swordF(SOut in [[stage_in]], constant Frame& F [[buffer(0)]], constant SwordU& U [[buffer(2)]], texture2d<float> Torch [[texture(4)]]) {
  float3 n = normalize(in.n); float3 V = normalize(F.eye.xyz - in.wp); float3 L = F.sun.xyz;
  float u = in.uv.x, v = in.uv.y;
  float diff = saturate(dot(n, L));
  float rim = pow(1.0 - saturate(dot(n,V)), 2.5);
  float strata = fbm3(float2(u*38.0, v*55.0));
  float tone = diff*F.sun.w + F.look.y*in.uv.w + rim*F.look.z*saturate(0.6+dot(n,L)) + (strata-0.5)*0.35 - (1.0-in.uv.w)*0.35;
  tone = smoothstep(0.02, 1.02, saturate(tone*F.look.x));
  float K = 260.0; float warp = fbm3(float2(u*30.0, v*13.0))*2.6 + fbm3(float2(u*90.0, v*60.0))*0.7;
  float fw = fwidth(u)*K; if (fw > 0.5*K*0.2) fw = 0.0;      // 接缝
  float lvl = max(0.0, log2(max(fw*F.look.w*F.res.z*0.85, 1.0)));
  float l0 = floor(lvl); float t = smoothstep(0.3, 0.7, lvl - l0);
  float c[2];
  for (int i=0;i<2;i++) { float sc = exp2(l0 + float(i));
    float ph = (u*K + warp)/sc; float d = abs(fract(ph)-0.5)*2.0; float aa = max(fw/sc*2.0, 0.03);
    float dash = vnoise(float2(floor(ph)*7.3, v*70.0/sc + floor(ph)));
    c[i] = lineCov(tone*1.12 - 0.02 - smoothstep(0.62, 0.9, dash)*0.45*(1.0-tone), d, aa); }
  float cov = mix(c[0], c[1], t);
  float3 light = mix(F.accent.rgb, F.paper.rgb, smoothstep(0.45, 0.9, tone));
  float3 col = mix(F.ink.rgb, light, cov);
  // 锷: 两侧刃口
  float edge = in.uv.z;
  float gl = exp(-pow((v - U.glint.x)/0.07, 2.0))*U.glint.y;
  float edgeLine = smoothstep(0.90, 0.985, edge);
  float3 gold = U.edgeCol.rgb;
  col = mix(col, gold, saturate(edgeLine*(U.glint.z + gl*1.4)));
  col += gold*gl*pow(edge, 6.0)*1.1;
  if (U.glint.w > 0.0) {      // 浪沫: 爪状白沫
    float foam = smoothstep(0.74, 0.99, v) ;
    float n = fbm5(float2(u*95.0, v*30.0 - F.eye.w*2.0));
    float fk = saturate((foam*1.5 + n - 1.05)*7.0);
    float dots = saturate((vnoise(float2(u*420.0, v*120.0 - F.eye.w*5.0)) - 0.80 + foam*0.18)*8.0)*smoothstep(0.55,0.8,v);
    float3 fc = mix(U.edgeCol.rgb, F.accent.rgb, stripes(u*520.0 + n*5.0, saturate(0.65 - n)*0.8, 1.0));
    col = mix(col, fc, saturate(max(fk, dots*0.9))*U.glint.w);
  }
  // 山脚云气
  float hm = saturate((F.fogP.x + (fbm3(in.wp.xz*0.2 + F.eye.w*0.1)-0.5)*F.fogP.y*1.5 - in.wp.y)/F.fogP.y);
  if (hm > 0.0 && F.fog.w > 0.0) { float mc = stripes(in.wp.y*2.4 + fbm3(in.wp.xz*0.25)*3.0, saturate(hm*1.15-0.1), 1.0); col = mix(col, mix(F.horizon.rgb, F.fog.rgb, mc), saturate(hm*1.3)*F.fog.w); }
  float dist = distance(in.wp, F.eye.xyz);
  FOut o; o.color = float4(col,1); o.aux = float2(dist, 6.0); return o;
}

// ---------- 巨澜 ----------
struct WOut { float4 pos [[position]]; float3 wp; float4 uv; float4 n; };
vertex WOut waveV(uint vid [[vertex_id]], constant Frame& F [[buffer(0)]], const device MV* V [[buffer(1)]]) {
  WOut o; float3 wp = V[vid].pos.xyz; o.pos = F.viewProj*float4(wp,1); o.wp = wp; o.uv = V[vid].uv; o.n = V[vid].nrm; return o;
}
fragment FOut waveF(WOut in [[stage_in]], constant Frame& F [[buffer(0)]]) {
  float s = in.uv.x, v = in.uv.y; float kind = in.uv.z; float dim = in.uv.w; float t = F.eye.w;
  float3 ink = float3(0.075, 0.030, 0.030), red = float3(0.70, 0.15, 0.08), foam = float3(0.97, 0.92, 0.78), mid = float3(0.93, 0.55, 0.28);
  float3 col;
  if (kind > 1.5) col = ink;                       // 爪沫衬黑
  else if (kind > 0.5) {                          // 爪沫
    float ln = stripes(in.n.x*3.4 + vnoise(float2(in.n.y*9.0, in.n.x*3.0))*0.5, saturate(in.n.x*0.9 - 0.25)*0.5, 1.0);
    col = mix(foam, red, ln);
  } else {
    // 顺浪势的长刀: v=0 内凹面, v=1 浪脊
    float warp = fbm3(float2(s*7.0 - t*0.7, v*3.0))*1.5 + sin(s*19.0 - t*2.2)*0.18;
    float ph = v*26.0 + warp;
    float band = 0.5 + 0.5*sin(v*17.0 + fbm3(float2(s*4.0 - t*0.5, v*2.0))*5.0);
    float lightK = smoothstep(0.18, 1.0, v)*0.62 + band*0.45 - 0.22 + smoothstep(0.45, 0.85, s)*0.1;
    float dash = vnoise(float2(floor(ph)*7.7, s*28.0 - t*2.0));
    float w = saturate(lightK - smoothstep(0.62, 0.95, dash)*0.35);
    float c = stripes(ph, w, 1.0);
    float3 lc = mix(red, mid, smoothstep(0.55, 0.85, lightK)); lc = mix(lc, foam, smoothstep(0.78, 1.0, lightK));
    col = mix(ink, lc, c);
    // 细刀
    col = mix(col, ink, stripes(ph*3.0 + 0.3, saturate(0.5 - lightK)*0.5, 1.0)*c);
    // 浪脊白沫
    float edge = 1.0 - v;
    float sc = abs(fract(s*34.0 + fbm3(float2(s*9.0, t))*1.2) - 0.5)*2.0;
    float fw_ = (0.045 + 0.085*sc*sc)*smoothstep(0.18, 0.55, s);
    float ffoam = saturate((fw_ - edge)/max(fwidth(edge), 1e-4) + 0.5);
    col = mix(col, foam, ffoam);
    float ring = saturate((fw_ + 0.018 - edge)/max(fwidth(edge),1e-4) + 0.5)*(1.0 - ffoam)*smoothstep(0.18,0.5,s);
    col = mix(col, ink, ring);
    float dots = saturate((vnoise(float2(s*260.0 - t*3.0, v*90.0)) - 0.90 + smoothstep(0.7, 1.0, v)*0.17*smoothstep(0.3,0.6,s))*14.0)*step(0.62, v);
    col = mix(col, foam, dots);
  }
  col = mix(col, F.horizon.rgb, dim);
  float dist = distance(in.wp, F.eye.xyz);
  FOut o; o.color = float4(col,1); o.aux = float2(dist, 7.0); return o;
}

// ---------- 天穹碎片 ----------
struct ShV { float4 rest; float4 info; };             // rest.xyz, w=到边距离 ; info.x=cell, y=到冲击点弧长, z=rand
struct ShOut { float4 pos [[position]]; float3 rest; float3 wp; float edge; float arc; float rnd; float fall; };
vertex ShOut shardV(uint vid [[vertex_id]], constant Frame& F [[buffer(0)]], const device ShV* V [[buffer(1)]], const device float4x4* M [[buffer(2)]], const device float4* S [[buffer(3)]]) {
  ShV s = V[vid]; uint c = uint(s.info.x + 0.5); float4 wp = M[c]*float4(s.rest.xyz,1);
  ShOut o; o.pos = F.viewProj*wp; o.wp = wp.xyz; o.rest = s.rest.xyz; o.edge = s.rest.w; o.arc = s.info.y; o.rnd = s.info.z; o.fall = S[c].x; return o;
}
fragment FOut shardF(ShOut in [[stage_in]], constant Frame& F [[buffer(0)]]) {
  float3 fn = cross(dfdx(in.wp), dfdy(in.wp)); float3 on = in.rest - float3(0.0, -63.0, 0.0);
  float tilted = abs(dot(normalize(fn), normalize(on)));
  bool front = !(in.fall > 0.05 && tilted < 0.45);
  float3 d = normalize(in.rest); float az = atan2(d.x, -d.z), el = asin(clamp(d.y,-1.0,1.0)); float t = F.eye.w;
  float3 deep = F.zenith.rgb, mid = F.horizon.rgb;
  float3 col = mix(mid, deep, smoothstep(0.05, 0.8, el));
  float2 q = float2(d.x, d.z)*3.2/(0.35+d.y);
  float2 w = float2(fbm5(q*0.9 + float2(t*0.06,0)), fbm5(q*0.9 + float2(5.2, 1.3)));
  float cl = fbm5(q*0.75 + w*1.9 - float2(t*0.10, 0));
  float ph = el*95.0 + (w.x*9.0) + sin(az*6.0 + w.y*5.0)*1.2;
  float wdt = saturate(0.10 + smoothstep(0.42, 0.72, cl)*0.95)*smoothstep(0.0, 0.06, el);
  float3 lc = mix(F.accent.rgb, F.paper.rgb, smoothstep(0.55, 0.78, cl));
  col = mix(col, lc, stripes(ph, wdt, 1.0));
  // 峰顶接天处的光
  float arc = in.arc;
  float cr = F.misc.y;
  float falling = saturate(in.fall);
  col *= 1.0 - falling*0.22*(1.3 - tilted);
  if (!front) col = mix(F.ink.rgb, col*0.35, stripes(el*160.0 + az*20.0, 0.3, 1.0));
  if (cr > 0.0) {
    float jag = (vnoise(in.rest.xz*1.7)-0.5)*0.30 + (vnoise(in.rest.xz*6.0)-0.5)*0.10;
    float reach = saturate((cr - arc + jag*6.0)*0.35);
    float wline = F.misc.z*(0.35 + 0.65*saturate(1.4 - arc/(cr+1.0))) + falling*0.18;
    float e = in.edge + jag*0.35*F.misc.z;
    float aa = fwidth(in.edge) + 1e-4;
    float k = saturate((wline*reach - e)/aa + 0.5)*step(0.001, reach);
    float rimk = saturate((wline*reach*2.1 + 0.04 - e)/aa + 0.5)*(1.0-k)*step(0.001, reach);
    float gd = F.misc.w;
    float3 crackC = mix(float3(0.015,0.01,0.02), float3(1.0,0.80,0.36), gd);
    float3 rimC = mix(F.paper.rgb, float3(1.0,0.62,0.18), gd);
    col = mix(col, rimC, rimk*(0.9));
    col = mix(col, crackC, k);
    if (gd > 0.0) col += float3(1.0,0.62,0.22)*gd*exp(-max(in.edge,0.0)*1.4)*0.35*reach;
    // 刺破处崩开的碎纹
    float2 ip = in.rest.xz; float rr = length(ip);
    if (rr < 17.0) {
      float ang = atan2(ip.y, ip.x) + (vnoise(ip*0.55)-0.5)*0.55 + (vnoise(ip*2.1)-0.5)*0.12;
      float s9 = ang/6.28318*11.0; float id9 = floor(s9); float h9 = hash21(float2(fmod(id9+110.0, 11.0), 3.0));
      float dl = abs(fract(s9) - 0.5 - (h9-0.5)*0.5)*rr*0.571;
      float len9 = min(cr*1.3, 4.0 + h9*13.0);
      float wd = 0.16*saturate((len9 - rr)/max(len9,0.1));
      float k9 = saturate((wd - dl)/max(fwidth(dl),1e-3) + 0.5)*step(0.01, wd);
      col = mix(col, crackC, k9);
    }
  }
  // 补天后的金光
  float g = F.fx.z*smoothstep(38.0, 0.0, arc);
  col = mix(col, mix(col, float3(1.0,0.78,0.40), stripes(ph*0.5, 0.75, 1.0)), g*0.85);
  float dist = distance(in.wp, F.eye.xyz);
  FOut o; o.color = float4(col,1); o.aux = float2(dist, 3.0 + 0.0); return o;
}
