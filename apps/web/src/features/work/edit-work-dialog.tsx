import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import type { Work, WorkKind } from '@estante/shared';
import { SHEET_QUERY } from '../../app/use-media-query';
import { EDIT_WORK_LABELS, KIND_SINGULAR_LABELS } from '../../constants/labels';
import type { WorkPatch } from '../../data/repos';
import { Button, Dialog, Sheet, useToast } from '../../ui';
import { SegmentedControl, type SegmentedOption } from '../reader/settings-panel/segmented-control';
import { editWorkWithFeedback } from './work-feedback';
import styles from './edit-work-dialog.module.css';

export interface EditWorkDialogProps {
  open: boolean;
  work: Work;
  onClose: () => void;
}

type ModalForm = 'dialog' | 'sheet';

interface InitialEditValues {
  title: string;
  kind: WorkKind;
  description: string | null;
}

const KIND_OPTIONS: SegmentedOption<WorkKind>[] = [
  { value: 'manga', label: KIND_SINGULAR_LABELS.manga },
  { value: 'comic', label: KIND_SINGULAR_LABELS.comic },
  { value: 'book', label: KIND_SINGULAR_LABELS.book },
  { value: 'document', label: KIND_SINGULAR_LABELS.document },
];

function readModalForm(): ModalForm {
  return typeof window.matchMedia === 'function' && window.matchMedia(SHEET_QUERY).matches
    ? 'sheet'
    : 'dialog';
}

function normalizeDescription(value: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

function snapshotInitialValues(work: Work): InitialEditValues {
  return {
    title: work.title.trim(),
    kind: work.kind,
    description: normalizeDescription(work.description),
  };
}

export function EditWorkDialog({ open, work, onClose }: EditWorkDialogProps): ReactElement | null {
  const toast = useToast();
  const titleId = useId();
  const titleErrorId = useId();
  const descriptionId = useId();

  const nextSessionKey = open ? work.id : null;
  const [sessionKey, setSessionKey] = useState<string | null>(nextSessionKey);
  // Decide sheet vs dialog when opening and lock it until close so the on-screen keyboard
  // shrinking the viewport never swaps the modal or drops typed input and focus.
  const [modalForm, setModalForm] = useState<ModalForm>(() => readModalForm());
  const [initialValues, setInitialValues] = useState<InitialEditValues>(() =>
    snapshotInitialValues(work),
  );
  const [title, setTitle] = useState(work.title);
  const [kind, setKind] = useState<WorkKind>(work.kind);
  const [kindTouched, setKindTouched] = useState(false);
  const [description, setDescription] = useState(work.description ?? '');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const mountedRef = useRef(true);
  const openRef = useRef(open);
  const workIdRef = useRef(work.id);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    openRef.current = open;
    workIdRef.current = work.id;
  }, [open, work.id]);

  if (sessionKey !== nextSessionKey) {
    setSessionKey(nextSessionKey);
    if (open) {
      setModalForm(readModalForm());
      setInitialValues(snapshotInitialValues(work));
      setTitle(work.title);
      setKind(work.kind);
      setKindTouched(false);
      setDescription(work.description ?? '');
      setTitleError(null);
      setSaving(false);
    }
  }

  function handleClose(): void {
    if (saving) return;
    onClose();
  }

  function handleSave(): void {
    if (saving) return;

    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      setTitleError(EDIT_WORK_LABELS.titleRequired);
      return;
    }

    const nextDescription = normalizeDescription(description);
    const patch: WorkPatch = {};
    if (trimmedTitle !== initialValues.title) {
      patch.title = trimmedTitle;
    }
    if (kindTouched || kind !== initialValues.kind) {
      patch.kind = kind;
    }
    if (nextDescription !== initialValues.description) {
      patch.description = nextDescription;
    }

    setTitleError(null);

    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }

    const targetWorkId = work.id;

    editWorkWithFeedback({
      workId: targetWorkId,
      patch,
      toast,
      onStart: () => {
        if (mountedRef.current && openRef.current && workIdRef.current === targetWorkId) {
          setSaving(true);
        }
      },
      onSuccess: () => {
        if (mountedRef.current && openRef.current && workIdRef.current === targetWorkId) {
          onClose();
        }
      },
      onFinally: () => {
        if (mountedRef.current) {
          setSaving(false);
        }
      },
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    handleSave();
  }

  if (!open) {
    return null;
  }

  const Modal = modalForm === 'sheet' ? Sheet : Dialog;

  return (
    <Modal
      open
      onClose={handleClose}
      title={EDIT_WORK_LABELS.title}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} disabled={saving}>
            {EDIT_WORK_LABELS.cancel}
          </Button>
          <Button variant="primary" onClick={handleSave} busy={saving}>
            {EDIT_WORK_LABELS.save}
          </Button>
        </>
      }
    >
      <form className={styles.form} noValidate onSubmit={handleSubmit}>
        <div className={styles.field}>
          <label htmlFor={titleId} className={styles.label}>
            {EDIT_WORK_LABELS.titleField}
          </label>
          <input
            id={titleId}
            type="text"
            className={titleError ? `${styles.input} ${styles.inputError}` : styles.input}
            value={title}
            disabled={saving}
            aria-invalid={titleError !== null}
            aria-describedby={titleError !== null ? titleErrorId : undefined}
            onChange={(event) => {
              setTitle(event.target.value);
              if (titleError !== null) {
                setTitleError(null);
              }
            }}
          />
          {titleError !== null ? (
            <p id={titleErrorId} role="alert" className={styles.error}>
              {titleError}
            </p>
          ) : null}
        </div>

        <div className={styles.field}>
          <span className={styles.label}>{EDIT_WORK_LABELS.kindField}</span>
          <SegmentedControl
            label={EDIT_WORK_LABELS.kindField}
            options={KIND_OPTIONS}
            value={kind}
            onChange={(nextKind) => {
              if (!saving) {
                setKind(nextKind);
                setKindTouched(true);
              }
            }}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor={descriptionId} className={styles.label}>
            {EDIT_WORK_LABELS.descriptionField}
          </label>
          <textarea
            id={descriptionId}
            rows={4}
            className={styles.textarea}
            value={description}
            disabled={saving}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
      </form>
    </Modal>
  );
}
