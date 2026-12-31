/**
 * The moves of a book, one at a time.
 *
 * A jump into a section still loading would otherwise land after a turn made meanwhile, and take
 * the reader away from it. So turns and jumps wait for each other, in the order they were asked,
 * and a jump that another one replaced before its turn is not made.
 *
 * Set on the renderer because every move asked of it goes through it: the keys, the bar, the
 * contents, a link of the book and the ends. A swipe moves the paginator from inside and does not.
 *
 * The rest is about a fixed layout.
 *
 * On a tall viewport foliate shows one page of a spread at a time. A jump to the hidden one shows
 * it without keeping the new side and without a `relocate`: the place would not be saved, and the
 * next resize would bring the old page back. Turning to that page does both, so the jump becomes a
 * turn.
 *
 * While a spread loads, foliate is already on it but still reports the one before, and a second
 * move would take away the frames the first one waits for, which then never ends.
 */
import type { FoliateRenderer, View } from '../../../vendor/foliate-js/view.js';
import { isPortrait } from './use-epub-progress';

type Target = { index: number; anchor?: unknown };

/** A key held down asks for more turns than the book can show: it stops soon after the release. */
export const MAX_WAITING_TURNS = 3;

export function orderSpreadMoves(view: View): void {
  const { renderer } = view;
  if (!renderer.goTo || !renderer.next || !renderer.prev) return;
  const goTo = renderer.goTo.bind(renderer);
  const next = renderer.next.bind(renderer);
  const prev = renderer.prev.bind(renderer);
  let last: Promise<void> = Promise.resolve();
  let jumps = 0;
  let waitingTurns = 0;

  const enqueue = (move: () => Promise<void>): Promise<void> => {
    // Nothing still waiting is made once the reader left: it would load a section of a closed book.
    const moved = last.then(() => (view.isConnected === false ? undefined : move()));
    // A move that failed is told to who asked for it, and does not stop the ones after it.
    last = moved.catch(() => undefined);
    return moved;
  };
  const turn = (move: () => Promise<void>) => async (): Promise<void> => {
    if (waitingTurns >= MAX_WAITING_TURNS) return;
    waitingTurns += 1;
    await enqueue(() => {
      waitingTurns -= 1;
      return move();
    });
  };
  renderer.next = turn(next);
  renderer.prev = turn(prev);

  renderer.goTo = (target: Target | Promise<Target>): Promise<void> => {
    jumps += 1;
    const mine = jumps;
    return enqueue(async () => {
      const resolved = await target;
      if (mine !== jumps) return;
      const side = hiddenSide(view, renderer, resolved);
      if (side === null) await goTo(resolved);
      else await ((side === 'left') === (view.book?.dir === 'rtl') ? next() : prev());
    });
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
