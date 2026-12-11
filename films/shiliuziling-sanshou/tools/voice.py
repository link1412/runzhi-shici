"""只留朗诵人声: 分离出的 vocals 里还叠着伴奏的唱腔。朗诵是正中单声道(左右差约 -30dB),
唱腔与其混响铺满立体声(约 -7dB): 按左右一致性与侧声道估计做时频掩蔽, 再按句子起止开门。"""
import subprocess, sys
from pathlib import Path
import numpy as np
from scipy import signal, ndimage as ndi
ROOT = Path(__file__).resolve().parents[1]
(ROOT / "out").mkdir(exist_ok=True)   # 预览图写到 out/, 新克隆的仓库里还没有这个目录
SR = 44100
def load(p): return np.frombuffer(subprocess.run(["ffmpeg","-v","error","-i",str(p),"-f","f32le","-ac","2","-ar",str(SR),"-"], capture_output=True, check=True).stdout, np.float32).reshape(-1,2).astype(np.float64)
# 句段(录音时间, 秒): 起, 止, 起淡入, 收尾淡出
SEG = [(0.09,0.58,.02,.12),(1.18,3.45,.03,.10),(3.97,4.88,.02,.08),(5.00,7.30,.02,.12),(9.18,9.72,.02,.10),(10.30,13.46,.02,.12),
       (13.75,14.89,.02,.07),(15.05,17.68,.02,.12),(18.97,19.40,.02,.12),(20.07,22.45,.03,.12),(23.60,24.97,.03,.12),(25.53,28.22,.03,.14)]
if __name__ == "__main__":
    x = load(ROOT/"assets/audio/vocals.wav"); N = len(x)
    kw = dict(nperseg=2048, noverlap=2048-256)
    f, t, L = signal.stft(x[:,0], SR, **kw); _, _, R = signal.stft(x[:,1], SR, **kw)
    M = (L+R)/2; S = (L-R)/2
    sm = lambda a, s: ndi.gaussian_filter(a, s)
    PM = sm(np.abs(M)**2, (1.0,1.2)); PS = sm(np.abs(S)**2, (1.5,2.0))
    inside = np.zeros(len(t), bool)
    for a,b,_,_ in SEG: inside |= (t > a-0.1) & (t < b+0.25)
    gap = ~inside
    k = ndi.gaussian_filter1d(PM[:,gap].sum(1)/(PS[:,gap].sum(1)+1e-12), 6); k = np.clip(k, 1.0, 14.0)
    G1 = np.clip(1.0 - 1.25*k[:,None]*PS/(PM+1e-14), 0, 1)**0.7
    num = sm((L*np.conj(R)).real, (1.0,1.0)); den = sm((np.abs(L)**2+np.abs(R)**2)/2, (1.0,1.0))
    sim = num/(den+1e-14)
    G2 = np.clip((sim - 0.72)/0.24, 0, 1)
    G = G1*G2
    G = np.maximum(ndi.median_filter(G, (3,5)), G*0.5)
    G = 0.015 + 0.985*G
    _, y = signal.istft(G*M, SR, **kw); y = y[:N]
    ty = np.arange(len(y))/SR
    gate = np.zeros(len(y))
    for a,b,fi,fo in SEG:
        e = np.clip((ty-(a-fi))/fi, 0, 1)*np.clip(((b+fo)-ty)/fo, 0, 1)
        gate = np.maximum(gate, np.sin(e*np.pi/2)**2)
    y = y*gate
    y = signal.sosfilt(signal.butter(2, 75/(SR/2), "highpass", output="sos"), y)
    out = ROOT/"assets/audio/voice.wav"
    subprocess.run(["ffmpeg","-v","error","-y","-f","f32le","-ac","1","-ar",str(SR),"-i","-","-c:a","pcm_f32le",str(out)], input=y.astype(np.float32).tobytes(), check=True)
    mid = x.mean(1)
    def db(v): return 20*np.log10(np.sqrt((v**2).mean())+1e-12)
    for a,b,*_ in SEG: 
        i,j = int(a*SR), int(b*SR); print(f"{a:5.2f}-{b:5.2f}  保留 {db(y[i:j])-db(mid[i:j]):5.1f} dB", end=" | ")
    print()
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    fig, ax = plt.subplots(3,1, figsize=(20,11))
    for a_, v, name in ((ax[0], mid, "demucs vocals (mid)"), (ax[1], y, "voice (ours)")):
        ff,tt,Z = signal.stft(v, SR, nperseg=2048, noverlap=1536); a_.imshow(20*np.log10(np.abs(Z[:380])+1e-6), origin="lower", aspect="auto", extent=[0,tt[-1],0,ff[379]], vmin=-105, vmax=-25); a_.set_title(name)
    hop = 441; e = 20*np.log10(np.sqrt(np.convolve(y**2, np.ones(882)/882, "same"))[::hop]+1e-6); ax[2].plot(np.arange(len(e))*0.01, e); ax[2].set_ylim(-70,0)
    for a_ in ax: a_.set_xlim(0, N/SR); a_.set_xticks(range(0,34))
    plt.tight_layout(); plt.savefig(ROOT/"out/voice.png", dpi=80)
