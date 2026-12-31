import { useCallback, useLayoutEffect, useRef, useState } from 'react';

export interface AskedEntry {
  /** Id of the entry asked for with `‹`, `›` or the panel; `null` when the engine's is current. */
  asked: string | null;
  /** The same, without waiting for a render: two fast presses move two entries. */
  askedRef: { readonly current: string | null };
  ask(id: string): void;
  /** The person moved in another way. */
  clear(): void;
  /** While true, what the book reports is the jump, not another movement. */
  isJumping(): boolean;
}

/**
 * The contents entry asked for. It stays current although the engine answers with another one on
 * the same page. Jumps run one at a time, to the latest entry asked for, so a section that loads
 * slowly never lands after a newer one. `jump` resolves to false when the book did not go there.
 */
export function useAskedEntry(jump: (id: string) => Promise<boolean>): AskedEntry {
  const [asked, setAsked] = useState<string | null>(null);
  const askedRef = useRef<string | null>(null);
  const jumpingRef = useRef(false);
  const jumpRef = useRef(jump);
  useLayoutEffect(() => {
    jumpRef.current = jump;
  });

  const clear = useCallback((): void => {
    askedRef.current = null;
    setAsked(null);
  }, []);

  const ask = useCallback(
    (id: string): void => {
      askedRef.current = id;
      setAsked(id);
      if (jumpingRef.current) return;
      jumpingRef.current = true;
      void (async () => {
        let done: string | null = null;
        try {
          while (askedRef.current !== null && askedRef.current !== done) {
            done = askedRef.current;
            const moved = await jumpRef.current(done).catch((error: unknown) => {
              console.error(error);
              return false;
            });
            if (!moved && askedRef.current === done) clear();
          }
        } finally {
          jumpingRef.current = false;
        }
      })();
    },
    [clear],
  );

  const isJumping = useCallback((): boolean => jumpingRef.current, []);

  return { asked, askedRef, ask, clear, isJumping };
}
