import { type FormEvent, useId, useRef, useState } from 'react';
import type { Role } from '../../api/session';
import { canHash, HashError, hashPassword, NO_SECURE_CONTEXT, passwordBytes, TOO_SHORT } from '../../lib/pbkdf2';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/icons';
import { TableScroll } from '../../ui/TableScroll';
import { useAnnounce } from '../../ui/Toasts';
import { validName } from '../streams/actions';
import { insertUser, type OutlineItem, replaceHash } from './outline';

/** The server's users[].name rule (config.userNameRE). */
const USER_NAME = /^[a-z0-9][a-z0-9._-]{0,31}$/;

const ROLES: readonly { value: Role; label: string; hint: string }[] = [
  { value: 'viewer', label: 'Viewer', hint: 'reads everything, changes nothing' },
  { value: 'editor', label: 'Editor', hint: 'reads, writes, kicks sessions and mints tokens' },
  { value: 'token', label: 'Token', hint: 'mints play tokens and nothing else' },
];

/** A role that can mint, so a streams list means something for it. */
const mints = (role: string | undefined) => role === 'editor' || role === 'token';

function mintsFor(u: OutlineItem): string {
  const s = u.meta?.streams;
  if (!mints(u.meta?.role)) return '—';
  if (s === null || s === undefined) return 'Any stream';
  return s.length === 0 ? '—' : s.join(', ');
}

/**
 * The config's users (R-CN13), read from the text's syntax tree. Add user
 * and Change password hash in this page (PBKDF2, lib/pbkdf2) and write only
 * the hash into the draft; the password never leaves its dialog, and the
 * dialog's state goes when it closes. Without crypto.subtle (plain HTTP to a
 * LAN address, P-9) both are off, with the CLI as the way.
 */
export function UsersPanel({
  text,
  users,
  onChange,
  onJump,
}: {
  text: string;
  users: OutlineItem[];
  onChange(text: string): void;
  onJump(from: number): void;
}) {
  const [dialog, setDialog] = useState<{ kind: 'add' } | { kind: 'password'; user: string } | null>(null);
  const announce = useAnnounce();
  const secure = canHash();
  const noteId = useId();
  const off = secure ? {} : { disabled: true, 'aria-describedby': noteId };

  return (
    <div className="cfg-users">
      {!secure && (
        <div className="alert banner" data-tone="warn" id={noteId}>
          <Icon name="warn" />
          <p>{NO_SECURE_CONTEXT}</p>
        </div>
      )}
      <div className="cfg-users-actions">
        <Button size="sm" icon="plus" onClick={() => setDialog({ kind: 'add' })} {...off}>
          Add user
        </Button>
      </div>
      {users.length === 0 ? (
        <p className="page-note">No users in the config text.</p>
      ) : (
        <TableScroll label="Users">
          <table className="table table-sm table-vcenter cfg-user-table">
            <caption className="visually-hidden">Users</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">Mints for</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={`${u.label}@${u.from}`}>
                  <th scope="row">
                    <Button size="sm" variant="quiet" className="cfg-jump" onClick={() => onJump(u.from)}>
                      <span className="mono">{u.label}</span>
                      <span className="visually-hidden"> (go to it in the text)</span>
                    </Button>
                  </th>
                  <td>{u.meta?.role ?? '—'}</td>
                  <td className="mono">{mintsFor(u)}</td>
                  <td>
                    <Button
                      size="sm"
                      variant="quiet"
                      aria-label={`Change password of ${u.label}`}
                      onClick={() => setDialog({ kind: 'password', user: u.label })}
                      {...off}
                    >
                      Change password
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      <p className="page-note">Changes here go into the text. Save, then apply, to send them to the server.</p>
      {dialog?.kind === 'add' && (
        <AddUserDialog
          taken={users.map((u) => u.label)}
          onClose={() => setDialog(null)}
          onDone={(name, hash, role, streams) => {
            onChange(insertUser(text, { name, role, hash, ...(streams.length > 0 ? { streams } : {}) }));
            setDialog(null);
            announce(`Added ${name} to the text. Save and apply to send it to the server.`);
          }}
        />
      )}
      {dialog?.kind === 'password' && (
        <PasswordDialog
          user={dialog.user}
          onClose={() => setDialog(null)}
          onDone={(hash) => {
            onChange(replaceHash(text, dialog.user, hash));
            setDialog(null);
            announce(`Changed the password of ${dialog.user} in the text. Save and apply to send it to the server.`);
          }}
        />
      )}
    </div>
  );
}

type PasswordProblem = { field: 'pw' | 'again'; text: string } | undefined;

/** The two password fields' problem, or undefined when they are good. */
function passwordError(pw: string, again: string): PasswordProblem {
  if (passwordBytes(pw) < 12) return { field: 'pw', text: TOO_SHORT };
  if (pw !== again) return { field: 'again', text: "The two passwords don't match." };
  return undefined;
}

/** Turns a hashing failure into the dialog's error text; never the password. */
function hashFailure(err: unknown): string {
  return err instanceof HashError ? err.message : 'The password could not be hashed.';
}

/**
 * The password and its repeat as uncontrolled inputs: React never holds
 * the text, so it is never mirrored into a value attribute of the markup.
 * It is read from the inputs at submit, and the inputs are emptied once it
 * is hashed or refused.
 */
function usePasswords() {
  const pw = useRef<HTMLInputElement>(null);
  const again = useRef<HTMLInputElement>(null);
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<PasswordProblem>(undefined);
  const judge = () => passwordError(pw.current?.value ?? '', again.current?.value ?? '');
  return {
    pw,
    again,
    problem: tried ? problem : undefined,
    /** After a first submit, the problem follows typing. */
    onInput: () => {
      if (tried) setProblem(judge());
    },
    /** Marks the fields tried; the password when it is good, else null. */
    take(): string | null {
      setTried(true);
      const p = judge();
      setProblem(p);
      return p === undefined ? (pw.current?.value ?? '') : null;
    },
    clear() {
      for (const r of [pw, again]) if (r.current !== null) r.current.value = '';
    },
  };
}

function PasswordFields({ fields }: { fields: ReturnType<typeof usePasswords> }) {
  const { problem } = fields;
  return (
    <>
      <Field label="Password" hint="At least 12 bytes." {...(problem?.field === 'pw' ? { error: problem.text } : {})}>
        {(p) => (
          <input
            {...p}
            ref={fields.pw}
            className="input"
            type="password"
            autoComplete="new-password"
            onInput={fields.onInput}
          />
        )}
      </Field>
      <Field label="Repeat the password" {...(problem?.field === 'again' ? { error: problem.text } : {})}>
        {(p) => (
          <input
            {...p}
            ref={fields.again}
            className="input"
            type="password"
            autoComplete="new-password"
            onInput={fields.onInput}
          />
        )}
      </Field>
    </>
  );
}

function parseStreams(s: string): string[] {
  return s
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter((x) => x !== '');
}

function AddUserDialog({
  taken,
  onClose,
  onDone,
}: {
  taken: string[];
  onClose(): void;
  onDone(name: string, hash: string, role: Role, streams: string[]): void;
}) {
  const formId = useId();
  const roleName = useId();
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [streams, setStreams] = useState('');
  const fields = usePasswords();
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const list = mints(role) ? parseStreams(streams) : [];
  const nameError = !USER_NAME.test(name)
    ? 'A user name is 1 to 32 of a-z, 0-9, dot, underscore and hyphen, starting with a letter or digit.'
    : taken.includes(name)
      ? `A user named ${name} exists.`
      : undefined;
  // spec.ValidName (Task 13's validName) for each users[].streams entry; its pattern also keeps
  // what insertUser writes plain YAML.
  const bad = list.find((s) => !validName(s));
  const twice = list.find((s, i) => list.indexOf(s) !== i);
  const streamsError =
    bad !== undefined ? `${bad} is not a stream name.` : twice !== undefined ? `${twice} is listed twice.` : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setTried(true);
    const pw = fields.take();
    if (nameError !== undefined || streamsError !== undefined || pw === null) return;
    setBusy(true);
    setFailed(null);
    try {
      const hash = await hashPassword(pw);
      fields.clear();
      onDone(name, hash, role, list);
    } catch (err) {
      fields.clear();
      setFailed(hashFailure(err));
      setBusy(false);
    }
  };

  const show = (err: string | undefined) => (tried && err !== undefined ? { error: err } : {});

  return (
    <Dialog
      open
      title="Add user"
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={busy}>
            {busy ? 'Hashing…' : 'Add user'}
          </Button>
        </>
      }
    >
      <form id={formId} className="cfg-form" onSubmit={submit} noValidate>
        <Field label="User name" {...show(nameError)}>
          {(p) => (
            <input
              {...p}
              className="input input--mono"
              autoComplete="off"
              spellCheck={false}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <fieldset className="cfg-fieldset">
          <legend className="field-label">Role</legend>
          <div className="radios radios--stack">
            {ROLES.map((r) => (
              <label key={r.value} className="radio">
                <input
                  type="radio"
                  name={roleName}
                  value={r.value}
                  checked={role === r.value}
                  onChange={() => setRole(r.value)}
                />
                <span>
                  {r.label}: <span className="page-note">{r.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {mints(role) && (
          <Field
            label="Streams it may mint for"
            hint="Stream names, separated by commas or spaces. Leave empty for any stream."
            {...show(streamsError)}
          >
            {(p) => (
              <input
                {...p}
                className="input input--mono"
                autoComplete="off"
                spellCheck={false}
                value={streams}
                onChange={(e) => setStreams(e.target.value)}
              />
            )}
          </Field>
        )}
        <PasswordFields fields={fields} />
        <p className="page-note">The password is hashed in this page. Only the hash goes into the text.</p>
        {failed !== null && (
          <p className="field-error" role="alert">
            {failed}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function PasswordDialog({ user, onClose, onDone }: { user: string; onClose(): void; onDone(hash: string): void }) {
  const formId = useId();
  const fields = usePasswords();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const pw = fields.take();
    if (pw === null) return;
    setBusy(true);
    setFailed(null);
    try {
      const hash = await hashPassword(pw);
      fields.clear();
      onDone(hash);
    } catch (err) {
      fields.clear();
      setFailed(hashFailure(err));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title={`Change password of ${user}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={busy}>
            {busy ? 'Hashing…' : 'Change password'}
          </Button>
        </>
      }
    >
      <form id={formId} className="cfg-form" onSubmit={submit} noValidate>
        <PasswordFields fields={fields} />
        <p className="page-note">The password is hashed in this page. Only the hash goes into the text.</p>
        {failed !== null && (
          <p className="field-error" role="alert">
            {failed}
          </p>
        )}
      </form>
    </Dialog>
  );
}
