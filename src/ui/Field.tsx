import { type ReactNode, useId } from 'react';
import { Icon } from './icons';

/** What Field hands its control: spread these on the input. */
export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
}

/**
 * A labelled form control with an optional hint and error. The hint and
 * the error describe the control; an error also marks it invalid.
 */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  children(p: FieldControlProps): ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const described = [hint !== undefined ? hintId : null, error !== undefined ? errId : null].filter(Boolean).join(' ');
  const props: FieldControlProps = { id };
  if (described !== '') props['aria-describedby'] = described;
  if (error !== undefined) props['aria-invalid'] = true;
  return (
    <div className="field" data-invalid={error !== undefined || undefined}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {children(props)}
      {hint !== undefined && (
        <p className="field-hint" id={hintId}>
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p className="field-error" id={errId}>
          <Icon name="warn" size={14} />
          {error}
        </p>
      )}
    </div>
  );
}
