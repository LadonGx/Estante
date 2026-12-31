/**
 * What happens once a jump has settled.
 *
 * The paginator keeps its place through a new layout with an anchor. After a jump by fraction, to
 * the last page or back into the previous section, that anchor is a fraction of the section, and a
 * new font size lands on another paragraph: it is given the visible range instead. That is the
 * code's own move, and the reader saves nothing for it.
 *
 * Also, a jump into a section that was not loaded lands before the book font arrives, and the page
 * on screen changes with it. The end of the wait is told to the reader, which saves what is shown.
 */
import type { View } from '../../../vendor/foliate-js/view.js';

export interface JumpWatch {
  /** What a layout depends on besides the book itself. */
  layoutKey(): string;
  /**
   * The wait is over, once for each `schedule`. `settled`: the jump ended by itself, nothing else
   * moved the book or changed its layout since. False when it was cancelled.
   */
  end(settled: boolean): void;
}

export interface PassagePin {
  /** After a jump of the person. */
  schedule(): void;
  /** The person moved again, or the book is closing. */
  cancel(): void;
  /** True while the book reports the move made here. */
  readonly pinning: boolean;
}

const nextFrame = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** Late fonts and images still move the text for a moment after a section shows. */
async function settled(view: View): Promise<void> {
  await view.lastLocation?.range?.startContainer?.ownerDocument?.fonts?.ready;
  await nextFrame();
  await nextFrame();
}

export function createPassagePin(view: View, jump: JumpWatch): PassagePin {
  let token = 0;
  let waiting = false;
  let pinning = false;

  /** The paginator moves and reports before this call returns. */
  const pin = (): void => {
    const range = view.lastLocation?.range;
    if (!range) return;
    pinning = true;
    try {
      void view.renderer.scrollToAnchor?.(range)?.catch((error: unknown) => console.error(error));
    } finally {
      pinning = false;
    }
  };

  return {
    get pinning() {
      return pinning;
    },
    cancel() {
      token += 1;
      if (!waiting) return;
      waiting = false;
      jump.end(false);
    },
    schedule() {
      const mine = ++token;
      waiting = true;
      const layout = jump.layoutKey();
      const finish = (done: boolean): void => {
        if (mine !== token) return;
        waiting = false;
        if (!done) {
          jump.end(false);
          return;
        }
        // Told first: what is on screen is read before the move made here.
        jump.end(jump.layoutKey() === layout);
        pin();
      };
      void settled(view).then(
        () => finish(true),
        (error: unknown) => {
          console.error(error);
          finish(false);
        },
      );
    },
  };
}
