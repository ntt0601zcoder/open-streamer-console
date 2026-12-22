import { Fragment } from 'react';
import { Button } from '../../../ui/Button';
import { Icon } from '../../../ui/icons';
import type { EditorModel } from './model';

/**
 * The note on the settings that the form has no control for, since the
 * server is newer than this console: it names them, says that a save keeps
 * them, and leads to the JSON, where they can be changed. Nothing when the
 * form knows every key.
 */
export function UnknownKeys({ model }: { model: EditorModel }) {
  const keys = model.unknown;
  if (keys.length === 0) return null;
  return (
    <div className="banner editor-unknown" data-tone="info">
      <Icon name="info" />
      <div className="banner-body">
        <p>
          {keys.length === 1
            ? 'This stream has a setting that this console does not know: '
            : 'This stream has settings that this console does not know: '}
          {keys.map((k, i) => (
            <Fragment key={k}>
              {i > 0 && ', '}
              <span className="font-monospace">{k}</span>
            </Fragment>
          ))}
          {keys.length === 1
            ? '. The form keeps it as it is, and a save sends it back.'
            : '. The form keeps them as they are, and a save sends them back.'}
        </p>
      </div>
      <Button onClick={model.toJson}>{keys.length === 1 ? 'Edit it as JSON' : 'Edit them as JSON'}</Button>
    </div>
  );
}
