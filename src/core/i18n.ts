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
  'btn.lang': { zh: 'EN', en: '中文' },

  // menu
  'menu.easy': { zh: '初', en: 'Easy' },
  'menu.medium': { zh: '中', en: 'Medium' },
  'menu.hard': { zh: '高', en: 'Hard' },
  'menu.resume': { zh: '复局', en: 'Resume' },

  // turn / state
  'state.check': { zh: '将军', en: 'Check!' },
  'state.thinking': { zh: '思考中', en: 'Thinking…' },
  'state.redTurn': { zh: '汉', en: 'Han' },
  'state.blackTurn': { zh: '楚', en: 'Chu' },

  // end card
  'end.victory': { zh: '勝', en: 'Victory' },
  'end.defeat': { zh: '敗', en: 'Defeat' },
  'end.draw': { zh: '和', en: 'Draw' },
  'end.checkmate': { zh: '将死', en: 'Checkmate' },
  'end.generalFell': { zh: '帥死', en: 'The marshal has fallen' },
  'end.stalemate': { zh: '困毙', en: 'Stalemate — no legal move' },
  'end.perpetual': { zh: '长将作负', en: 'Perpetual check forfeits' },
  'end.sixtyMove': { zh: '六十回合无吃子', en: '60 moves without a capture' },
  'end.repetition': { zh: '重复局面', en: 'Repetition' },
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
