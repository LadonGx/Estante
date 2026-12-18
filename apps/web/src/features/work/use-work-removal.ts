import { useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { WORK_LABELS } from '../../constants/labels';
import { useToast } from '../../ui';

export interface RunWorkRemovalOptions {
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
 * Coordinates the 4-step removal flow for `/obra/:workId` (spec 06):
 * 1. Marks the current work as removing before the repo write starts.
 * 2. Awaits the repo call.
 * 3. Navigates to `targetPath` with `{ replace: true }` and shows the confirmation toast.
 * 4. On error, clears the flag and shows the generic error toast.
 */
export function useWorkRemoval(workId: string | undefined): UseWorkRemovalResult {
  const navigate = useNavigate();
  const toast = useToast();
  const [removingWorkId, setRemovingWorkId] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const removing = workId !== undefined && removingWorkId === workId;

  const runRemoval = useCallback(
    async ({ targetPath, toastMessage, action }: RunWorkRemovalOptions): Promise<boolean> => {
      if (workId === undefined || inFlightRef.current) return false;
      inFlightRef.current = true;
      setRemovingWorkId(workId);
      try {
        await action();
        await navigate(targetPath, { replace: true });
        toast.show({ message: toastMessage });
        return true;
      } catch {
        setRemovingWorkId(null);
        toast.show({ message: WORK_LABELS.actionFailed });
        return false;
      } finally {
        inFlightRef.current = false;
      }
    },
    [workId, navigate, toast],
  );

  return { removing, runRemoval };
}
