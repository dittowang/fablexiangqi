/**
 * 工笔重彩 mineral-pigment palette — the single palette that drives every
 * material, UI element, light tint, and particle in the game.
 *
 * References: 千里江山图 (azurite/malachite fields), Dunhuang Mogao murals
 * (gold-line contouring over aged mineral pigment), Han pictorial stone.
 * Values are aged/muted — mineral pigment on silk, never plastic-bright.
 *
 * Convention: every pigment is a 4-step value ladder from lit → deep shadow.
 * Band 0 is the lit face, band 3 the deepest wash (罩染). Shadow bands shift
 * HUE toward the pigment's deep tone (cinnabar → 胭脂 crimson-brown,
 * azurite → 花青 indigo), not merely darker. Both armies share the same
 * value ladder so they never fight in one frame.
 */

export interface PigmentRamp {
  /** lit → deepest, sRGB hex. Exactly 4 entries. */
  bands: [number, number, number, number];
  /** N·L thresholds separating bands, descending, length 3. */
  thresholds: [number, number, number];
  /** 0..1 how much gold rim accent this material family takes. */
  goldRim: number;
  /** 0..1 silk-weave visibility inside the two darkest bands. */
  silkInShadow: number;
}

// ---------------------------------------------------------------------------
// Raw pigments (single colors, for lines / UI / particles)
// ---------------------------------------------------------------------------

export const INK = 0x1a1410; // 墨 warm lamp-black
export const INK_MID = 0x3a3128; // 淡墨
export const INK_PALE = 0x6b5f50; // 墨 wash
export const CINNABAR = 0xb03a24; // 朱砂
export const CINNABAR_LIGHT = 0xd0603a; // 朱磦
export const CRIMSON_DEEP = 0x6e2018; // 胭脂-adjacent deep red
export const AZURITE = 0x2b4a72; // 石青
export const AZURITE_DEEP = 0x1a2c4a; // 头青
export const AZURITE_PALE = 0x7c9cbd; // 三青
export const MALACHITE = 0x3f7d63; // 石绿
export const MALACHITE_DEEP = 0x27523f; // 头绿
export const MALACHITE_PALE = 0x8fbfa4; // 三绿
export const OCHRE = 0x8c5a38; // 赭石
export const OCHRE_LIGHT = 0xb08055;
export const OCHRE_DEEP = 0x5c3a24;
export const GAMBOGE = 0xd6a33c; // 藤黄
export const GAMBOGE_LIGHT = 0xe8c065;
export const SHELL_WHITE = 0xefe6d2; // 蛤白 warm white
export const SHELL_WHITE_DIM = 0xd8ccb2;
export const GOLD = 0xc9a227; // 泥金 line gold
export const GOLD_BRIGHT = 0xe3c55c;
export const GOLD_DEEP = 0x8a6a1f;
export const SILK = 0xd8c8a4; // 绢 aged silk ground
export const SILK_DARK = 0xbfae8a;
export const INDIGO_WASH = 0x263240; // 花青 shadow wash for cool materials

/** Scene-level tints */
export const BACKDROP_TOP = 0xcfc3a4; // pale silk sky
export const BACKDROP_BOTTOM = 0x9fb39a; // malachite mist
export const KEY_LIGHT_WARM = 0xfff2dc; // day key (development/middlegame)
export const KEY_LIGHT_COOL = 0xdce6f0; // endgame moonlight 月白
export const CHECK_PULSE = 0xc23b1f; // pulsing red base on checked general
export const LEGAL_MARK_GOLD = 0xd8b545; // pressed gold legal-move mark

// ---------------------------------------------------------------------------
// Material family ramps
// ---------------------------------------------------------------------------

export type MaterialFamily =
  | 'lacquerRed' // Han armor plates
  | 'lacquerBlack' // Chu armor plates
  | 'clothRed' // Han underlayer cloth (ochre-red)
  | 'clothBlue' // Chu cloth (azurite)
  | 'clothGreen' // caparisons, banners (malachite)
  | 'leather' // straps, boots, saddle
  | 'gold' // trim, crests, tusk rings
  | 'ivory' // tusks, shell-white robes
  | 'timber' // trebuchet, chariot frame, board table
  | 'skin' // human faces/hands
  | 'horseDark' // horse hide (dark bay)
  | 'horsePale' // horse hide (pale dun, for Han)
  | 'elephantHide'
  | 'stone' // river banking, plinths
  | 'jade' // decor accents
  | 'ink'; // 墨线 line work laid ON a surface (brows, eyes, lips)

export const RAMPS: Record<MaterialFamily, PigmentRamp> = {
  lacquerRed: {
    bands: [0xc8502e, 0xb03a24, 0x8a2c1c, 0x5e1e14],
    thresholds: [0.72, 0.45, 0.22],
    goldRim: 0.75,
    silkInShadow: 0,
  },
  lacquerBlack: {
    bands: [0x4a4038, 0x322a24, 0x211c17, 0x120f0c],
    thresholds: [0.72, 0.45, 0.22],
    goldRim: 0.9, // gold contour is what keeps ink lacquer readable
    silkInShadow: 0,
  },
  // 赭石-dyed Han underlayer. Deliberately a FULL VALUE STEP under `skin`
  // and a step under `lacquerRed`: at the old value (lit 0xc07048) a Han
  // sleeve and a bare forearm landed in the same pigment band at the
  // gameplay camera, so the arm read as naked, and the cuirass plates were
  // DARKER than the tunic they were laced over, which flattened the whole
  // torso into one red mass. Cloth under armour under flesh — in that
  // order — is the value ladder every Han unit now stands on.
  clothRed: {
    bands: [0x94502f, 0x763a21, 0x572a19, 0x371a10],
    thresholds: [0.68, 0.42, 0.2],
    goldRim: 0.22,
    silkInShadow: 0,
  },
  clothBlue: {
    bands: [0x54749c, 0x3c5680, 0x2b4062, 0x1c2a42],
    thresholds: [0.68, 0.42, 0.2],
    goldRim: 0.3,
    silkInShadow: 0,
  },
  clothGreen: {
    bands: [0x5c9478, 0x3f7d63, 0x2f5c48, 0x1f3d30],
    thresholds: [0.68, 0.42, 0.2],
    goldRim: 0.3,
    silkInShadow: 0,
  },
  leather: {
    bands: [0x9a6a42, 0x7c5232, 0x5c3c24, 0x3c2818],
    thresholds: [0.7, 0.44, 0.22],
    goldRim: 0.15,
    silkInShadow: 0,
  },
  gold: {
    bands: [0xe8cc74, 0xc9a227, 0x97742a, 0x604a18],
    thresholds: [0.62, 0.38, 0.18],
    goldRim: 1.0,
    silkInShadow: 0,
  },
  ivory: {
    bands: [0xf2ead6, 0xdccfae, 0xb8a888, 0x8c7c60],
    thresholds: [0.7, 0.44, 0.22],
    goldRim: 0.35,
    silkInShadow: 0,
  },
  timber: {
    bands: [0x9c7850, 0x7c5c3a, 0x5a4028, 0x3a2a1a],
    thresholds: [0.7, 0.44, 0.22],
    goldRim: 0.1,
    silkInShadow: 0.3,
  },
  skin: {
    bands: [0xe0b890, 0xc09468, 0x94684a, 0x644534],
    thresholds: [0.7, 0.45, 0.24],
    goldRim: 0.12,
    silkInShadow: 0,
  },
  horseDark: {
    bands: [0x6a4a38, 0x4e3428, 0x36241c, 0x201612],
    thresholds: [0.7, 0.44, 0.22],
    goldRim: 0.3,
    silkInShadow: 0,
  },
  horsePale: {
    bands: [0xcfae7e, 0xac8a5c, 0x806540, 0x54432c],
    thresholds: [0.7, 0.44, 0.22],
    goldRim: 0.25,
    silkInShadow: 0,
  },
  elephantHide: {
    bands: [0x8e8478, 0x6c6458, 0x4c463e, 0x302c26],
    thresholds: [0.7, 0.44, 0.22],
    goldRim: 0.3,
    silkInShadow: 0,
  },
  stone: {
    bands: [0xa89c88, 0x87796a, 0x64594c, 0x423a30],
    thresholds: [0.7, 0.44, 0.22],
    goldRim: 0.08,
    silkInShadow: 0.3,
  },
  jade: {
    bands: [0xa8c4a8, 0x82a488, 0x5c7c64, 0x3c5444],
    thresholds: [0.66, 0.4, 0.2],
    goldRim: 0.4,
    silkInShadow: 0,
  },
  // 墨线勾面: brush lines drawn ON a lit surface must stay LINE, not become
  // a lit material — hence a near-flat warm lamp-black ladder (the lit band
  // is only a shade off the deepest) and zero gold rim, so a hairline
  // stroke never catches a specular-looking sparkle at portrait range.
  ink: {
    bands: [0x2c2320, 0x221b18, 0x191412, 0x110d0b],
    thresholds: [0.7, 0.44, 0.22],
    goldRim: 0,
    silkInShadow: 0,
  },
};

/** Outline colors: silhouette contour = deep ink; armor/weapon structural lines = dark gold (泥金描). */
export const OUTLINE_INK = 0x140f0a;
export const OUTLINE_GOLD = 0x7a5c1c;

export function hexToRgb01(hex: number): [number, number, number] {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}
