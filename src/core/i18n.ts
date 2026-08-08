/**
 * Language layer — zh (default) and en, persisted, switchable at runtime.
 *
 * t(key) resolves against STRINGS below; codex/tutorial long copy lives in
 * hud/codexContent.ts and resolves through the same current-language
 * mechanism (that module consults getLang()). Callers that cache rendered
 * text MUST include getLang() in their cache keys and listen for the
 * 'ui:lang' bus event to invalidate.
 *
 * The 3D world stays Chinese in both languages by design: the river slabs
 * 楚河/漢界, army banners and seal-stamp iconography are scene art, not UI.
 */
import { bus } from './events';

export type Lang = 'zh' | 'en';

const STORE_KEY = 'fablexiangqi.lang';

let current: Lang = ((): Lang => {
  try {
    const v = localStorage.getItem(STORE_KEY);
    return v === 'en' ? 'en' : 'zh';
  } catch {
    return 'zh';
  }
})();

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  if (lang === current) return;
  current = lang;
  try {
    localStorage.setItem(STORE_KEY, lang);
  } catch {
    // storage unavailable (private mode) — session-only switch
  }
  bus.emit('ui:lang', { lang });
}

export interface LocalizedString {
  zh: string;
  en: string;
}

/** t() — current-language lookup; falls back to zh, then the key itself. */
export function t(key: keyof typeof STRINGS): string {
  const entry = STRINGS[key];
  if (!entry) return String(key);
  return current === 'en' ? entry.en : entry.zh;
}

/**
 * Core HUD strings. Seal-glyph headings that stay glyph-art in both
 * languages (e.g. the big 勝 on the end card) are NOT here — only text the
 * HUD renders as text. The i18n HUD retrofit consumes these; codex copy
 * lives in hud/codexContent.ts with the same {zh,en} shape.
 */
export const STRINGS = {
  // buttons (play rail)
  'btn.takeback': { zh: '悔棋', en: 'Undo' },
  'btn.hint': { zh: '提示', en: 'Hint' },
  'btn.review': { zh: '复盘', en: 'Review' },
  'btn.newgame': { zh: '新局', en: 'New Game' },
  'btn.sound': { zh: '音', en: 'Sound' },
  'btn.skip': { zh: '跳过', en: 'Skip' },
  'btn.codex': { zh: '图鉴', en: 'Codex' },
  'btn.rules': { zh: '棋规', en: 'Rules' },
  // the toggle names the language it SWITCHES TO — latin 'EN' on the zh
  // screen, the authored 中 seal char on the en screen
  'btn.lang': { zh: 'EN', en: '中' },

  // menu
  'menu.easy': { zh: '初', en: 'Easy' },
  'menu.medium': { zh: '中', en: 'Medium' },
  'menu.hard': { zh: '高', en: 'Hard' },
  'menu.resume': { zh: '复局', en: 'Resume' },
  /** en-only subtitle under the 《楚汉争霸》 plaque (zh never draws it) */
  'menu.subtitle': { zh: '楚汉争霸', en: 'The Chu·Han Contention' },

  // turn / state
  'state.check': { zh: '将军', en: 'Check!' },
  'state.thinking': { zh: '思考中', en: 'Thinking…' },
  'state.redTurn': { zh: '汉', en: 'Han' },
  'state.blackTurn': { zh: '楚', en: 'Chu' },

  // end card. zh reason strings are RENDERED THROUGH drawTextH (authored
  // seal-glyph registry) — they must stay exactly the strings the end card
  // painted before i18n (every char authored); richer zh phrasings would
  // draw hollow fallback boxes. The en lines render through the latin
  // serif path and carry the full wording instead.
  'end.victory': { zh: '勝', en: 'Victory' },
  'end.defeat': { zh: '敗', en: 'Defeat' },
  'end.draw': { zh: '和', en: 'Draw' },
  'end.checkmate': { zh: '將死', en: 'Checkmate' },
  'end.generalFell': { zh: '帥死', en: 'Checkmate — the marshal falls' },
  'end.stalemate': { zh: '困毙', en: 'Stalemate — no legal move (a loss in xiangqi)' },
  'end.perpetual': { zh: '长將', en: 'Perpetual check forfeits' },
  'end.sixtyMove': { zh: '和棋', en: 'Sixty moves without a capture' },
  'end.repetition': { zh: '和棋', en: 'Draw by repetition' },
  'end.resign': { zh: '投子', en: 'Resignation' },

  // review
  'review.brilliant': { zh: '妙', en: 'Brilliant' },
  'review.inaccuracy': { zh: '缓', en: 'Inaccuracy' },
  'review.blunder': { zh: '失', en: 'Blunder' },
  'review.bestLine': { zh: '正着', en: 'Best line' },
  'review.analyzing': { zh: '推演中', en: 'Analyzing…' },
  'review.exit': { zh: '退出复盘', en: 'Exit review' },

  // record panel
  'record.title': { zh: '棋局', en: 'Moves' },
} as const satisfies Record<string, LocalizedString>;

/**
 * End-card reason line for a game result. zh side reproduces the exact
 * pre-i18n strings (authored-glyph safe); en gives the full sentence.
 */
export function reasonKey(
  reason:
    | 'checkmate'
    | 'stalemate'
    | 'perpetual-check'
    | 'sixty-move'
    | 'repetition'
    | 'resign',
  redWon: boolean,
): keyof typeof STRINGS {
  switch (reason) {
    case 'checkmate':
      return redWon ? 'end.checkmate' : 'end.generalFell';
    case 'stalemate':
      return 'end.stalemate';
    case 'perpetual-check':
      return 'end.perpetual';
    case 'sixty-move':
      return 'end.sixtyMove';
    case 'repetition':
      return 'end.repetition';
    case 'resign':
      return 'end.resign';
  }
}
