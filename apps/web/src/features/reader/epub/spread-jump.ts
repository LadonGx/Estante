/**
 * A jump inside the spread on screen, in a fixed layout.
 *
 * On a tall viewport foliate shows one page of a spread at a time. A jump to the hidden one shows
 * it without keeping the new side and without a `relocate`: the place would not be saved, and the
 * next resize would bring the old page back. Turning to that page does both, so the jump becomes a
 * turn. Set on the renderer because every jump goes through it: the bar, the contents, a link of
 * the book and the ends.
 */
import type { FoliateRenderer, View } from '../../../vendor/foliate-js/view.js';
import { isPortrait } from './use-epub-progress';

type Target = { index: number; anchor?: unknown };

export function turnInsideSpread(view: View): void {
  const { renderer } = view;
  if (!view.isFixedLayout || !renderer.goTo) return;
  const goTo = renderer.goTo.bind(renderer);

  renderer.goTo = async (target: Target | Promise<Target>): Promise<void> => {
    const resolved = await target;
    const side = hiddenSide(view, renderer, resolved);
    if (side === null) return goTo(resolved);
    await (side === 'left' ? view.goLeft() : view.goRight());
  };
}

/** The side of the asked page, when it is the hidden page of the spread on screen. */
function hiddenSide(view: View, renderer: FoliateRenderer, target: Target): string | null {
  const sections = view.book?.sections ?? [];
  const shown = view.lastLocation?.section?.current;
  const from = shown === undefined ? undefined : sections[shown];
  const to = sections[target?.index];
  if (!from || !to || from === to || !isPortrait(renderer)) return null;
  const spread = renderer.getSpreadOf?.(to);
  return spread && spread.index === renderer.getSpreadOf?.(from)?.index ? spread.side : null;
}
