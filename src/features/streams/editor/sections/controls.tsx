import { type ReactNode, useId } from 'react';
import { redactText } from '../../../../lib/redact';
import { Card } from '../../../../ui/Card';
import { Field } from '../../../../ui/Field';
import { Icon } from '../../../../ui/icons';
import { SECTIONS, type SectionId } from '../../config/sections';
import type { EditorModel } from '../model';

/** The model's error at key, as the page shows it. */
export const errAt = (m: EditorModel, key: string): string | undefined =>
  m.errors[key] === undefined ? undefined : redactText(m.errors[key]);

/** A text control: text as typed, mono for names and URLs, numeric keyboards for numbers, dir auto for people's own words. */
export function TextField({
  label,
  hint,
  error,
  ekey,
  value,
  onChange,
  mono = false,
  numeric = false,
  decimal = false,
  dir,
  className,
  list,
  placeholder,
  describedBy,
  onFocused,
  disabled = false,
  unit,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  ekey: string;
  value: string;
  onChange(v: string): void;
  mono?: boolean;
  numeric?: boolean;
  /** A number that may hold a fraction. */
  decimal?: boolean;
  dir?: 'auto';
  className?: string;
  list?: string;
  placeholder?: string;
  /** The id of a hint this control shares with another. */
  describedBy?: string;
  /** Told when the control takes the focus (true) and when it loses it (false). */
  onFocused?(on: boolean): void;
  disabled?: boolean;
  /** The value's unit, shown after the control and read with it: ['s', 'seconds']. */
  unit?: readonly [short: string, spoken: string];
}) {
  const unitId = useId();
  return (
    <Field label={label} hint={hint} {...(error === undefined ? {} : { error })}>
      {(p) => {
        const input = (
          <input
            {...p}
            aria-describedby={
              [unit === undefined ? '' : unitId, p['aria-describedby'], describedBy].filter(Boolean).join(' ') ||
              undefined
            }
            type="text"
            className={['input', mono ? 'input--mono' : '', className ?? ''].filter(Boolean).join(' ')}
            data-ekey={ekey}
            autoComplete="off"
            spellCheck={false}
            inputMode={numeric ? 'numeric' : decimal ? 'decimal' : undefined}
            dir={dir}
            list={list}
            placeholder={placeholder}
            disabled={disabled}
            onFocus={() => onFocused?.(true)}
            onBlur={() => onFocused?.(false)}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        );
        if (unit === undefined) return input;
        return (
          <div className="input-unit">
            {input}
            <span aria-hidden="true">{unit[0]}</span>
            <span className="visually-hidden" id={unitId}>
              {unit[1]}
            </span>
          </div>
        );
      }}
    </Field>
  );
}

/** A text of several lines, as typed, in its own direction. */
export function TextAreaField({
  label,
  hint,
  error,
  ekey,
  value,
  onChange,
  rows = 4,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  ekey: string;
  value: string;
  onChange(v: string): void;
  rows?: number;
}) {
  return (
    <Field label={label} hint={hint} {...(error === undefined ? {} : { error })}>
      {(p) => (
        <textarea
          {...p}
          className="input editor-text"
          data-ekey={ekey}
          dir="auto"
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/** A Tabler form-switch with Field's hint and error, described and marked the same way. */
export function SwitchField({
  label,
  hint,
  error,
  ekey,
  checked,
  onChange,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  ekey: string;
  checked: boolean;
  onChange(v: boolean): void;
  children?: ReactNode;
}) {
  const id = useId();
  const described = [hint !== undefined ? `${id}-hint` : null, error !== undefined ? `${id}-err` : null]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="field editor-switch" data-invalid={error !== undefined || undefined}>
      <label className="form-check form-switch m-0" htmlFor={id}>
        <input
          id={id}
          className="form-check-input"
          type="checkbox"
          data-ekey={ekey}
          checked={checked}
          aria-describedby={described === '' ? undefined : described}
          aria-invalid={error === undefined ? undefined : true}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="form-check-label">{label}</span>
      </label>
      {hint !== undefined && (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p className="field-error" id={`${id}-err`}>
          <Icon name="warn" size={14} />
          {error}
        </p>
      )}
      {children}
    </div>
  );
}

/** An error on a whole unit or list, under its controls. */
export function GroupError({ text, ekey }: { text: string | undefined; ekey?: string }) {
  if (text === undefined) return null;
  return (
    <p className="field-error" data-ekey-note={ekey}>
      <Icon name="warn" size={14} />
      {text}
    </p>
  );
}

/** A warning from the last Save, under its control: words and an icon, never an error. */
export function WarnNote({ text }: { text: string | undefined }) {
  if (text === undefined) return null;
  return (
    <p className="editor-warn m-0">
      <Icon name="warn" size={14} />
      {text}
    </p>
  );
}

/** An editor section's card: its title focusable for a jump, its unit marks as the subtitle. */
export function SectionCard({ id, head, children }: { id: SectionId; head?: ReactNode; children: ReactNode }) {
  const title = SECTIONS.find((s) => s.id === id)?.title ?? id;
  return (
    <Card id={`sec-${id}`} title={title} subtitle={head} focusableTitle className="editor-card" level={2}>
      {children}
    </Card>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

/**
 * The options with value added as "{value} (as stored)" when the list
 * lacks it: a value from the JSON, a template or a migration stays
 * selected, and is saved as it is.
 */
export function withStored(options: readonly SelectOption[], value: string, word = 'as stored'): SelectOption[] {
  if (value === '' || options.some((o) => o.value === value)) return [...options];
  return [...options, { value, label: `${value} (${word})` }];
}

/** A Tabler select with Field's label, hint and error. */
export function SelectField({
  label,
  hint,
  error,
  ekey,
  value,
  options,
  onChange,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  ekey?: string;
  value: string;
  options: readonly SelectOption[];
  onChange(v: string): void;
  className?: string;
}) {
  return (
    <Field label={label} hint={hint} {...(error === undefined ? {} : { error })}>
      {(p) => (
        <select
          {...p}
          className={['form-select', className ?? ''].filter(Boolean).join(' ')}
          data-ekey={ekey}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** An error on a whole card (the server's edit-time check of the transcoder), at its top: redacted, with its icon. */
export function CardAlert({ text }: { text: string | undefined }) {
  if (text === undefined) return null;
  return (
    <div className="alert alert-danger editor-alert editor-card-alert m-0" role="alert">
      <Icon name="warn" size={16} />
      <span>{text}</span>
    </div>
  );
}
