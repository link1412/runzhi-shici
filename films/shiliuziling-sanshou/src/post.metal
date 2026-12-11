
fragment float4 postF(FSOut in [[stage_in]], constant Frame& F [[buffer(0)]], texture2d<float> C [[texture(0)]], texture2d<float> A [[texture(1)]]) {
  float2 res = F.res.xy; float2 uv = float2(in.ndc.x*0.5+0.5, 0.5-in.ndc.y*0.5); float2 pc = uv*res;
  float px = F.res.z;
  // 微小的手刻抖动
  float2 jit = float2(vnoise(pc/(px*7.0)), vnoise(pc/(px*7.0)+19.0)) - 0.5;
  float2 suv = uv + jit*(1.3*px)/res;
  float ringK = 0.0, ringR = 0.0;
  if (F.shock.w >= 0.0) {
    float4 cp = F.viewProj*float4(F.shock.xyz, 1.0);
    if (cp.w > 0.0) {
      float2 c = float2(cp.x/cp.w*0.5+0.5, 0.5-cp.y/cp.w*0.5); float2 d = (uv - c)*float2(res.x/res.y, 1.0); float r = length(d);
      float age = F.shock.w; float R = 0.04 + 1.7*(1.0 - exp(-age*2.4)); float wd = 0.022 + age*0.08;
      float2 dn = d/max(r,1e-3); r += (fbm3(dn*4.5 + age*1.3) - 0.5)*(0.035 + age*0.12);          // 手刻的不齐
      float band = exp(-pow((r - R)/wd, 2.0)); float brk_ = smoothstep(0.28, 0.62, fbm3(dn*9.0 + r*7.0));
      ringK = band*exp(-age*3.0)*(0.25 + 0.75*brk_); ringR = r;
      suv += (d/max(r,1e-3))*float2(res.y/res.x, 1.0)*ringK*0.028;
    }
  }
  float3 col = C.sample(smp, suv).rgb;
  float2 a0 = A.sample(smpN, suv).rg; float d0 = a0.x;
  if (F.outline.x > 0.0 || F.outline.w > 0.0) {
    float r = F.outline.z*px; float farK = 0.0, nearK = 0.0, topK = 0.0;
    const float2 D[8] = { {0,-1},{0.71,-0.71},{-0.71,-0.71},{1,0},{-1,0},{0,1},{0.71,0.71},{-0.71,0.71} };
    for (int i=0;i<8;i++) {
      float2 a = A.sample(smpN, suv + D[i]*r/res).rg;
      float rel = (a.x - d0)/max(min(a.x, d0), 0.5);
      if (rel > 0.09) { farK = 1.0; if (D[i].y < -0.3) topK = 1.0; }
      float2 a2 = A.sample(smpN, suv + D[i]*r*1.5/res).rg;
      float rel2 = (d0 - a2.x)/max(min(a2.x, d0), 0.5);
      if (rel2 > 0.09 && a2.y > 0.5) nearK = 1.0;
    }
    if (farK > 0.0 && a0.y > 0.5 && a0.y < 1.5) col = mix(col, F.outlineColor.rgb, F.outline.x*mix(0.18, F.outline.y, topK));
    if (nearK > 0.0 && farK < 0.5) col = mix(col, F.ink.rgb, F.outline.w);
  }
  // 纸与墨的肌理
  float2 np = pc/px;
  float fiber = fbm3(np*float2(0.55, 0.11)) - 0.5;
  float tooth = vnoise(np*0.85) - 0.5;
  float lum = dot(col, float3(0.299,0.587,0.114));
  col *= 1.0 + (fiber*0.55 + tooth*0.7)*F.post.w*smoothstep(0.12, 0.7, lum);
  float speck = smoothstep(0.80, 0.92, vnoise(np*0.42 + 31.0))*vnoise(np*1.7);
  col = mix(col, F.ink.rgb, speck*0.30*F.post.w*4.0*smoothstep(0.3, 0.8, lum));
  float woodg = smoothstep(0.62, 0.9, fbm3(float2(np.x*0.006 + fbm3(np*0.004)*3.0, np.y*0.14)));
  col += float3(0.045,0.040,0.034)*woodg*smoothstep(0.22, 0.02, lum)*F.post.w*5.0*(0.5+vnoise(np*0.6));
  float2 q = (uv - 0.5)*float2(F.res.w, 1.0)/float2(F.res.w, 1.0);
  float rr = length(q*float2(1.15, 1.25));
  col *= 1.0 - F.post.z*smoothstep(0.35, 0.95, rr);
  if (F.impact.w > 0.0) { float sx = smoothstep(0.60, 0.93, uv.x + (fbm3(float2(uv.x*3.0, uv.y*5.0))-0.5)*0.08);
    float bands = 0.82 + 0.18*stripes(uv.y*res.y/(px*13.0) + vnoise(float2(uv.x*7.0, uv.y*30.0))*0.8, 0.55, 1.0);
    col = mix(col, F.impact.rgb, sx*F.impact.w*bands); }
  if (ringK > 0.004) col = mix(col, F.flashColor.rgb, stripes(ringR*res.y/(px*17.0) + vnoise(pc/(px*40.0))*0.7, saturate(ringK*1.1), 1.0)*saturate(ringK*2.0));
  if (F.wave.z > 0.001) {          // 甩镜: 横向刀痕
    float yy = uv.y*res.y/(px*9.0); float row = floor(yy); float r = hash21(float2(row, 5.0));
    float seg = smoothstep(0.60, 0.90, vnoise(float2(uv.x*(1.6 + 2.5*r) + F.eye.w*(8.0 + 9.0*r), row*3.17)));
    float th = stripes(yy, seg*0.62, 1.0)*F.wave.z;
    col = mix(col, r > 0.8 ? float3(0.80,0.20,0.10) : float3(0.90,0.87,0.76), th*0.62);
  }
  col = mix(col, F.flashColor.rgb, saturate(F.post.x));
  col *= 1.0 - saturate(F.post.y);
  return float4(col, 1);
}

// ---------- 书法与题字 ----------
struct OvI { float4 rect; float4 uvr; float4 fill; float4 line; float4 prm; float4 prm2; };
struct OvOut { float4 pos [[position]]; float2 uv; float2 q; float4 fill; float4 line; float4 prm; float4 prm2; };
vertex OvOut ovV(uint vid [[vertex_id]], uint iid [[instance_id]], constant Frame& F [[buffer(0)]], const device OvI* I [[buffer(1)]]) {
  const float2 C[6] = { {0,0},{1,0},{0,1},{0,1},{1,0},{1,1} };
  OvI o_ = I[iid]; float2 q = C[vid];
  float2 c = o_.rect.xy + o_.rect.zw*0.5; float s = 1.0 + o_.prm2.z;
  float2 p = c + (q - 0.5)*o_.rect.zw*s;
  OvOut o; o.pos = float4(p.x/F.res.w*2.0 - 1.0, 1.0 - p.y*2.0, 0, 1);
  o.uv = mix(o_.uvr.xy, o_.uvr.zw, q); o.q = q; o.fill = o_.fill; o.line = o_.line; o.prm = o_.prm; o.prm2 = o_.prm2; return o;
}
fragment float4 ovF(OvOut in [[stage_in]], constant Frame& F [[buffer(0)]], texture2d<float> G [[texture(0)]], texture2d<float> Tx [[texture(1)]]) {
  float prog = in.prm.x, op = in.prm.y, ow = in.prm.z; int mode = int(in.prm.w + 0.5);
  float3 col = float3(0); float a = 0.0;
  if (mode == 0) {
    float4 s = G.sample(smp, in.uv);
    float4 sn = G.sample(smpN, in.uv, level(0));
    float arr = (sn.b*255.0*256.0 + sn.a*255.0)/65535.0;
    float2 np = in.uv*float2(G.get_width(), G.get_height());
    float rough = (vnoise(np*0.19)-0.5)*0.030 + (vnoise(np*0.6)-0.5)*0.016;
    float sdf = s.g + rough + 0.022; float aa = fwidth(s.g)*0.75 + 1e-4;
    float pr = prog*1.025;
    float vis = prog >= 1.0 ? 1.0 : smoothstep(arr - 0.008, arr + 0.008, pr);
    vis *= step(0.0005, prog);
    float fa = smoothstep(0.5-aa, 0.5+aa, sdf)*vis;
    float oa = smoothstep(0.5-ow-aa, 0.5-ow+aa, sdf)*vis;
    float ga = smoothstep(0.02, 0.5-ow*0.6, s.g)*vis*in.prm2.y;
    float3 fc = in.fill.rgb;
    // 飞白与版纹
    float fb = smoothstep(0.66, 0.86, fbm3(np*float2(0.035, 0.30)));
    fc = mix(fc, in.line.rgb, fb*0.16*in.prm2.x);
    float front = prog < 1.0 ? smoothstep(0.10, 0.0, pr - arr)*step(arr, pr) : 0.0;
    fc = mix(fc, float3(1.0,0.80,0.36), front*0.85);
    col = in.line.rgb; a = ga*0.55;
    col = mix(col, in.line.rgb, oa); a = max(a, oa*in.line.a);
    col = mix(col, fc, fa); a = max(a, fa);
  } else {
    float4 s = Tx.sample(smp, in.uv);
    float rough = (vnoise(in.uv*float2(Tx.get_width(), Tx.get_height())*0.28)-0.5)*0.22;
    float aa = fwidth(s.r)*0.7 + 0.02;
    float fa = smoothstep(0.5-aa, 0.5+aa, s.r + rough);
    float edge = prog*1.16 - 0.08;
    float yy = in.q.y + (vnoise(float2(in.q.x*40.0, 0))-0.5)*0.015;
    float vis = smoothstep(yy - 0.012, yy + 0.012, edge);
    float front = smoothstep(0.07, 0.0, edge - yy)*step(yy, edge)*step(prog, 0.999);
    if (mode == 1) {
      float oa = smoothstep(0.02, 0.45, s.g)*0.7*in.line.a;
      col = in.line.rgb; a = oa*vis;
      float3 fc = mix(in.fill.rgb, float3(1.0,0.82,0.4), front*0.9);
      col = mix(col, fc, fa*vis); a = max(a, fa*vis);
    } else {   // 印章: R=印面 G=白文
      float body = smoothstep(0.5-aa, 0.5+aa, s.r + rough*0.8);
      float txt = smoothstep(0.5-aa, 0.5+aa, s.b);
      float wear = 1.0 - smoothstep(0.70, 0.92, fbm3(in.uv*float2(Tx.get_width(), Tx.get_height())*0.09))*0.55;
      col = mix(in.fill.rgb, in.line.rgb, txt); a = body*vis*wear;
    }
  }
  a *= op;
  return float4(col*a, a);
}
fragment float4 copyF(FSOut in [[stage_in]], constant float4& W [[buffer(0)]], texture2d<float> C [[texture(0)]]) {
  float2 uv = float2(in.ndc.x*0.5+0.5, 0.5-in.ndc.y*0.5);
  return float4(C.sample(smpN, uv).rgb*W.x, W.x);
}
kernel void downK(texture2d<float, access::read> S [[texture(0)]], texture2d<float, access::write> D [[texture(1)]], uint2 g [[thread_position_in_grid]]) {
  float2 sc = float2(S.get_width(), S.get_height())/float2(D.get_width(), D.get_height());
  float2 lo = float2(g)*sc, hi = float2(g+1)*sc; float3 acc = 0; float w = 0;
  for (int y = int(floor(lo.y)); y < int(ceil(hi.y - 1e-4)); y++) for (int x = int(floor(lo.x)); x < int(ceil(hi.x - 1e-4)); x++) {
    float wx = min(hi.x, float(x+1)) - max(lo.x, float(x)); float wy = min(hi.y, float(y+1)) - max(lo.y, float(y));
    float ww = wx*wy; acc += S.read(uint2(min(x, int(S.get_width())-1), min(y, int(S.get_height())-1))).rgb*ww; w += ww; }
  float3 c = acc/w; c += (hash21(float2(g) + 0.5) - 0.5)/255.0;
  D.write(float4(c, 1), g);
}
