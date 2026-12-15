import { type Ref, useEffect, useRef } from 'react';
import { Link } from 'wouter';
import { ApiError } from '../../../api/client';
import { Button } from '../../../ui/Button';
import { ErrorBanner } from '../../../ui/ErrorBanner';
import { Icon } from '../../../ui/icons';
import type { EditorModel } from './model';
import { BEHIND_NOTE } from './ReviewStep';

const seg = encodeURIComponent;

function Refusal({ text }: { text: string }) {
  return (
    <div className="alert alert-danger editor-alert" role="alert">
      <Icon name="warn" />
      <span>{text}</span>
    </div>
  );
}

/**
 * The editor's save bar, sticky at the bottom of the column: why a save
 * was refused, the save's error (a 409 config_changed offers Reload from
 * disk), Nothing to save, and Save, Discard changes and Cancel. Its height
 * is kept in --editor-savebar-h, so a focused control is never under it.
 */
export function SaveBar({ model, saveRef }: { model: EditorModel; saveRef?: Ref<HTMLButtonElement> }) {
  const bar = useRef<HTMLDivElement>(null);
  const changed = model.error instanceof ApiError && model.error.code === 'config_changed';
  const isNew = model.mode === 'new';

  useEffect(() => {
    const el = bar.current;
    if (el === null) return;
    const set = () => document.documentElement.style.setProperty('--editor-savebar-h', `${el.offsetHeight + 16}px`);
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty('--editor-savebar-h');
    };
  }, []);

  return (
    <div className="card sticky-bottom editor-savebar" ref={bar}>
      <div className="card-body">
        {model.restored && (
          <p className="text-secondary editor-note">
            Your edits from before you were signed out are back. They are not saved yet.
          </p>
        )}
        {model.behind && (
          <p className="editor-warn">
            <Icon name="warn" size={16} />
            {BEHIND_NOTE}
          </p>
        )}
        {model.refusal !== null && <Refusal text={model.refusal} />}
        {model.taken !== null && (
          <div className="alert alert-danger editor-alert" role="alert">
            <Icon name="warn" />
            <span>
              {model.taken.runtime
                ? `A runtime stream named ${model.taken.name} is running: use Make permanent on it.`
                : `A stream named ${model.taken.name} exists.`}{' '}
              <Link href={`/streams/${seg(model.taken.name)}`}>{`Open ${model.taken.name}`}</Link>
            </span>
          </div>
        )}
        {model.error !== null &&
          model.error !== undefined &&
          (changed ? (
            <div className="alert alert-danger editor-alert" role="alert">
              <Icon name="warn" />
              <span>The config file changed on disk, so the server takes no edit until it is reloaded.</span>
              <Button size="sm" onClick={() => model.editor?.setStep({ kind: 'reload' })}>
                Reload from disk
              </Button>
            </div>
          ) : (
            <ErrorBanner error={model.error} />
          ))}
        <div className="btn-list editor-actions">
          <Button variant="primary" busy={model.busy} onClick={model.save} ref={saveRef}>
            {isNew ? 'Create stream' : 'Save'}
          </Button>
          {model.dirty && (
            <Button variant="quiet" onClick={model.discard}>
              Discard changes
            </Button>
          )}
          <Link href={isNew ? '/streams' : `/streams/${seg(model.name)}`} className="btn btn-ghost-secondary">
            Cancel
          </Link>
          <p className="text-secondary m-0 editor-notice" role="status">
            {model.notice ?? ''}
          </p>
        </div>
      </div>
    </div>
  );
}
