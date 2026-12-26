import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { FEEDBACK_LABELS } from '../../constants/labels';
import { useToast } from '../../ui';
import { quotaErrorDescription } from '../settings/settings-feedback';
import { isLatestWorkActionSeq, nextWorkActionSeq } from './work-feedback';

export interface RunWorkRemovalOptions {
  toastKey: string;
  errorMessage: string;
  targetPath: string;
  toastMessage: string;
  action: () => Promise<unknown>;
}

export interface UseWorkRemovalResult {
  /** True while the current `workId` is being removed; keeps the last loaded details on screen. */
  removing: boolean;
  runRemoval: (options: RunWorkRemovalOptions) => Promise<boolean>;
}

/**
 * Coordinates the 4-step removal flow for `/obra/:workId` (spec 06) with retryable failure
 * feedback (spec 12):
 * 1. Marks the current work as removing before the repo write starts (prevents not-found flash).
 * 2. Awaits the repo call.
 * 3. Navigates to `targetPath` with `{ replace: true }` (when still on the removed work) and shows
 *    the success toast.
 * 4. On error, clears the flag so the screen and dialogs stay usable, and shows a retryable error
 *    toast whose retry repeats this flow (or runs the repo write alone if the user already left).
 */
export function useWorkRemoval(workId: string | undefined): UseWorkRemovalResult {
  const navigate = useNavigate();
  const toast = useToast();
  const [removingWorkId, setRemovingWorkId] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const currentWorkIdRef = useRef(workId);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    currentWorkIdRef.current = workId;
  }, [workId]);

  const removing = workId !== undefined && removingWorkId === workId;

  const runRemoval = useCallback(
    async (options: RunWorkRemovalOptions): Promise<boolean> => {
      if (workId === undefined) return false;
      const originWorkId = workId;

      const execute = async (): Promise<boolean> => {
        const stillOnOrigin = (): boolean =>
          mountedRef.current && currentWorkIdRef.current === originWorkId;

        if (stillOnOrigin()) {
          if (inFlightRef.current) return false;
          inFlightRef.current = true;
          setRemovingWorkId(originWorkId);
        }

        const seq = nextWorkActionSeq(options.toastKey);

        try {
          await options.action();
          if (stillOnOrigin()) {
            await navigate(options.targetPath, { replace: true });
          }
          if (isLatestWorkActionSeq(options.toastKey, seq)) {
            toast.show({
              key: options.toastKey,
              tone: 'success',
              message: options.toastMessage,
            });
          }
          return true;
        } catch (error: unknown) {
          if (stillOnOrigin()) {
            setRemovingWorkId(null);
          }
          if (isLatestWorkActionSeq(options.toastKey, seq)) {
            toast.show({
              key: options.toastKey,
              tone: 'error',
              message: options.errorMessage,
              description: quotaErrorDescription(error),
              action: {
                label: FEEDBACK_LABELS.retry,
                onClick: () => {
                  void execute();
                },
              },
            });
          }
          return false;
        } finally {
          if (mountedRef.current) {
            inFlightRef.current = false;
          }
        }
      };

      return execute();
    },
    [workId, navigate, toast],
  );

  return { removing, runRemoval };
}
