
// ---------- 马 ----------
struct HorseI { float4 pos; float4 anim; float4 rider; float4 body; float4 head; };   // pos.w=cell高; anim: frame, flip, tilt, rimGain; head: x,y,cap,-
struct HOut { float4 pos [[position]]; float2 uv; float2 q; float3 wp; float4 anim; float4 rider; float4 body; float4 head; };
vertex HOut horseV(uint vid [[vertex_id]], uint iid [[instance_id]], constant Frame& F [[buffer(0)]], const device HorseI* I [[buffer(1)]]) {
  const float2 C[6] = { {0,0},{1,0},{0,1},{0,1},{1,0},{1,1} };
  HorseI h = I[iid]; float2 q = C[vid];
  float H = h.pos.w, W = H*768.0/576.0;
  float2 off = float2((q.x - 0.5)*W, (520.0/576.0 - q.y)*H);
  float c = cos(h.anim.z), s = sin(h.anim.z); off = float2(c*off.x - s*off.y, s*off.x + c*off.y);
  float3 R = normalize(float3(F.camR.x, 0.0, F.camR.z));
  float3 wp = h.pos.xyz + R*off.x + float3(0,1,0)*off.y;
  HOut o; o.pos = F.viewProj*float4(wp,1);
  float u = h.anim.y > 0.0 ? q.x : 1.0 - q.x;
  float fr = floor(h.anim.x + 0.5);
  float2 cell = float2(fmod(fr, 4.0), floor(fr/4.0));
  o.uv = (cell + float2(clamp(u, 0.004, 0.996), clamp(q.y, 0.004, 0.996)))/float2(4.0, 5.0);
  o.q = float2(u, q.y); o.wp = wp; o.anim = h.anim; o.rider = h.rider; o.body = h.body; o.head = h.head; return o;
}
fragment FOut horseF(HOut in [[stage_in]], constant Frame& F [[buffer(0)]], texture2d<float> A [[texture(0)]]) {
  float4 s = A.sample(smp, in.uv);
  float sdf = s.g;
  float capK = 0.0, starK = 0.0;
  if (in.head.z > 0.5) {           // 红军八角帽 + 红星
    float2 c = (in.q - in.head.xy)*float2(768.0, 576.0) - float2(1.0, 6.0);
    float crown = max(max(abs(c.x) - 15.0, abs(c.y + 1.0) - 9.0), (abs(c.x)*0.55 + abs(c.y+1.0)) - 14.5);
    float2 b = c - float2(14.0, 8.0); float brim = max(abs(b.x) - 8.0, abs(b.y - b.x*0.22) - 2.6);
    float cd = min(crown, brim); float aw = fwidth(cd) + 1e-4;
    capK = saturate(-cd/aw + 0.5);
    float sd = length(c - float2(8.0, 0.0)) - 3.6; starK = saturate(-sd/aw + 0.5)*capK;
  }
  if (sdf < 0.5 && capK < 0.5) discard_fragment();
  float2 tx = float2(1.0/3072.0, 1.0/2880.0)*3.0;
  float gx = A.sample(smp, in.uv + float2(tx.x,0)).g - A.sample(smp, in.uv - float2(tx.x,0)).g;
  float gy = A.sample(smp, in.uv + float2(0,tx.y)).g - A.sample(smp, in.uv - float2(0,tx.y)).g;
  float2 outw = -normalize(float2(gx*(in.anim.y>0?1.0:-1.0), gy) + 1e-6);   // 屏幕向: x右 y下
  float2 L2 = normalize(float2(F.sun.x*F.camR.x + F.sun.z*F.camR.z, -(F.sun.y*1.2 + 0.25)));
  float lit = saturate(dot(outw, L2)*0.75 + 0.25);
  float depth = (sdf - 0.5)*48.0;                    // 图集像素
  float apx = max(fwidth(depth), 1e-3);              // 图集像素 / 屏幕像素
  float rimPx = depth/apx;
  float3 col = in.body.rgb;
  float rm = smoothstep(0.45, 0.55, s.b);
  col = mix(col, in.rider.rgb, rm*in.rider.w);
  float big = saturate(1.6 - apx*0.35);
  // 刻边与肌理: 受光侧的白刀
  float rimW = (2.4 + 3.8*big)*F.res.z*(0.3 + lit);
  float rim = saturate((rimW - rimPx) + 0.5) * smoothstep(0.34, 0.62, lit) * in.anim.w;
  // 排刀: 从亮边向内收尖的斜向短刻线
  float2 cp = in.q*float2(768.0, 576.0);
  float taper = smoothstep(27.0, 3.0, depth);
  float band = smoothstep(2.0, 4.0, depth) * taper * smoothstep(0.50, 0.92, lit) * big;
  float hatch = stripes((cp.x*0.78 - cp.y*0.62)/7.2 + vnoise(cp*0.045)*1.1, saturate(0.62*band*(0.55 + 0.9*vnoise(cp*0.11))), 1.0) * step(0.001, band);
  float3 lc = mix(F.accent.rgb, F.paper.rgb, 0.65);
  col = mix(col, lc, saturate(max(rim, hatch*in.anim.w*0.85)));
  if (capK > 0.5) { float2 c = (in.q - in.head.xy)*float2(768.0, 576.0); col = mix(F.ink.rgb, lc, (c.y < -1.0 && c.y > -4.0 + 0.0) ? 0.6 : 0.0); col = mix(col, float3(0.92,0.16,0.08), starK); }
  float dist = distance(in.wp, F.eye.xyz);
  float da = saturate((dist - F.fogP.z)/F.fogP.w); col = mix(col, F.horizon.rgb, da*da*(3-2*da)*0.9*in.body.w);
  if (F.fog.w > 0.0) { float hm = saturate((F.fogP.x - in.wp.y)/F.fogP.y); col = mix(col, F.fog.rgb, hm*F.fog.w*0.8); }
  FOut o; o.color = float4(col,1); o.aux = float2(dist, 2.0); return o;
}

// ---------- 红旗 ----------
struct FlagI { float4 pos; float4 info; float4 wind; };   // info: poleH, len, wid, phase
struct GOut { float4 pos [[position]]; float2 uv; float kind; float slope; float3 wp; };
vertex GOut flagV(uint vid [[vertex_id]], uint iid [[instance_id]], constant Frame& F [[buffer(0)]], const device FlagI* I [[buffer(1)]]) {
  FlagI f = I[iid]; const float2 C[6] = { {0,0},{1,0},{0,1},{0,1},{1,0},{1,1} };
  GOut o; float3 up = float3(0,1,0); float3 w = normalize(f.wind.xyz); float t = F.eye.w; float3 wp;
  if (vid < 6) {
    float2 q = C[vid]; float3 R = normalize(float3(F.camR.x,0,F.camR.z));
    float poleH = f.info.x;
    wp = f.pos.xyz + R*(q.x-0.5)*(poleH > 0.0 ? f.info.y*0.05 : 0.0) + up*q.y*poleH*1.04; o.uv = q; o.kind = 0; o.slope = 0;
  } else {
    uint k = vid - 6; uint cell = k/6; float2 q = C[k%6];
    float2 uv = (float2(cell % 24, cell/24) + q) / float2(24.0, 8.0);
    float u = uv.x, v = uv.y; float3 side = normalize(cross(up, w));
    float ph = u*7.5 - t*11.0 + f.info.w + v*1.3;
    float disp = sin(ph)*u*0.14 + sin(ph*1.9+1.0)*u*0.05;
    float lift = sin(u*5.0 - t*8.0 + f.info.w*2.0)*u*0.10 - u*u*0.12;
    wp = f.pos.xyz + up*(f.info.x - v*f.info.z*(1.0 - u*0.12) + lift*f.info.z) + w*u*f.info.y + side*disp*f.info.y;
    o.uv = uv; o.kind = 1; o.slope = cos(ph)*saturate(u*3.0);
  }
  o.pos = F.viewProj*float4(wp,1); o.wp = wp; return o;
}
fragment FOut flagF(GOut in [[stage_in]], constant Frame& F [[buffer(0)]]) {
  float3 col;
  if (in.kind < 0.5) col = F.ink.rgb;
  else {
    float3 red = float3(0.80, 0.13, 0.07);
    float shade = in.slope*0.5 + 0.5;
    col = mix(red*0.45, red*1.15, smoothstep(0.1, 0.8, shade));
    float hl = stripes(in.uv.y*13.0 + sin(in.uv.x*9.0)*0.6, saturate((shade-0.62)*1.7), 1.0);
    col = mix(col, float3(1.0,0.66,0.42), hl*0.8);
    float dk = stripes(in.uv.x*17.0 + in.uv.y*3.0, saturate((0.38-shade)*1.8), 1.0);
    col = mix(col, F.ink.rgb, dk);
    float edge = min(min(in.uv.y, 1.0-in.uv.y), 1.0-in.uv.x); if (edge < fwidth(edge)*1.3*F.res.z) col = F.ink.rgb;
  }
  float dist = distance(in.wp, F.eye.xyz);
  float da = saturate((dist - F.fogP.z)/F.fogP.w); col = mix(col, F.horizon.rgb, da*da*0.8);
  FOut o; o.color = float4(col,1); o.aux = float2(dist, 4.0); return o;
}

// ---------- 火把与星 ----------
struct TorchI { float4 pos; float4 prm; };   // pos.w=size ; prm: phase, intensity, figure, starMix
struct TOutS { float4 pos [[position]]; float2 p; float4 prm; float3 wp; float pxs; };
vertex TOutS torchV(uint vid [[vertex_id]], uint iid [[instance_id]], constant Frame& F [[buffer(0)]], const device TorchI* I [[buffer(1)]]) {
  TorchI t = I[iid]; const float2 C[6] = { {-1,0},{1,0},{-1,1},{-1,1},{1,0},{1,1} };
  float2 q = C[vid]; float2 p = float2(q.x*0.9, q.y*2.4 - 0.15);
  float3 R = F.camR.xyz, U = float3(0,1,0);
  float dist = distance(t.pos.xyz, F.eye.xyz);
  float pix = dist*2.0/(F.res.y*length(float3(F.viewProj[0][1],F.viewProj[1][1],F.viewProj[2][1])));  // 世界单位/像素
  float s = max(t.pos.w, pix*3.2*F.res.z);          // 远处至少几个像素
  float3 wp = t.pos.xyz + (R*p.x + U*p.y)*s;
  TOutS o; o.pos = F.viewProj*float4(wp,1); o.p = p; o.prm = t.prm; o.wp = wp; o.pxs = s/pix; return o;
}
fragment FOut torchF(TOutS in [[stage_in]], constant Frame& F [[buffer(0)]]) {
  float2 p = in.p; float t = F.eye.w; float ph = in.prm.x;
  float aa = fwidth(p.x)*1.2 + 1e-4;
  // 火焰
  float2 fp = p - float2(0.22, 1.28);
  float flick = vnoise(float2(fp.y*3.0 - t*9.0 + ph, ph*3.1)) - 0.5;
  fp.x += flick*saturate(fp.y+0.2)*0.55 + saturate(fp.y)*0.35;
  float taper = fp.y > 0.0 ? 1.0 + fp.y*2.6 : 1.0;
  float fd = length(float2(fp.x*taper*1.25, fp.y*(fp.y > 0.0 ? 0.55 : 1.15))) - 0.30*(0.9+0.2*sin(t*13.0+ph));
  float starMix = in.prm.w;
  float3 col; float alpha = 0.0;
  float flame = saturate(-fd/aa + 0.5);
  float core = saturate(-(fd+0.15)/aa + 0.5);
  col = mix(float3(0.93,0.30,0.07), float3(1.0,0.86,0.48), core);
  col = mix(col, float3(0.98,0.93,0.82), starMix);
  alpha = flame;
  if (in.prm.z > 0.5 && in.prm.z < 1.5 && in.pxs > 5.0*F.res.z) {       // 举火把的战士
    float head = length(p - float2(-0.12, 0.86)) - 0.135;
    float cap = max(abs(p.x + 0.12) - 0.19, abs(p.y - 0.97) - 0.055);
    float bw = mix(0.30, 0.17, saturate((p.y-0.2)/0.55));
    float body = max(abs(p.x + 0.12 - (0.62-p.y)*0.08) - bw, abs(p.y - 0.50) - 0.24);
    float legA = max(abs(p.x + 0.26 - (0.3-p.y)*0.35) - 0.07, abs(p.y - 0.14) - 0.17);
    float legB = max(abs(p.x - 0.02 + (0.3-p.y)*0.35) - 0.07, abs(p.y - 0.14) - 0.17);
    float2 a = float2(-0.05, 0.62), b = float2(0.22, 1.05); float2 pa = p-a, ba = b-a;
    float arm = length(pa - ba*saturate(dot(pa,ba)/dot(ba,ba))) - 0.055;
    float fig = min(min(min(head, cap), min(body, arm)), min(legA, legB));
    float fa = saturate(-fig/aa + 0.5);
    float3 fc = F.ink.rgb;
    float rimf = saturate(-fig/aa+0.5) * saturate((fig + 0.07)/aa) * saturate((p.x+0.14)*4.0);
    fc = mix(fc, float3(0.95,0.45,0.12), rimf);
    col = mix(col, fc, fa*(1.0-flame)); alpha = max(alpha, fa);
  }
  if (in.prm.z > 1.5) {                                  // 四芒星(与天幕刻星同形)
    float2 sp = float2(p.x, p.y - 1.05);
    float sd = sqrt(abs(sp.x)) + sqrt(abs(sp.y)) - 0.93;
    float sw = fwidth(sd) + 1e-4;
    alpha = saturate(-sd/sw + 0.5); col = float3(0.99, 0.95, 0.86);
  }
  if (alpha < 0.5) discard_fragment();
  col *= 0.6 + 0.4*in.prm.y;
  float dist = distance(in.wp, F.eye.xyz);
  FOut o; o.color = float4(col,1); o.aux = float2(dist, in.prm.z > 1.5 ? 0.2 : 5.0); return o;     // 星不勾墨线
}
struct GlOut { float4 pos [[position]]; float2 p; float4 prm; };
vertex GlOut glowV(uint vid [[vertex_id]], uint iid [[instance_id]], constant Frame& F [[buffer(0)]], const device TorchI* I [[buffer(1)]]) {
  TorchI t = I[iid]; const float2 C[6] = { {-1,-1},{1,-1},{-1,1},{-1,1},{1,-1},{1,1} };
  float2 q = C[vid]; float s = t.pos.w;
  float3 toCam = normalize(F.eye.xyz - t.pos.xyz);
  float3 wp = t.pos.xyz + float3(0, s*1.3, 0) + (F.camR.xyz*q.x + F.camU.xyz*q.y)*s*3.2 + toCam*s*1.5;
  GlOut o; o.pos = F.viewProj*float4(wp,1); o.p = q; o.prm = t.prm; return o;
}
fragment float4 glowF(GlOut in [[stage_in]], constant Frame& F [[buffer(0)]]) {
  float r = length(in.p); if (r > 1.0) discard_fragment();
  float g = exp(-r*r*7.0)*0.55 + exp(-r*r*60.0)*0.35; g *= (1.0 - r);
  float3 c = mix(float3(0.95,0.36,0.08), float3(0.85,0.82,0.75), in.prm.w);
  float fl = 0.85 + 0.15*sin(F.eye.w*11.0 + in.prm.x*7.0);
  return float4(c*g*in.prm.y*fl, 0.0);
}
