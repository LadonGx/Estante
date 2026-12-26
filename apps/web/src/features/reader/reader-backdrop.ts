/** The background each reader paints, so the screens shown in its place respect the setting. */
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import type { ReaderSession } from '../../data/repos';
import { BOOK_THEMES } from './epub/text-styles';
import type { ReaderTheme } from './reader-error';
import visualStyles from './visual/visual-reader.module.css';

export interface ReaderBackdrop {
  className?: string;
  /** Tokens that stay readable over this background; `undefined` follows the app theme. */
  theme: ReaderTheme;
  backgroundColor?: string;
  /** The `.cbz` setting, exposed as `data-background`. */
  background?: string;
}

const VISUAL: Record<'default' | 'oled' | 'white', ReaderBackdrop> = {
  default: { className: visualStyles.bgDefault, theme: undefined, background: 'default' },
  oled: { className: visualStyles.bgOled, theme: 'oled', background: 'oled' },
  white: { className: visualStyles.bgWhite, theme: 'light', background: 'white' },
};

const BOOK_TOKENS: Record<keyof typeof BOOK_THEMES, ReaderTheme> = {
  paper: 'light',
  sepia: 'light',
  dark: 'matte',
  oled: 'oled',
};

export function backdropOf(session: ReaderSession | null | undefined): ReaderBackdrop {
  if (session?.file.format === 'epub') {
    const theme = session.readerSettings?.text.theme ?? DEFAULT_READER_SETTINGS.text.theme;
    return { theme: BOOK_TOKENS[theme], backgroundColor: BOOK_THEMES[theme].background };
  }
  if (session?.file.format === 'cbz') {
    const settings = session.readerSettings?.visual ?? DEFAULT_READER_SETTINGS.visual;
    return VISUAL[settings.background];
  }
  return { className: visualStyles.bgDefault, theme: undefined };
}
