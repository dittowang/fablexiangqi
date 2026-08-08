/**
 * i18n guard — the two string tables (core/i18n STRINGS + codex
 * CODEX_STRINGS) must be COMPLETE in both languages, the t()/czh lookups
 * must resolve through the current language, and every end-card reason
 * must map to a key. A missing en field would ship a broken English
 * screen silently; this suite makes that a red test instead.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { STRINGS, getLang, reasonKey, setLang, t } from '../src/core/i18n';
import { CODEX_STRINGS, czh, czhArt } from '../src/hud/codexContent';
import type { GameResultReason } from '../src/core/types';

afterEach(() => setLang('zh'));

describe('core STRINGS table', () => {
  it('every key carries non-empty zh AND en text', () => {
    for (const [key, entry] of Object.entries(STRINGS)) {
      expect(entry.zh.length, `${key}.zh empty`).toBeGreaterThan(0);
      expect(entry.en.length, `${key}.en empty`).toBeGreaterThan(0);
    }
  });

  it('t() follows the current language and setLang round-trips', () => {
    expect(getLang()).toBe('zh');
    expect(t('btn.takeback')).toBe('悔棋');
    setLang('en');
    expect(getLang()).toBe('en');
    expect(t('btn.takeback')).toBe('Undo');
    setLang('zh');
    expect(t('btn.takeback')).toBe('悔棋');
  });

  it('every GameResultReason maps to a table key (both winners)', () => {
    const reasons: GameResultReason[] = [
      'checkmate',
      'stalemate',
      'perpetual-check',
      'sixty-move',
      'repetition',
      'resign',
    ];
    for (const r of reasons) {
      for (const redWon of [true, false]) {
        const key = reasonKey(r, redWon);
        expect(STRINGS[key], `reason ${r} (redWon=${redWon}) missing`).toBeTruthy();
      }
    }
  });

  it('zh end-card reasons stay inside the pre-i18n authored-glyph set', () => {
    // these render through drawTextH (authored glyphs) — the set of chars
    // must not silently grow past what the registry authored
    const allowed = new Set([...'將死帥困毙长投子和棋']);
    for (const key of ['end.checkmate', 'end.generalFell', 'end.stalemate', 'end.perpetual', 'end.sixtyMove', 'end.repetition', 'end.resign'] as const) {
      for (const ch of STRINGS[key].zh) {
        expect(allowed.has(ch), `${key}.zh char ${ch} outside authored end-card set`).toBe(true);
      }
    }
  });
});

describe('codex CODEX_STRINGS table', () => {
  it('every key carries non-empty zh AND en text', () => {
    for (const [key, entry] of Object.entries(CODEX_STRINGS)) {
      expect(entry.zh.length, `${key}.zh empty`).toBeGreaterThan(0);
      expect(entry.en.length, `${key}.en empty`).toBeGreaterThan(0);
    }
  });

  it('czh() is lang-aware; czhArt() always returns the zh glyph form', () => {
    expect(czh('codex.title')).toBe('棋子图鉴');
    setLang('en');
    expect(czh('codex.title')).toBe('Piece Codex');
    expect(czhArt('rules.button')).toBe('棋规');
    setLang('zh');
    expect(czh('codex.title')).toBe('棋子图鉴');
  });

  it('en copy is real prose, not keys or placeholders', () => {
    for (const [key, entry] of Object.entries(CODEX_STRINGS)) {
      expect(entry.en, `${key}.en looks like a key`).not.toMatch(/^[a-z0-9.]+$/);
    }
  });
});
