// 卜算子·咏梅: the text as 方明 reads it, i.e. the published text (《毛主席诗词》, 1963) with its title,
// date and preface, which he reads before the poem. (The manuscript differs: preface 「仿陆游，反其意而
// 用之」, dated 一九六二年一月; see films/busuanzi-yongmei/docs/research/R01-manuscript.md.)
//
// Characters repeat (春 ×4, 俏 到 花 咏 梅 一 ×2), so cues name them in context: '不争[春]' (film/cues.ts).

export const POEM = {
  title: '卜算子·咏梅',
  author: '毛泽东',
  date: '一九六一年十二月',
  preface: '读陆游咏梅词，反其意而用之。',
  lines: ['风雨送春归', '飞雪迎春到', '已是悬崖百丈冰', '犹有花枝俏', '俏也不争春', '只把春来报', '待到山花烂漫时', '她在丛中笑'],
  /** Punctuation that follows each line in the standard text. */
  punct: ['，', '。', '，', '。', '，', '。', '，', '。'],
} as const;

export type Role = 'title' | 'date' | 'preface' | 'body';

/** What is read, line by line, as aligned (tools/align/align.py POEMS["yongmei"]). */
export const READING: { text: string; role: Role }[] = [
  { text: '卜算子', role: 'title' },
  { text: '咏梅', role: 'title' },
  { text: '一九六一年十二月', role: 'date' },
  { text: '读陆游咏梅词', role: 'preface' },
  { text: '反其意而用之', role: 'preface' },
  ...POEM.lines.map((text) => ({ text, role: 'body' as const })),
];
