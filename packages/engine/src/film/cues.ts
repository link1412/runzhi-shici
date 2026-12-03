// Cues: film times derived from the per-character alignment of the recitation.
//
// Everything in the film is anchored to the text, not to raw seconds, so a new
// recording only needs a new alignment.json and the whole film re-times.
//
// Reference syntax:
//   '鞭'      onset of 鞭 (audible)  '鞭>'   end of 鞭
//   '鞭!'     P-centre of 鞭: the perceived beat (vowel nucleus) — use for hits
//   '不争[春]' a character in context: the 春 of 不争春. A character read more than once
//             must be named in context (a bare '春' is an error, not the first one);
//             the context must occur exactly once
//   'L6'      start of line 6       'L6>'   end of line 6  (lines are 0-based)
//   'L6.2'    line 6, character 2 (0-based)
//   '#36'     onset of char index 36
//   'END'     end of the last character (voice end)
//   'AUDIO>'  end of the audio file

export interface AlignedChar {
  ch: string;
  i: number;
  line: number;
  col: number;
  start: number;
  /** P-centre (perceived beat); falls back to start */
  pc?: number;
  end: number;
  conf?: number;
}

export interface Alignment {
  version: number;
  audio: string;
  duration: number;
  chars: AlignedChar[];
  /** read lines; role: 'title' | 'date' | 'preface' | 'body' (absent = body) */
  lines?: { text: string; role?: string; start: number; end: number }[];
  method?: string;
}

export interface CueLine {
  text: string;
  role: string;
  start: number;
  end: number;
}

export class Cues {
  readonly chars: AlignedChar[];
  readonly lines: CueLine[];

  constructor(
    readonly alignment: Alignment,
    /** film time at which audio t=0 plays */
    readonly audioStart: number,
  ) {
    this.chars = alignment.chars.map((c) => ({
      ...c,
      start: c.start + audioStart,
      pc: (c.pc ?? c.start) + audioStart,
      end: c.end + audioStart,
    }));
    // the lines are whatever was read (a title or preface read before the poem is a line too)
    const n = this.chars.reduce((m, c) => Math.max(m, c.line + 1), 0);
    this.lines = Array.from({ length: n }, (_, li) => {
      const cs = this.chars.filter((c) => c.line === li);
      const role = alignment.lines?.[li]?.role ?? 'body';
      return { text: cs.map((c) => c.ch).join(''), role, start: cs[0].start, end: cs[cs.length - 1].end };
    });
  }

  /** Resolve a reference to a film time (plus offset in seconds). */
  t(ref: string, offset = 0): number {
    const isEnd = ref.endsWith('>');
    const isBeat = ref.endsWith('!');
    const r = isEnd || isBeat ? ref.slice(0, -1) : ref;
    let v: number;
    if (r === 'END') v = this.chars[this.chars.length - 1].end;
    else if (r === 'AUDIO') v = this.audioStart + this.alignment.duration;
    else if (/^L\d+$/.test(r)) {
      const l = this.lines[Number(r.slice(1))];
      if (!l) throw new Error(`bad cue ${ref}`);
      v = isEnd ? l.end : l.start;
    } else {
      const c = this.char(r);
      v = isEnd ? c.end : isBeat ? c.pc! : c.start;
    }
    return v + offset;
  }

  /** The character a reference names: '鞭', '不争[春]', 'L6.2' or '#36'. */
  char(r: string): AlignedChar {
    let c: AlignedChar | undefined;
    let m: RegExpMatchArray | null;
    if ((m = r.match(/^#(\d+)$/))) c = this.chars[Number(m[1])];
    else if ((m = r.match(/^L(\d+)\.(\d+)$/))) {
      const [line, col] = [Number(m[1]), Number(m[2])];
      c = this.chars.find((x) => x.line === line && x.col === col);
    } else if ((m = r.match(/^(\p{Script=Han}*)\[(\p{Script=Han})\](\p{Script=Han}*)$/u))) {
      const before = [...m[1]], seq = [...m[1], m[2], ...m[3]];
      const at: number[] = [];
      for (let i = 0; i + seq.length <= this.chars.length; i++)
        if (seq.every((ch, j) => this.chars[i + j].ch === ch)) at.push(i + before.length);
      if (at.length !== 1) throw new Error(`cue ${r}: ${seq.join('')} is read ${at.length}×`);
      c = this.chars[at[0]];
    } else if (/^\p{Script=Han}$/u.test(r)) {
      const all = this.chars.filter((x) => x.ch === r);
      if (all.length > 1) {
        const eg = all.map((x) => (x.i > 0 ? `${this.chars[x.i - 1].ch}[${r}]` : `[${r}]${this.chars[x.i + 1].ch}`)).join(' ');
        throw new Error(`ambiguous cue ${r}: read ${all.length}×, name it in context (${eg})`);
      }
      c = all[0];
    }
    if (!c) throw new Error(`unknown cue ${r}`);
    return c;
  }

  /** The character being spoken at film time t (null in pauses). */
  speaking(t: number): AlignedChar | null {
    for (const c of this.chars) if (t >= c.start && t < c.end) return c;
    return null;
  }

  /** Index of the last character whose onset is <= t (-1 before the first). */
  lastOnset(t: number): number {
    let k = -1;
    for (const c of this.chars) if (c.start <= t) k = c.i;
    return k;
  }
}

/**
 * A provisional alignment used until a real one exists: characters spread
 * evenly over the voiced span with short pauses between lines.
 */
export function provisionalAlignment(
  duration: number,
  voiceStart = 0.3,
  voiceEnd = duration - 3,
  /** the poem's lines (FilmDef.lines) */
  lines: readonly string[],
): Alignment {
  const linePause = 0.35;
  const n = lines.reduce((k, l) => k + [...l].length, 0);
  const pauses = (lines.length - 1) * linePause;
  const per = (voiceEnd - voiceStart - pauses) / n;
  let t = voiceStart;
  const chars: AlignedChar[] = [];
  lines.forEach((text, line) => {
    if (line > 0) t += linePause;
    [...text].forEach((ch, col) => {
      chars.push({ ch, i: chars.length, line, col, start: t, end: t + per * 0.9 });
      t += per;
    });
  });
  return { version: 0, audio: '', duration, chars, method: 'provisional' };
}
