import numpy as np, soundfile as sf, librosa, json, matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
(ROOT / "out").mkdir(exist_ok=True)   # 预览图写到 out/, 新克隆的仓库里还没有这个目录
m, sr = sf.read(ROOT/"assets/audio/music.wav", dtype="float32"); m = m.mean(1)
v, _ = sf.read(ROOT/"assets/audio/vocals.wav", dtype="float32"); v = v.mean(1)
hop = 441
rms = librosa.feature.rms(y=m, frame_length=2048, hop_length=hop)[0]
vr = librosa.feature.rms(y=v, frame_length=2048, hop_length=hop)[0]
oenv = librosa.onset.onset_strength(y=m, sr=sr, hop_length=hop, aggregate=np.median)
on = librosa.onset.onset_detect(onset_envelope=oenv, sr=sr, hop_length=hop, units="time", delta=0.35, wait=12)
tempo, beats = librosa.beat.beat_track(onset_envelope=oenv, sr=sr, hop_length=hop, units="time")
low = librosa.feature.melspectrogram(y=m, sr=sr, hop_length=hop, n_mels=8, fmax=250).sum(0)
lo = librosa.onset.onset_strength(S=librosa.power_to_db(librosa.feature.melspectrogram(y=m, sr=sr, hop_length=hop, n_mels=16, fmax=200)), sr=sr, hop_length=hop)
lon = librosa.onset.onset_detect(onset_envelope=lo, sr=sr, hop_length=hop, units="time", delta=0.3, wait=20)
strength = [(round(float(t),2), round(float(oenv[int(t*sr/hop)]),2)) for t in on]
print("tempo", tempo, "beats", np.round(beats,2).tolist())
print("onsets", strength)
print("low onsets", np.round(lon,2).tolist())
t = np.arange(len(rms))*hop/sr
S = librosa.amplitude_to_db(np.abs(librosa.stft(m, n_fft=2048, hop_length=hop)), ref=np.max)
fig, ax = plt.subplots(4,1, figsize=(22,12), sharex=True)
ax[0].plot(t, rms, label="music"); ax[0].plot(np.arange(len(vr))*hop/sr, vr, label="voice"); ax[0].legend()
ax[1].imshow(S, origin="lower", aspect="auto", extent=[0,len(m)/sr,0,sr/2]); ax[1].set_ylim(0,8000)
ax[2].plot(t[:len(oenv)], oenv[:len(t)]); [ax[2].axvline(x, color="r", lw=0.5) for x in beats]
ax[3].plot(t[:len(lo)], lo[:len(t)]); ax[3].set_xticks(range(0,34))
al = json.loads((ROOT/"assets/audio/alignment.json").read_text())
for l in al["lines"]:
    ax[0].axvline(l["start"], color="k", ls="--", lw=0.8)
plt.tight_layout(); plt.savefig(ROOT/"out/music.png", dpi=80)
env = {"hop": hop/sr, "rms": np.round(rms/rms.max(),4).tolist(), "onset": np.round(oenv/oenv.max(),4).tolist(), "low": np.round(lo/lo.max(),4).tolist(), "beats": np.round(beats,3).tolist()}
(ROOT/"assets/audio/music.json").write_text(json.dumps(env))
