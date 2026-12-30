import { useEffect, useLayoutEffect, useState } from 'react';
import type { ReaderSettingsValues } from '../../../data/repos';
import { useToast } from '../../../ui';
import { saveReaderSettings } from './save-reader-settings';
import {
  createSliderWriter,
  splitSliderDraft,
  type SliderDraft,
  type SliderWriter,
} from './slider-writer';

/**
 * The slider writer of a work, for as long as the caller is mounted. The caller gives the stored
 * values it has, so that the draft lasts until they arrive.
 */
export function useSliderWriter(
  workId: string,
  stored: ReaderSettingsValues,
  onDraft?: (patch: Partial<ReaderSettingsValues['visual']> | null) => void,
  onTextDraft?: (patch: Partial<ReaderSettingsValues['text']> | null) => void,
): SliderWriter {
  const toast = useToast();
  // A writer belongs to one work: what it left waiting is written to that work.
  const [owned, setOwned] = useState(() => ({ workId, writer: createSliderWriter() }));
  if (owned.workId !== workId) setOwned({ workId, writer: createSliderWriter() });
  const { writer } = owned;

  useLayoutEffect(() => {
    writer.connect({
      save: (patch: SliderDraft) => {
        const { visual, text } = splitSliderDraft(patch);
        return saveReaderSettings(
          owned.workId,
          { visual: visual ?? undefined, text: text ?? undefined },
          toast,
        );
      },
      onDraft: (patch) => {
        const { visual, text } = splitSliderDraft(patch);
        onDraft?.(visual);
        onTextDraft?.(text);
      },
    });
  }, [writer, owned.workId, toast, onDraft, onTextDraft]);

  const { visual, text } = stored;
  useLayoutEffect(() => {
    writer.observe({ ...visual, ...text });
  }, [writer, visual, text]);

  useEffect(() => {
    writer.attach();
    const onPageHide = (): void => writer.flushNow();
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') writer.flushNow();
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      writer.detach();
    };
  }, [writer]);

  return writer;
}
