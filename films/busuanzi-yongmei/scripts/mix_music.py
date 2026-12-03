# mix_music.py <video-only.mp4> <out.mp4> [--under 7] [--pause -24]: 方明's reading as the export lays it (from film 0)
# with 牵丝戏 (笛声纯享) under it from its first note, the picture's own track left as it is.
#
# The reading's loudness runs from -13 to -32 LUFS phrase by phrase while the flute stays put (-13.5 momentary, LRA
# 2.8): a fixed level for the flute either drowns the soft phrases or loses the flute. So it is ridden as a mixer
# would: while a phrase is read the flute sits UNDER LU below that phrase's own loudness (its momentary loudness,
# smoothed over a second), never above PAUSE; between phrases it comes back up to PAUSE (LUFS). Down in 0.15 s, up in
# 0.6 s; faded in over the picture's opening second and out over its last 2.5 s.
import argparse, os, re, subprocess
import numpy as np

A = os.path.join(os.path.dirname(__file__), '../assets/audio')
VOICE = f'{A}/fangming_yongmei_voice_nodate_48k.wav'
MUSIC = f'{A}/qiansixi_flute.wav'
SR = 48000
HOP = 0.1          # the envelope's step (s): ebur128's momentary values come every 0.1 s
MUSIC_M = -13.6    # the flute's own momentary loudness (LUFS; steady)
ACTIVE = -42.0     # the reading counts as reading above this momentary loudness


def pcm(path, dur):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-t', str(dur), '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).reshape(-1, 2)
    n = int(round(dur * SR))
    return np.pad(x, ((0, max(0, n - len(x))), (0, 0)))[:n]


def momentary(path, dur):
    """the momentary loudness (LUFS) every HOP s from 0 to dur"""
    out = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-t', str(dur), '-af',
                          'ebur128=metadata=1,ametadata=print:key=lavfi.r128.M:file=-', '-f', 'null', '-'],
                         capture_output=True, text=True).stdout
    ts, ms = [], []
    for t, m in re.findall(r'pts_time:([\d.]+)[^\n]*\n[^\n]*lavfi\.r128\.M=([-\w.]+)', out):
        ts.append(float(t)); ms.append(float(m) if m not in ('nan', '-inf', 'inf') else -120.0)
    grid = np.arange(0, dur, HOP)
    # (a value stands for the 0.4 s that end at its time: centre it)
    return np.interp(grid, np.array(ts) - 0.2, np.array(ms), left=-120, right=-120)


def ride(m_voice, under, pause):
    """the flute's target loudness each HOP: under the reading while it is read, up at pause between phrases"""
    act = m_voice > ACTIVE
    # (a phrase is held through its breaths: gaps under 0.5 s count as read)
    held = act.copy()
    i = 0
    while i < len(act):
        if act[i]:
            i += 1
            continue
        j = i
        while j < len(act) and not act[j]: j += 1
        if i > 0 and j < len(act) and (j - i) * HOP < 0.5: held[i:j] = True
        i = j
    # the phrase's loudness: the momentary loudness averaged as energy over a second, where read
    e = np.where(act, 10 ** (m_voice / 10), 0.0)
    ker = np.ones(int(round(1.0 / HOP)))
    num, den = np.convolve(e, ker, 'same'), np.convolve(act.astype(float), ker, 'same')
    phrase = np.where(den > 0, 10 * np.log10(np.maximum(num / np.maximum(den, 1e-9), 1e-12)), pause + under)
    return np.where(held, np.minimum(pause, phrase - under), pause)


def smooth(target, down=0.15, up=0.6):
    """down quickly, up slowly (one-pole, per HOP)"""
    out = np.empty_like(target); y = target[0]
    ad, au = 1 - np.exp(-HOP / down), 1 - np.exp(-HOP / up)
    for i, x in enumerate(target):
        y += (x - y) * (ad if x < y else au)
        out[i] = y
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('video'); ap.add_argument('out')
    ap.add_argument('--under', type=float, default=7.0)
    ap.add_argument('--pause', type=float, default=-24.0)
    ap.add_argument('--fin', type=float, default=1.0)
    ap.add_argument('--fout', type=float, default=2.5)
    ap.add_argument('--wav', help='also keep the mix here')
    a = ap.parse_args()

    dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', a.video],
                               capture_output=True, text=True, check=True).stdout)
    v, m = pcm(VOICE, dur), pcm(MUSIC, dur)
    target = smooth(ride(momentary(VOICE, dur), a.under, a.pause))
    gain_db = target - MUSIC_M
    t = np.arange(len(m)) / SR
    g = 10 ** (np.interp(t, np.arange(len(gain_db)) * HOP, gain_db) / 20)
    g *= np.clip(t / a.fin, 0, 1) * np.clip((dur - t) / a.fout, 0, 1)
    mix = v + m * g[:, None]
    peak = np.abs(mix).max()
    if peak > 0.89: mix *= 0.89 / peak          # (-1 dBFS)
    wav = a.wav or a.out + '.wav'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', wav],
                   input=mix.astype(np.float32).tobytes(), check=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', a.video, '-i', wav, '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
                    '-c:a', 'aac', '-b:a', '320k', '-shortest', a.out], check=True)
    if not a.wav: os.unlink(wav)
    print(f'{a.out}: the flute {a.under} LU under each phrase, {a.pause} LUFS between; peak {20 * np.log10(peak):.1f} dBFS')


if __name__ == '__main__':
    main()
