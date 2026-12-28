import { Modal, ModalBody, ModalButton, ModalFooter, ModalHeader } from 'baseui/modal';

import { Problem } from './layout';

import type { FormEvent, ReactNode } from 'react';

/** A dialog holding one form: fields, the problem if saving failed, Cancel and submit. */
export function FormDialog(props: {
  title: string;
  submitLabel: string;
  isSaving: boolean;
  error: unknown;
  canSubmit?: boolean;
  /** Room for pictures beside each other. */
  isWide?: boolean;
  /** Returns to the step before, when the form has several. */
  onBack?: () => void;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (props.canSubmit !== false && !props.isSaving) props.onSubmit();
  };
  return (
    <Modal
      isOpen
      onClose={props.onClose}
      closeable={!props.isSaving}
      autoFocus
      overrides={props.isWide ? { Dialog: { style: { width: 'min(1120px, 94vw)' } } } : undefined}
    >
      <form onSubmit={handleSubmit} noValidate>
        <ModalHeader>{props.title}</ModalHeader>
        <ModalBody>
          {props.children}
          {props.error ? <Problem error={props.error} /> : null}
        </ModalBody>
        <ModalFooter>
          {props.onBack && (
            <ModalButton
              type="button"
              kind="tertiary"
              disabled={props.isSaving}
              onClick={props.onBack}
            >
              Back
            </ModalButton>
          )}
          <ModalButton type="button" kind="tertiary" onClick={props.onClose}>
            Cancel
          </ModalButton>
          <ModalButton
            type="submit"
            isLoading={props.isSaving}
            disabled={props.canSubmit === false}
          >
            {props.submitLabel}
          </ModalButton>
        </ModalFooter>
      </form>
    </Modal>
  );
}
