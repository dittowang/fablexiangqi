/**
 * Army design language — Han 汉 (cinnabar lacquer, ochre cloth, gold trim,
 * pale dun mounts, SQUARE shapes) vs Chu 楚 (ink lacquer, gold contour,
 * azurite/malachite cloth, dark mounts, CURVED/bird shapes). Forms differ,
 * not just colors.
 */
import type { MaterialFamily } from '../core/palette';

export interface Army {
  id: 'han' | 'chu';
  lacquer: MaterialFamily;
  cloth: MaterialFamily;
  /** secondary cloth (banners, caparisons) */
  clothAlt: MaterialFamily;
  horse: MaterialFamily;
  /** square/angular shape language (Han) vs curved/bird (Chu) */
  square: boolean;
}

export const HAN: Army = {
  id: 'han',
  lacquer: 'lacquerRed',
  cloth: 'clothRed',
  clothAlt: 'clothRed',
  horse: 'horsePale',
  square: true,
};

export const CHU: Army = {
  id: 'chu',
  lacquer: 'lacquerBlack',
  cloth: 'clothBlue',
  clothAlt: 'clothGreen',
  horse: 'horseDark',
  square: false,
};
