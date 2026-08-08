/**
 * codexContent — every visible string and every staged teaching position
 * for the 图鉴 (piece codex) and 棋规 (rules primer) screens.
 *
 * i18n CONTRACT (for the incoming i18n agent): ALL codex/rules copy lives
 * in CODEX_STRINGS as `{ key: { zh } }`. Add `en` fields and a t() layer
 * here — render code (codex.ts / Hud.ts) only ever calls `czh(key)` and
 * never inlines copy. Seal-stamp characters (tab glyphs, 漢/楚 stamps) are
 * authored glyph ART, not copy, and stay glyph-drawn.
 *
 * Script register: body copy is modern simplified UI text; armies are
 * named 红方/黑方 in copy so the traditional faction stamps 漢/楚 never
 * collide with a simplified 汉 on the same screen (Hud register law).
 *
 * CORRECTNESS LAW: every movement diagram is engine-derived. A DiagramSpec
 * carries a staged FEN + focus square; codex.ts builds the position with
 * Position.fromFen and lights exactly legalMovesFrom(pos, focus). Squares
 * in `blocked` are candidate destinations a beginner might expect that the
 * rule forbids — codex.ts VERIFIES they are absent from the legal set and
 * reports any contradiction through the __fx.debug.codex probe.
 * Staged-FEN invariants: both generals present, on different files, never
 * facing on an open file; side-to-move = the taught piece's side.
 */
import { PieceType, type Side } from '../core/types';

export interface LocalizedString {
  zh: string;
}

/** helper: current-language text for a key (zh until the i18n layer lands) */
export function czh(key: string): string {
  return CODEX_STRINGS[key]?.zh ?? key;
}

// ---------------------------------------------------------------------------
// diagram + page data structures
// ---------------------------------------------------------------------------

export interface DiagramArrow {
  from: [number, number];
  to: [number, number];
  /** gold = the taught idea; default ink */
  gold?: boolean;
}

export interface DiagramSpec {
  /** stable id for the __fx.debug.codex probe */
  key: string;
  fen: string;
  /** board square whose legal moves the diagram lights (engine-derived) */
  focus?: [number, number];
  /** drawn board window [x0, y0, x1, y1], inclusive intersections */
  zone: [number, number, number, number];
  /** would-be destinations the rule forbids — drawn ×, engine-verified */
  blocked?: [number, number][];
  /** gold-ring highlight (e.g. the cannon screen piece) */
  ring?: [number, number][];
  arrows?: DiagramArrow[];
  captionKey?: string;
}

export interface PiecePage {
  type: PieceType;
  pinyinKey: string;
  roleKey: string;
  moveKeys: string[];
  flavorKey: string;
  tipKey: string;
  diagrams: DiagramSpec[];
}

export interface RulesPage {
  titleKey: string;
  bodyKeys: string[];
  diagrams: DiagramSpec[];
}

// ---------------------------------------------------------------------------
// strings
// ---------------------------------------------------------------------------

export const CODEX_STRINGS: Record<string, LocalizedString> = {
  // entries / chrome (seal-button characters are art but still keyed here)
  'codex.button': { zh: '图鉴' },
  'rules.button': { zh: '棋规' },
  'codex.title': { zh: '棋子图鉴' },
  'rules.title': { zh: '棋规入门' },
  'codex.hint.rotate': { zh: '拖动旋转 · 滚轮缩放' },
  'codex.army.han': { zh: '红方 · 漢' },
  'codex.army.chu': { zh: '黑方 · 楚' },
  'codex.section.move': { zh: '走法' },
  'codex.section.lore': { zh: '典故' },
  'codex.section.tip': { zh: '心得' },
  'rules.page': { zh: '页' },

  // piece: general
  'piece.general.pinyin': { zh: 'shuài / jiàng' },
  'piece.general.role': { zh: '主帅 · 胜负所系' },
  'piece.general.move1': { zh: '只在九宫格内活动，每步横或竖走一格。' },
  'piece.general.move2': { zh: '两方主帅不许在无遮挡的直线上照面（白脸将）。' },
  'piece.general.flavor': { zh: '立于高台之上，背插大纛，按剑观阵。' },
  'piece.general.tip': { zh: '开局莫轻动主帅，守稳九宫中路最要紧。' },
  'diagram.general.free': { zh: '九宫之内，横竖一步' },

  // piece: advisor
  'piece.advisor.pinyin': { zh: 'shì' },
  'piece.advisor.role': { zh: '近卫 · 贴身护帅' },
  'piece.advisor.move1': { zh: '只在九宫格内活动，每步斜走一格。' },
  'piece.advisor.move2': { zh: '始终围绕主帅，是九宫里最后一道盾。' },
  'piece.advisor.flavor': { zh: '文臣衣冠，宽袖执笏，运筹于帷幄之侧。' },
  'piece.advisor.tip': { zh: '双仕相联才稳固，无故不要上仕拆散防线。' },
  'diagram.advisor.free': { zh: '九宫之内，斜行一步' },

  // piece: elephant
  'piece.elephant.pinyin': { zh: 'xiàng' },
  'piece.elephant.role': { zh: '战象 · 本土屏障' },
  'piece.elephant.move1': { zh: '每步斜飞两格，走「田」字。' },
  'piece.elephant.move2': { zh: '田字中心有子＝塞象眼，此路不通。' },
  'piece.elephant.move3': { zh: '永远不能渡过楚河。' },
  'piece.elephant.flavor': { zh: '巨象披甲，象奴执钩踞于颈上，行处地动。' },
  'piece.elephant.tip': { zh: '相是纯防守之子，飞相联环，护住中卒与九宫。' },
  'diagram.elephant.free': { zh: '斜飞田字，不得过河' },
  'diagram.elephant.blocked': { zh: '塞象眼：田心有子，此路不通' },

  // piece: horse
  'piece.horse.pinyin': { zh: 'mǎ' },
  'piece.horse.role': { zh: '骑兵 · 迂回奇袭' },
  'piece.horse.move1': { zh: '先直走一格、再斜走一格，走「日」字。' },
  'piece.horse.move2': { zh: '直走那格若有子＝蹩马腿，这一跳作废。' },
  'piece.horse.flavor': { zh: '骑士挟长戟，披甲战马踏碎尘土。' },
  'piece.horse.tip': { zh: '马跳边角易受蹩，居中盘旋才有八面威风。' },
  'diagram.horse.free': { zh: '日字八跳，四面生风' },
  'diagram.horse.blocked': { zh: '蹩马腿：紧邻有子，前跳作废' },

  // piece: chariot
  'piece.chariot.pinyin': { zh: 'jū' },
  'piece.chariot.role': { zh: '战车 · 全盘最强' },
  'piece.chariot.move1': { zh: '横竖直线任意远，路上不能有子。' },
  'piece.chariot.move2': { zh: '停在敌子那一格，即吃掉它。' },
  'piece.chariot.flavor': { zh: '双马拽车，御者执辔，轮声如雷。' },
  'piece.chariot.tip': { zh: '「三步不出车，必定要输棋」——尽早给车开路。' },
  'diagram.chariot.free': { zh: '直线纵横，遇子而止' },

  // piece: cannon
  'piece.cannon.pinyin': { zh: 'pào' },
  'piece.cannon.role': { zh: '砲车 · 隔山打牛' },
  'piece.cannon.move1': { zh: '不吃子时同车：横竖直线任意远。' },
  'piece.cannon.move2': { zh: '吃子必须隔着恰好一个子（炮架）跳打。' },
  'piece.cannon.move3': { zh: '炮架可以是任何一方的子。' },
  'piece.cannon.flavor': { zh: '人力抛石之机，力士齐拽长索，石弹破空。' },
  'piece.cannon.tip': { zh: '开局炮镇中路最凶；残局子稀少架，炮价渐轻。' },
  'diagram.cannon.free': { zh: '隔一子跳打；无架不吃' },
  'diagram.cannon.double': { zh: '隔两子不打：炮架只许一个' },

  // piece: soldier
  'piece.soldier.pinyin': { zh: 'bīng / zú' },
  'piece.soldier.role': { zh: '甲士 · 有进无退' },
  'piece.soldier.move1': { zh: '过河之前，只能向前走一格。' },
  'piece.soldier.move2': { zh: '渡过楚河之后，加开左右横行。' },
  'piece.soldier.move3': { zh: '永远不能后退。' },
  'piece.soldier.flavor': { zh: '持矛按盾的行伍之士，朱漆札甲映日。' },
  'piece.soldier.tip': { zh: '「小卒过河顶大车」——过了河的卒要爱惜着用。' },
  'diagram.soldier.before': { zh: '过河前：只进一步' },
  'diagram.soldier.after': { zh: '过河后：可以横行，仍不许退' },

  // rules pages
  'rules.p1.title': { zh: '棋盘与目标' },
  'rules.p1.b1': { zh: '棋子落在线的交点上：九条纵线，十条横线。' },
  'rules.p1.b2': { zh: '中间一道楚河汉界，把战场分成两岸。' },
  'rules.p1.b3': { zh: '两端画斜线的方格是九宫，主帅与仕不出此门。' },
  'rules.p1.b4': { zh: '目标只有一个：擒住对方主帅。' },
  'diagram.rules.board': { zh: '开局阵形' },

  'rules.p2.title': { zh: '行棋 · 吃子 · 将军' },
  'rules.p2.b1': { zh: '红方先行，之后双方轮流各走一步。' },
  'rules.p2.b2': { zh: '走到敌子所在的交点，敌子即被吃掉、离场。' },
  'rules.p2.b3': { zh: '攻击对方主帅叫「将军」，被将一方必须立刻应将。' },
  'rules.p2.b4': { zh: '应将三法：主帅避开、垫子遮挡、吃掉来犯之子。' },
  'diagram.rules.check': { zh: '黑将被将军：金点是唯一走法' },

  'rules.p3.title': { zh: '胜负' },
  'rules.p3.b1': { zh: '将死：被将军且无法应将，立即败北。' },
  'rules.p3.b2': { zh: '困毙：轮到你却无子可动，同样判负——' },
  'rules.p3.b3': { zh: '这与国际象棋不同：逼死无路也是胜利。' },
  'diagram.rules.stalemate': { zh: '黑方无路可走：困毙告负' },

  'rules.p4.title': { zh: '特殊规则' },
  'rules.p4.b1': { zh: '白脸将：两帅不得在无遮挡的直线上照面。' },
  'rules.p4.b2': { zh: '长将判负：不许用将军无限重复同一局面。' },
  'rules.p4.b3': { zh: '双方六十回合无吃子，判为和棋。' },
  'diagram.rules.flying': { zh: '中路无遮：黑帅不得走入' },

  'rules.p5.title': { zh: '开局要领' },
  'rules.p5.b1': { zh: '一 · 中炮开局，直指中路，是千年第一手。' },
  'rules.p5.b2': { zh: '二 · 先跳马、出车，全军就位再言进攻。' },
  'rules.p5.b3': { zh: '三 · 莫反复挪动同一子，一步换一子出动。' },
  'rules.p5.b4': { zh: '战术一则：炮借架发力——挪开炮架，杀机立现。' },
  'rules.p5.b5': { zh: '残局一诀：子力将尽时，主帅坐镇九宫底线最安。' },
  'diagram.rules.opening': { zh: '金：当头炮 · 墨：跳马出车' },

  'rules.p6.title': { zh: '读懂棋谱' },
  'rules.p6.b1': { zh: '每步棋记四字：子名 · 所在线 · 动作 · 去处。' },
  'rules.p6.b2': { zh: '线路从本方右手数起：红用汉字，黑用数字。' },
  'rules.p6.b3': { zh: '進＝向前，退＝向后，平＝横移。' },
  'rules.p6.b4': { zh: '如「炮二平五」：二路的炮，横移到五路。' },
  'diagram.rules.notation': { zh: '炮二平五' },
};

// ---------------------------------------------------------------------------
// piece pages — staged FENs (see header law before editing)
// ---------------------------------------------------------------------------

export const PIECE_PAGES: Record<PieceType, PiecePage> = {
  [PieceType.General]: {
    type: PieceType.General,
    pinyinKey: 'piece.general.pinyin',
    roleKey: 'piece.general.role',
    moveKeys: ['piece.general.move1', 'piece.general.move2'],
    flavorKey: 'piece.general.flavor',
    tipKey: 'piece.general.tip',
    diagrams: [
      {
        key: 'general.free',
        // black soldier on file 3 screens the K→(3,1) step from the far
        // general so all four palace steps stay legal
        fen: '3k5/9/9/9/3p5/9/9/9/4K4/9 w',
        focus: [4, 1],
        zone: [2, 0, 6, 3],
        captionKey: 'diagram.general.free',
      },
    ],
  },
  [PieceType.Advisor]: {
    type: PieceType.Advisor,
    pinyinKey: 'piece.advisor.pinyin',
    roleKey: 'piece.advisor.role',
    moveKeys: ['piece.advisor.move1', 'piece.advisor.move2'],
    flavorKey: 'piece.advisor.flavor',
    tipKey: 'piece.advisor.tip',
    diagrams: [
      {
        key: 'advisor.free',
        fen: '3k5/9/9/9/9/9/9/9/4A4/4K4 w',
        focus: [4, 1],
        zone: [2, 0, 6, 3],
        captionKey: 'diagram.advisor.free',
      },
    ],
  },
  [PieceType.Elephant]: {
    type: PieceType.Elephant,
    pinyinKey: 'piece.elephant.pinyin',
    roleKey: 'piece.elephant.role',
    moveKeys: ['piece.elephant.move1', 'piece.elephant.move2', 'piece.elephant.move3'],
    flavorKey: 'piece.elephant.flavor',
    tipKey: 'piece.elephant.tip',
    diagrams: [
      {
        key: 'elephant.free',
        fen: '3k5/9/9/9/9/9/9/4B4/9/4K4 w',
        focus: [4, 2],
        zone: [1, 0, 7, 5],
        captionKey: 'diagram.elephant.free',
      },
      {
        key: 'elephant.blocked',
        // black soldier on the (5,3) eye blocks the (6,4) flight
        fen: '3k5/9/9/9/9/9/5p3/4B4/9/4K4 w',
        focus: [4, 2],
        zone: [1, 0, 7, 5],
        blocked: [[6, 4]],
        ring: [[5, 3]],
        captionKey: 'diagram.elephant.blocked',
      },
    ],
  },
  [PieceType.Horse]: {
    type: PieceType.Horse,
    pinyinKey: 'piece.horse.pinyin',
    roleKey: 'piece.horse.role',
    moveKeys: ['piece.horse.move1', 'piece.horse.move2'],
    flavorKey: 'piece.horse.flavor',
    tipKey: 'piece.horse.tip',
    diagrams: [
      {
        key: 'horse.free',
        fen: '3k5/9/9/9/9/4N4/9/9/9/4K4 w',
        focus: [4, 4],
        zone: [2, 2, 6, 6],
        captionKey: 'diagram.horse.free',
      },
      {
        key: 'horse.blocked',
        // black soldier on the upward leg (4,5) kills both forward jumps
        fen: '3k5/9/9/9/4p4/4N4/9/9/9/4K4 w',
        focus: [4, 4],
        zone: [2, 2, 6, 6],
        blocked: [
          [3, 6],
          [5, 6],
        ],
        ring: [[4, 5]],
        captionKey: 'diagram.horse.blocked',
      },
    ],
  },
  [PieceType.Chariot]: {
    type: PieceType.Chariot,
    pinyinKey: 'piece.chariot.pinyin',
    roleKey: 'piece.chariot.role',
    moveKeys: ['piece.chariot.move1', 'piece.chariot.move2'],
    flavorKey: 'piece.chariot.flavor',
    tipKey: 'piece.chariot.tip',
    diagrams: [
      {
        key: 'chariot.free',
        // own soldiers bound the rays inside the zone; black soldier above
        // is a clean capture
        fen: '3k5/9/9/4p4/9/2P1R2P1/9/9/9/4K4 w',
        focus: [4, 4],
        zone: [1, 1, 7, 7],
        captionKey: 'diagram.chariot.free',
      },
    ],
  },
  [PieceType.Cannon]: {
    type: PieceType.Cannon,
    pinyinKey: 'piece.cannon.pinyin',
    roleKey: 'piece.cannon.role',
    moveKeys: ['piece.cannon.move1', 'piece.cannon.move2', 'piece.cannon.move3'],
    flavorKey: 'piece.cannon.flavor',
    tipKey: 'piece.cannon.tip',
    diagrams: [
      {
        key: 'cannon.free',
        // screen at (4,5) → chariot at (4,7) capturable; the bare black
        // soldier at (1,3) has no screen and CANNOT be taken
        fen: '3k5/9/4r4/9/4p4/9/1p2C2P1/9/9/4K4 w',
        focus: [4, 3],
        zone: [1, 1, 7, 7],
        blocked: [[1, 3]],
        ring: [[4, 5]],
        captionKey: 'diagram.cannon.free',
      },
      {
        key: 'cannon.double',
        // two screens stacked on the file → the chariot is safe
        fen: '3k5/9/4r4/9/4P4/4p4/9/1P2C2P1/9/4K4 w',
        focus: [4, 2],
        zone: [1, 0, 7, 7],
        blocked: [[4, 7]],
        ring: [
          [4, 4],
          [4, 5],
        ],
        captionKey: 'diagram.cannon.double',
      },
    ],
  },
  [PieceType.Soldier]: {
    type: PieceType.Soldier,
    pinyinKey: 'piece.soldier.pinyin',
    roleKey: 'piece.soldier.role',
    moveKeys: ['piece.soldier.move1', 'piece.soldier.move2', 'piece.soldier.move3'],
    flavorKey: 'piece.soldier.flavor',
    tipKey: 'piece.soldier.tip',
    diagrams: [
      {
        key: 'soldier.before',
        fen: '3k5/9/9/9/9/9/4P4/9/9/4K4 w',
        focus: [4, 3],
        zone: [2, 2, 6, 6],
        blocked: [
          [3, 3],
          [5, 3],
          [4, 2],
        ],
        captionKey: 'diagram.soldier.before',
      },
      {
        key: 'soldier.after',
        fen: '3k5/9/9/4P4/9/9/9/9/9/4K4 w',
        focus: [4, 6],
        zone: [2, 4, 6, 8],
        blocked: [[4, 5]],
        captionKey: 'diagram.soldier.after',
      },
    ],
  },
};

/** codex tab order — mirrors the army's ranks, general first */
export const CODEX_TAB_ORDER: PieceType[] = [
  PieceType.General,
  PieceType.Advisor,
  PieceType.Elephant,
  PieceType.Horse,
  PieceType.Chariot,
  PieceType.Cannon,
  PieceType.Soldier,
];

// ---------------------------------------------------------------------------
// rules pages
// ---------------------------------------------------------------------------

const START_FEN_STAGED = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w';

export const RULES_PAGES: RulesPage[] = [
  {
    titleKey: 'rules.p1.title',
    bodyKeys: ['rules.p1.b1', 'rules.p1.b2', 'rules.p1.b3', 'rules.p1.b4'],
    diagrams: [
      {
        key: 'rules.board',
        fen: START_FEN_STAGED,
        zone: [0, 0, 8, 9],
        captionKey: 'diagram.rules.board',
      },
    ],
  },
  {
    titleKey: 'rules.p2.title',
    bodyKeys: ['rules.p2.b1', 'rules.p2.b2', 'rules.p2.b3', 'rules.p2.b4'],
    diagrams: [
      {
        key: 'rules.check',
        // red chariot checks up file 4; the only legal answer is k→(5,9):
        // (3,9) would face the red general, (4,8) stays on the chariot file
        fen: '4k4/9/9/9/9/9/9/9/4R4/3K5 b',
        focus: [4, 9],
        zone: [2, 0, 6, 9],
        blocked: [
          [3, 9],
          [4, 8],
        ],
        arrows: [{ from: [4, 1], to: [4, 8], gold: true }],
        captionKey: 'diagram.rules.check',
      },
    ],
  },
  {
    titleKey: 'rules.p3.title',
    bodyKeys: ['rules.p3.b1', 'rules.p3.b2', 'rules.p3.b3'],
    diagrams: [
      {
        key: 'rules.stalemate',
        // black to move, not in check, zero legal moves: (4,9) faces the
        // red general, (3,8) is covered by the crossed soldier — 困毙
        fen: '3k5/2P6/9/9/9/9/9/9/9/4K4 b',
        focus: [3, 9],
        zone: [1, 0, 7, 9],
        blocked: [
          [4, 9],
          [3, 8],
        ],
        captionKey: 'diagram.rules.stalemate',
      },
    ],
  },
  {
    titleKey: 'rules.p4.title',
    bodyKeys: ['rules.p4.b1', 'rules.p4.b2', 'rules.p4.b3'],
    diagrams: [
      {
        key: 'rules.flying',
        // open file 4: the black general may step to (5,8) but never (4,9)
        fen: '5k3/9/9/9/9/9/9/9/9/4K4 b',
        focus: [5, 9],
        zone: [2, 0, 6, 9],
        blocked: [[4, 9]],
        captionKey: 'diagram.rules.flying',
      },
    ],
  },
  {
    titleKey: 'rules.p5.title',
    bodyKeys: ['rules.p5.b1', 'rules.p5.b2', 'rules.p5.b3', 'rules.p5.b4', 'rules.p5.b5'],
    diagrams: [
      {
        key: 'rules.opening',
        fen: START_FEN_STAGED,
        zone: [0, 0, 8, 9],
        arrows: [
          { from: [7, 2], to: [4, 2], gold: true }, // 炮二平五
          { from: [7, 0], to: [6, 2] }, // 傌二進三
          { from: [1, 0], to: [2, 2] }, // 傌八進七
        ],
        captionKey: 'diagram.rules.opening',
      },
    ],
  },
  {
    titleKey: 'rules.p6.title',
    bodyKeys: ['rules.p6.b1', 'rules.p6.b2', 'rules.p6.b3', 'rules.p6.b4'],
    diagrams: [
      {
        key: 'rules.notation',
        fen: START_FEN_STAGED,
        zone: [3, 0, 8, 4],
        arrows: [{ from: [7, 2], to: [4, 2], gold: true }],
        captionKey: 'diagram.rules.notation',
      },
    ],
  },
];

/** codex army toggle metadata (stamp chars are art; labels are copy) */
export const CODEX_ARMIES: { side: Side; stamp: string; labelKey: string }[] = [
  { side: 0, stamp: '漢', labelKey: 'codex.army.han' },
  { side: 1, stamp: '楚', labelKey: 'codex.army.chu' },
];
