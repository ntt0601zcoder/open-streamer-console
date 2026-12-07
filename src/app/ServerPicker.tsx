import { type Ref, useId } from 'react';
import type { ServerChoice } from '../api/session';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { addressOf } from './Slate';
import type { Servers } from './useServers';

/**
 * The server picker (R-CN6): a native select, so it scales to 32 listed
 * servers and works the same with a keyboard, a screen reader and iOS.
 *
 * - "This server (host)" or the listed names come first;
 * - then the recently typed addresses (at most 5, each removable with
 *   Forget this address while it is picked);
 * - then "Other address…", which opens an address field.
 *
 * It is controlled: the login page owns the pick and the typed text.
 */
export const OTHER = 'other';

/** The option value of a listed server or "This server". */
export const choiceValue = (url: string) => `c:${url}`;
/** The option value of a recently typed address. */
export const recentValue = (url: string) => `r:${url}`;

export const OTHER_LABEL = 'Other address…';
export const ADDRESS_HINT = 'host:port, for example 10.0.0.5:8081. Put https:// in front for an encrypted server.';

/** parseAddress's rule as a sentence for the field. */
export function addressMessage(error: string): string {
  return `${error.charAt(0).toUpperCase()}${error.slice(1)}.`;
}

/** An option's text: "This server (host)", the listed name, or the address. */
export function optionLabel(c: ServerChoice): string {
  if (c.kind === 'this') return `This server (${location.host})`;
  if (c.kind === 'listed' && c.name !== null) return c.name;
  return addressOf(c.url);
}

/** The recent addresses the picker offers: those not already a choice. */
export function recentOffered(servers: Servers, recent: readonly string[]): string[] {
  const listed = new Set(servers.choices.map((c) => c.url));
  return recent.filter((r) => !listed.has(r));
}

export interface ServerPickerProps {
  servers: Servers;
  recent: readonly string[];
  /** The picked option's value, or null while the list loads. */
  value: string | null;
  onChange(value: string): void;
  typed: string;
  onTyped(text: string): void;
  onForget(url: string): void;
  /** The typed address's error (parseAddress's rule), shown under the field. */
  addressError?: string | undefined;
  disabled?: boolean;
  selectRef?: Ref<HTMLSelectElement>;
  addressRef?: Ref<HTMLInputElement>;
}

export function ServerPicker({
  servers,
  recent,
  value,
  onChange,
  typed,
  onTyped,
  onForget,
  addressError,
  disabled = false,
  selectRef,
  addressRef,
}: ServerPickerProps) {
  const id = useId();
  const noticeId = `${id}-notice`;
  const addrId = `${id}-address`;
  const offered = recentOffered(servers, recent);
  const pickedRecent = value?.startsWith('r:') ? value.slice(2) : null;

  return (
    <div className="picker">
      <div className="field">
        <label className="field-label" htmlFor={id}>
          Server
        </label>
        <div className="picker-row">
          <select
            ref={selectRef}
            id={id}
            className="input"
            value={value ?? ''}
            disabled={disabled}
            aria-describedby={servers.notice === null ? undefined : noticeId}
            onChange={(e) => onChange(e.target.value)}
          >
            {value === null ? (
              <option value="">Loading the server list…</option>
            ) : (
              <>
                {servers.choices.map((c) => (
                  <option key={c.url} value={choiceValue(c.url)}>
                    {optionLabel(c)}
                  </option>
                ))}
                {offered.length > 0 && (
                  <optgroup label="Recently typed">
                    {offered.map((r) => (
                      <option key={r} value={recentValue(r)}>
                        {addressOf(r)}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value={OTHER}>{OTHER_LABEL}</option>
              </>
            )}
          </select>
          {pickedRecent !== null && (
            <Button variant="quiet" icon="close" disabled={disabled} onClick={() => onForget(pickedRecent)}>
              Forget this address
            </Button>
          )}
        </div>
        {servers.notice !== null && (
          <p className="picker-notice" id={noticeId}>
            <Icon name="info" size={16} />
            <span>{servers.notice}</span>
          </p>
        )}
      </div>
      {value === OTHER && (
        <div className="field" data-invalid={addressError !== undefined || undefined}>
          <label className="field-label" htmlFor={addrId}>
            Address
          </label>
          <input
            ref={addressRef}
            id={addrId}
            className="input input--mono"
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={typed}
            readOnly={disabled}
            aria-invalid={addressError !== undefined || undefined}
            aria-describedby={`${addrId}-hint${addressError === undefined ? '' : ` ${addrId}-err`}`}
            onChange={(e) => onTyped(e.target.value)}
          />
          <p className="field-hint" id={`${addrId}-hint`}>
            {ADDRESS_HINT}
          </p>
          {addressError !== undefined && (
            <p className="field-error" id={`${addrId}-err`} role="alert">
              <Icon name="warn" size={14} />
              {addressError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
