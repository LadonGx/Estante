import { useId, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import type { Work, WorkKind } from '@estante/shared';
import { EDIT_WORK_LABELS, KIND_SINGULAR_LABELS, WORK_LABELS } from '../../constants/labels';
import { workRepo } from '../../data/repos';
import { Button, Dialog, useToast } from '../../ui';
import { SegmentedControl, type SegmentedOption } from '../reader/settings-panel/segmented-control';
import styles from './edit-work-dialog.module.css';

export interface EditWorkDialogProps {
  open: boolean;
  work: Work;
  onClose: () => void;
}

const KIND_OPTIONS: SegmentedOption<WorkKind>[] = [
  { value: 'manga', label: KIND_SINGULAR_LABELS.manga },
  { value: 'comic', label: KIND_SINGULAR_LABELS.comic },
  { value: 'book', label: KIND_SINGULAR_LABELS.book },
  { value: 'document', label: KIND_SINGULAR_LABELS.document },
];

export function EditWorkDialog({ open, work, onClose }: EditWorkDialogProps): ReactElement {
  const toast = useToast();
  const titleId = useId();
  const titleErrorId = useId();
  const descriptionId = useId();

  const nextSessionKey = open ? work.id : null;
  const [sessionKey, setSessionKey] = useState<string | null>(nextSessionKey);
  const [title, setTitle] = useState(work.title);
  const [kind, setKind] = useState<WorkKind>(work.kind);
  const [description, setDescription] = useState(work.description ?? '');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (sessionKey !== nextSessionKey) {
    setSessionKey(nextSessionKey);
    if (open) {
      setTitle(work.title);
      setKind(work.kind);
      setDescription(work.description ?? '');
      setTitleError(null);
      setSaving(false);
    }
  }

  function handleClose(): void {
    if (saving) return;
    onClose();
  }

  async function handleSave(): Promise<void> {
    if (saving) return;

    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      setTitleError(EDIT_WORK_LABELS.titleRequired);
      return;
    }

    const trimmedDescription = description.trim();
    const nextDescription = trimmedDescription.length > 0 ? trimmedDescription : null;

    setSaving(true);
    setTitleError(null);
    try {
      await workRepo.update(work.id, {
        title: trimmedTitle,
        kind,
        description: nextDescription,
      });
      onClose();
    } catch {
      toast.show({ message: WORK_LABELS.actionFailed });
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void handleSave();
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={EDIT_WORK_LABELS.title}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} disabled={saving}>
            {EDIT_WORK_LABELS.cancel}
          </Button>
          <Button variant="primary" onClick={() => void handleSave()} disabled={saving}>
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
    </Dialog>
  );
}
