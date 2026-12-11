"""逐字对齐: demucs 人声 + 中文 wav2vec2 CTC 强制对齐 (方法沿用 shici-yongmei/tools/align/align_w2v.py)."""
import json, sys
from pathlib import Path
import numpy as np, soundfile as sf, torch, torchaudio
from scipy.signal import resample_poly
from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor

ROOT = Path(__file__).resolve().parents[1]
MODEL = "jonatasgrosman/wav2vec2-large-xlsr-53-chinese-zh-cn"
LINES = ["山","快马加鞭未下鞍","惊回首","离天三尺三",
         "山","倒海翻江卷巨澜","奔腾急","万马战犹酣",
         "山","刺破青天锷未残","天欲堕","赖以拄其间"]
STANDINS_ALT = {"酣":"寒含汉","锷":"饿恶","澜":"兰栏","拄":"主朱","鞍":"安","堕":"舵度"}
TITLE = "--title" in sys.argv

x, sr = sf.read(ROOT/"assets/audio/vocals.wav", dtype="float32")
mono = x.mean(1)
y = resample_poly(mono, 160, 441).astype("float32")
SR = 16000
proc = Wav2Vec2Processor.from_pretrained(MODEL, local_files_only=True)
model = Wav2Vec2ForCTC.from_pretrained(MODEL, local_files_only=True).eval()
vocab = proc.tokenizer.get_vocab(); blank = proc.tokenizer.pad_token_id
w = torch.from_numpy(y)[None]
w = (w - w.mean()) / (w.std() + 1e-7)
with torch.inference_mode():
    em = torch.log_softmax(model(w).logits, -1)
frame = len(y) / em.shape[1] / SR
# free greedy decode: what is actually spoken (checks for a title or extra words)
best = em[0].argmax(-1).tolist(); inv = {v:k for k,v in vocab.items()}
dec, prev = [], None
for t,i in enumerate(best):
    if i != prev and i != blank: dec.append((round(t*frame,2), inv[i]))
    prev = i
print("greedy:", " ".join(f"{c}@{t}" for t,c in dec))
text = "".join(LINES)
ids, used = [], []
for ch in text:
    c = ch if ch in vocab else next((s for s in STANDINS_ALT.get(ch, "") if s in vocab), ch)
    if c not in vocab: raise SystemExit(f"{ch} not in vocab")
    if c != ch: used.append(ch+"->"+c)
    ids.append(vocab[c])
print("standins", used)
lab, sc = torchaudio.functional.forced_align(em, torch.tensor([ids]), blank=blank)
spans = torchaudio.functional.merge_tokens(lab[0], sc[0].exp(), blank=blank)
assert len(spans) == len(ids)
# energy envelope for onset refinement
hop = 0.005; h = int(SR*hop); wl = int(SR*0.02)
fr = np.lib.stride_tricks.sliding_window_view(y, wl)[::h]
db = 10*np.log10((fr**2).mean(1)+1e-10); db = np.convolve(db, np.ones(5)/5, "same")
chars=[]; k=0
for li,line in enumerate(LINES):
    for ci,ch in enumerate(line):
        s = spans[k]; chars.append(dict(ch=ch, line=li, col=ci, pc=round(s.start*frame,3), raw_end=round(s.end*frame,3), conf=round(float(s.score),3))); k+=1
for i,c in enumerate(chars):
    prevpc = chars[i-1]["pc"] if i else 0.0
    lo = int(max(prevpc+0.08, c["pc"]-0.30)/hop); hi = int(c["pc"]/hop)
    if hi-lo >= 4:
        seg = db[lo:hi+20]; floor = np.percentile(db[lo:hi+1],10); top = np.percentile(db[hi:hi+20],90)
        j = hi
        if top-floor >= 6:
            thr = floor+0.35*(top-floor)
            while j > lo and db[j-1] >= thr: j -= 1
        c["start"] = round(j*hop+0.01,3)
    else:
        c["start"] = c["pc"]
# line voice-off: energy 28 dB under line peak for 0.12 s
lines=[]
for li,line in enumerate(LINES):
    cs=[c for c in chars if c["line"]==li]
    nxt = [c for c in chars if c["line"]==li+1]
    limit = nxt[0]["start"] if nxt else len(y)/SR
    a=int(cs[0]["start"]/hop); last=int(cs[-1]["pc"]/hop); b=int(limit/hop)
    pk = db[a:last+60].max(); run=0; off=limit
    for j in range(last, min(b, len(db))):
        run = run+1 if db[j] < pk-28 else 0
        if run >= 24: off=(j-23)*hop; break
    cs[-1]["end"]=round(off,3)
    for p,q in zip(cs,cs[1:]): p["end"]=round(q["start"],3)
    lines.append(dict(text=line, poem=li//4, start=cs[0]["start"], end=cs[-1]["end"]))
out=dict(duration=round(len(y)/SR,3), method="demucs htdemucs_ft vocals + wav2vec2-zh CTC forced_align", chars=chars, lines=lines)
(ROOT/"assets/audio/alignment.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
for l in lines:
    cs=[c for c in chars if c["line"]==lines.index(l)]
    print(f"{l['start']:6.2f}-{l['end']:6.2f} {l['text']}  | " + " ".join(f"{c['ch']}{c['start']:.2f}/{c['pc']:.2f}({c['conf']:.2f})" for c in cs))
