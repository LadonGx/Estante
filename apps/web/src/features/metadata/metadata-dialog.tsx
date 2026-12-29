import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import type { Work } from '@estante/shared';
import { SHEET_QUERY, useMediaQuery } from '../../app/use-media-query';
import { METADATA_LABELS } from '../../constants/labels';
import { useAppSettings } from '../../data/repos/app-settings-repo';
import { Button, Dialog, IconAlert, IconSearch, IconWifiOff, Sheet, useToast } from '../../ui';
import { getRetryUntil, searchMetadata } from './anilist-client';
import type { MetadataCandidate } from './anilist-mapping';
import { applyMetadataWithFeedback } from './apply-metadata';
import {
  MetadataCandidateList,
  MetadataFeedbackState,
  MetadataSearchingState,
} from './metadata-dialog-results';
import { metadataSearchTerm } from './search-term';
import styles from './metadata-dialog.module.css';

export interface MetadataDialogProps {
  open: boolean;
  work: Work;
  onClose: () => void;
  /** "Preencher à mão": the page closes this dialog and opens Editar. */
  onFillByHand: () => void;
}

type SearchState =
  | { status: 'idle' }
  | { status: 'searching' }
  | { status: 'results'; candidates: MetadataCandidate[] }
  | { status: 'empty' }
  | { status: 'failed' }
  | { status: 'rate-limited'; retryUntil: number };

interface InFlightSearch {
  controller: AbortController;
  pendingAbort: boolean;
}

function secondsRemaining(retryUntil: number): number {
  return Math.max(0, Math.ceil((retryUntil - Date.now()) / 1000));
}

function initialSearchSnapshot(term: string): {
  state: SearchState;
  seconds: number;
  announcement: string;
} {
  const waitingUntil = getRetryUntil();
  if (waitingUntil !== null) {
    const remaining = secondsRemaining(waitingUntil);
    return {
      state: { status: 'rate-limited', retryUntil: waitingUntil },
      seconds: remaining,
      announcement:
        remaining > 0 ? METADATA_LABELS.rateLimited(remaining) : METADATA_LABELS.rateLimitOver,
    };
  }
  if (term.trim() === '') {
    return { state: { status: 'idle' }, seconds: 0, announcement: '' };
  }
  return {
    state: { status: 'searching' },
    seconds: 0,
    announcement: METADATA_LABELS.searching,
  };
}

export function MetadataDialog({
  open,
  work,
  onClose,
  onFillByHand,
}: MetadataDialogProps): ReactElement {
  const toast = useToast();
  const settings = useAppSettings();
  const metadataLanguage = settings?.metadataLanguage ?? 'pt-BR';
  const matchesSheet = useMediaQuery(SHEET_QUERY);

  const searchInputId = useId();
  const swapCoverId = useId();

  const initialTerm = open ? metadataSearchTerm(work.title) : '';
  const initialSnapshot = open
    ? initialSearchSnapshot(initialTerm)
    : { state: { status: 'idle' } as SearchState, seconds: 0, announcement: '' };

  // Lock presentation and session fields on open so keyboard resize or live work updates
  // never swap Dialog/Sheet or discard what the user typed or picked.
  const [wasOpen, setWasOpen] = useState(open);
  const [useSheet, setUseSheet] = useState(matchesSheet);
  const [query, setQuery] = useState(initialTerm);
  const [searchState, setSearchState] = useState<SearchState>(initialSnapshot.state);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [swapCover, setSwapCover] = useState(false);
  const [applying, setApplying] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(initialSnapshot.seconds);
  const [announcement, setAnnouncement] = useState(initialSnapshot.announcement);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      const nextTerm = metadataSearchTerm(work.title);
      const nextSnapshot = initialSearchSnapshot(nextTerm);
      setUseSheet(matchesSheet);
      setQuery(nextTerm);
      setSearchState(nextSnapshot.state);
      setSelectedId(null);
      setSwapCover(false);
      setApplying(false);
      setSecondsLeft(nextSnapshot.seconds);
      setAnnouncement(nextSnapshot.announcement);
    }
  }

  const mountedRef = useRef(true);
  const openRef = useRef(open);
  const openingIdRef = useRef(0);
  const workTitleRef = useRef(work.title);
  const useSheetRef = useRef(useSheet);
  const searchStatusRef = useRef(searchState.status);
  const requestSeqRef = useRef(0);
  const inFlightRef = useRef<InFlightSearch | null>(null);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const feedbackPanelRef = useRef<HTMLDivElement | null>(null);
  const radioRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Runs before passive effects and before their cleanups, so refs always match the commit.
  useLayoutEffect(() => {
    openRef.current = open;
    workTitleRef.current = work.title;
    useSheetRef.current = useSheet;
    searchStatusRef.current = searchState.status;
  });

  // Each open/close transition advances the counter so a late apply from an older opening
  // cannot close or unbusy a newly opened dialog.
  useLayoutEffect(() => {
    openingIdRef.current += 1;
  }, [open]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const abortInFlightNow = useCallback((): void => {
    const current = inFlightRef.current;
    inFlightRef.current = null;
    if (current) {
      current.pendingAbort = false;
      current.controller.abort();
    }
  }, []);

  const dispatchSearch = useCallback(
    (trimmed: string): void => {
      abortInFlightNow();
      const seq = ++requestSeqRef.current;
      const controller = new AbortController();
      const entry: InFlightSearch = { controller, pendingAbort: false };
      inFlightRef.current = entry;

      void searchMetadata(trimmed, { signal: controller.signal }).then((result) => {
        if (inFlightRef.current === entry) {
          inFlightRef.current = null;
        }
        if (!mountedRef.current || !openRef.current || seq !== requestSeqRef.current) {
          return;
        }
        if (result.status === 'aborted') return;

        if (result.status === 'rate-limited') {
          const remaining = secondsRemaining(result.retryUntil);
          setSecondsLeft(remaining);
          setSearchState({ status: 'rate-limited', retryUntil: result.retryUntil });
          setAnnouncement(
            remaining > 0 ? METADATA_LABELS.rateLimited(remaining) : METADATA_LABELS.rateLimitOver,
          );
          return;
        }

        if (result.status === 'failed') {
          setSearchState({ status: 'failed' });
          setAnnouncement(METADATA_LABELS.failedTitle);
          return;
        }

        if (result.candidates.length === 0) {
          setSearchState({ status: 'empty' });
          setAnnouncement(METADATA_LABELS.emptyTitle);
          return;
        }

        setSelectedId(result.candidates[0]?.anilistId ?? null);
        setSearchState({ status: 'results', candidates: result.candidates });
        setAnnouncement(METADATA_LABELS.results);
      });
    },
    [abortInFlightNow],
  );

  const runSearch = useCallback(
    (rawTerm: string): void => {
      const trimmed = rawTerm.trim();
      if (trimmed === '') {
        searchInputRef.current?.focus();
        return;
      }

      const waitingUntil = getRetryUntil();
      if (waitingUntil !== null) {
        abortInFlightNow();
        requestSeqRef.current += 1;
        const remaining = secondsRemaining(waitingUntil);
        setSelectedId(null);
        setSecondsLeft(remaining);
        setSearchState({ status: 'rate-limited', retryUntil: waitingUntil });
        setAnnouncement(
          remaining > 0 ? METADATA_LABELS.rateLimited(remaining) : METADATA_LABELS.rateLimitOver,
        );
        return;
      }

      setSelectedId(null);
      setSecondsLeft(0);
      setSearchState({ status: 'searching' });
      setAnnouncement(METADATA_LABELS.searching);
      dispatchSearch(trimmed);
    },
    [abortInFlightNow, dispatchSearch],
  );

  // One search on open; StrictMode re-runs the effect synchronously and reclaims the in-flight entry.
  useEffect(() => {
    if (!open) return;

    if (inFlightRef.current?.pendingAbort) {
      inFlightRef.current.pendingAbort = false;
    } else if (searchStatusRef.current === 'searching') {
      // What the screen shows, not the clock: a wait that ends right now still sends nothing by itself.
      const openTerm = metadataSearchTerm(workTitleRef.current).trim();
      if (openTerm !== '') {
        dispatchSearch(openTerm);
      }
    }

    return () => {
      if (!openRef.current) {
        requestSeqRef.current += 1;
        abortInFlightNow();
        return;
      }

      // Defer abort by one microtask so React StrictMode's immediate remount can reclaim it;
      // a real unmount does not remount, so the microtask aborts it.
      const entry = inFlightRef.current;
      if (entry) {
        entry.pendingAbort = true;
        queueMicrotask(() => {
          if (entry.pendingAbort) {
            entry.pendingAbort = false;
            entry.controller.abort();
            if (inFlightRef.current === entry) {
              inFlightRef.current = null;
            }
          }
        });
      }
    };
  }, [open, dispatchSearch, abortInFlightNow]);

  // Initial focus: search input on desktop; the dialog itself on phones to avoid popping the keyboard.
  useEffect(() => {
    if (!open) return;

    if (!useSheetRef.current) {
      searchInputRef.current?.focus();
      return;
    }

    const dialog = bodyRef.current?.closest('dialog');
    if (dialog) {
      dialog.tabIndex = -1;
      dialog.focus();
    }
  }, [open]);

  // Countdown for 429; updates visual text only and announces once when the wait ends.
  const rateLimitUntil = searchState.status === 'rate-limited' ? searchState.retryUntil : null;
  useEffect(() => {
    if (!open || rateLimitUntil === null) return;

    let timerId: number | null = null;
    const scheduleTick = (): void => {
      const remainingMs = rateLimitUntil - Date.now();
      const nextDelay =
        remainingMs <= 0 ? 0 : Math.min(1000, Math.max(50, remainingMs % 1000 || 1000));
      timerId = window.setTimeout(() => {
        const nextSeconds = secondsRemaining(rateLimitUntil);
        setSecondsLeft(nextSeconds);
        if (nextSeconds <= 0) {
          setAnnouncement(METADATA_LABELS.rateLimitOver);
        } else {
          scheduleTick();
        }
      }, nextDelay);
    };

    scheduleTick();
    return () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [open, rateLimitUntil]);

  // Keep focus inside the dialog when a state change unmounts or disables the active control.
  useEffect(() => {
    if (!open) return;
    if (searchState.status === 'idle') return;

    const dialog = bodyRef.current?.closest('dialog');
    const active = document.activeElement;
    const isLost =
      active === null ||
      active === document.body ||
      (dialog !== null && dialog !== undefined && !dialog.contains(active)) ||
      (active instanceof HTMLButtonElement && active.disabled);

    if (!isLost) return;

    if (searchState.status === 'searching') {
      // The dialog itself on phones, so the keyboard does not pop up.
      if (!useSheetRef.current) searchInputRef.current?.focus();
      else dialog?.focus();
    } else if (searchState.status === 'failed' || searchState.status === 'empty') {
      const actionButton =
        feedbackPanelRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
      (actionButton ?? feedbackPanelRef.current)?.focus();
    } else if (searchState.status === 'rate-limited') {
      feedbackPanelRef.current?.focus();
    } else if (searchState.status === 'results') {
      radioRefs.current[0]?.focus();
    }
  }, [open, searchState.status]);

  const isRateLimitWaiting = searchState.status === 'rate-limited' && secondsLeft > 0;
  const candidates = searchState.status === 'results' ? searchState.candidates : [];
  const selectedCandidate =
    candidates.find((candidate) => candidate.anilistId === selectedId) ?? null;
  const canSwapCover = selectedCandidate !== null && selectedCandidate.coverUrl !== null;
  const canApply = searchState.status === 'results' && selectedCandidate !== null;
  const showApply =
    searchState.status !== 'empty' &&
    searchState.status !== 'failed' &&
    searchState.status !== 'rate-limited';

  function handleClose(): void {
    if (applying) return;
    onClose();
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (applying || isRateLimitWaiting) return;
    runSearch(query);
  }

  function handleRetry(): void {
    if (applying || isRateLimitWaiting) return;
    runSearch(query);
  }

  function handleFillByHand(): void {
    if (applying) return;
    onFillByHand();
  }

  async function handleApply(): Promise<void> {
    if (applying || !canApply || selectedCandidate === null) return;

    const openingId = openingIdRef.current;
    const targetCandidate = selectedCandidate;
    const shouldSwapCover = swapCover && targetCandidate.coverUrl !== null;
    setApplying(true);

    try {
      const applied = await applyMetadataWithFeedback({
        workId: work.id,
        candidate: targetCandidate,
        swapCover: shouldSwapCover,
        toast,
      });
      if (!mountedRef.current || !openRef.current || openingId !== openingIdRef.current) {
        return;
      }
      setApplying(false);
      if (applied) {
        onClose();
      }
    } catch {
      if (!mountedRef.current || !openRef.current || openingId !== openingIdRef.current) {
        return;
      }
      setApplying(false);
    }
  }

  function renderStage(): ReactElement {
    if (searchState.status === 'searching') {
      return <MetadataSearchingState />;
    }

    if (searchState.status === 'results') {
      return (
        <div className={styles.resultsWrap}>
          <MetadataCandidateList
            candidates={searchState.candidates}
            selectedId={selectedId}
            metadataLanguage={metadataLanguage}
            disabled={applying}
            radioRefs={radioRefs}
            onSelect={setSelectedId}
          />
          <label className={styles.swapRow}>
            <input
              id={swapCoverId}
              type="checkbox"
              role="switch"
              checked={canSwapCover && swapCover}
              disabled={applying || !canSwapCover}
              className={styles.switch}
              onChange={(event) => setSwapCover(event.target.checked)}
            />
            <span className={styles.swapLabel}>{METADATA_LABELS.swapCover}</span>
          </label>
        </div>
      );
    }

    if (searchState.status === 'empty') {
      return (
        <MetadataFeedbackState
          panelRef={feedbackPanelRef}
          icon={<IconSearch size={24} />}
          title={METADATA_LABELS.emptyTitle}
          description={METADATA_LABELS.emptyHint}
          actions={
            <>
              <Button
                variant="primary"
                className={styles.button}
                disabled={applying}
                onClick={handleRetry}
              >
                {METADATA_LABELS.searchAgain}
              </Button>
              <Button
                variant="secondary"
                className={styles.button}
                disabled={applying}
                onClick={handleFillByHand}
              >
                {METADATA_LABELS.fillByHand}
              </Button>
            </>
          }
        />
      );
    }

    if (searchState.status === 'failed') {
      return (
        <MetadataFeedbackState
          panelRef={feedbackPanelRef}
          icon={<IconWifiOff size={24} />}
          title={METADATA_LABELS.failedTitle}
          description={METADATA_LABELS.failedHint}
          actions={
            <Button
              variant="primary"
              className={styles.button}
              disabled={applying}
              onClick={handleRetry}
            >
              {METADATA_LABELS.retry}
            </Button>
          }
        />
      );
    }

    if (searchState.status === 'rate-limited') {
      const rateMessage =
        secondsLeft > 0 ? METADATA_LABELS.rateLimited(secondsLeft) : METADATA_LABELS.rateLimitOver;
      return (
        <MetadataFeedbackState
          panelRef={feedbackPanelRef}
          icon={<IconAlert size={24} />}
          title={rateMessage}
          actions={
            <Button
              variant="primary"
              className={styles.button}
              disabled={applying || isRateLimitWaiting}
              onClick={handleRetry}
            >
              {METADATA_LABELS.retry}
            </Button>
          }
        />
      );
    }

    return <div className={styles.idleStage} />;
  }

  const footer = (
    <div className={styles.footer}>
      <Button variant="ghost" className={styles.button} disabled={applying} onClick={handleClose}>
        {METADATA_LABELS.cancel}
      </Button>
      {showApply ? (
        <Button
          variant="primary"
          className={styles.button}
          busy={applying}
          disabled={!applying && !canApply}
          onClick={() => {
            void handleApply();
          }}
        >
          {METADATA_LABELS.apply}
        </Button>
      ) : null}
    </div>
  );

  const Modal = useSheet ? Sheet : Dialog;

  return (
    <Modal open={open} onClose={handleClose} title={METADATA_LABELS.title} footer={footer}>
      <div ref={bodyRef} className={useSheet ? styles.sheetBody : styles.dialogBody}>
        <form
          role="search"
          aria-label={METADATA_LABELS.search}
          className={styles.searchForm}
          onSubmit={handleSearchSubmit}
        >
          <label htmlFor={searchInputId} className="visually-hidden">
            {METADATA_LABELS.searchField}
          </label>
          <input
            ref={searchInputRef}
            id={searchInputId}
            type="search"
            enterKeyHint="search"
            value={query}
            disabled={applying}
            className={styles.searchInput}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button
            type="submit"
            aria-label={METADATA_LABELS.search}
            title={METADATA_LABELS.search}
            disabled={applying || isRateLimitWaiting}
            className={styles.searchSubmit}
          >
            <IconSearch size={18} />
          </button>
        </form>

        {work.kind === 'comic' ? (
          <p className={styles.comicNotice}>{METADATA_LABELS.comicNotice}</p>
        ) : null}

        <div className={styles.stage}>{renderStage()}</div>

        <div role="status" aria-live="polite" aria-atomic="true" className="visually-hidden">
          {announcement}
        </div>
      </div>
    </Modal>
  );
}
