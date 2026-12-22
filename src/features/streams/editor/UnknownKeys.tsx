import { Fragment } from 'react';
import { Button } from '../../../ui/Button';
import { Icon } from '../../../ui/icons';
import type { EditorModel } from './model';

const Keys = ({ keys }: { keys: readonly string[] }) =>
  keys.map((k, i) => (
    <Fragment key={k}>
      {i > 0 && ', '}
      <span className="font-monospace">{k}</span>
    </Fragment>
  ));

/**
 * The note on the settings that the form has no control for, since the
 * server is newer than this console: it names the stream's own, says that a
 * save keeps them, and leads to the JSON, where they can be changed; and
 * those of its template, which the stream does not hold. Nothing when the
 * form knows every key.
 */
export function UnknownKeys({ model }: { model: EditorModel }) {
  const { unknown: own, unknownInherited: given } = model;
  if (own.length === 0 && given.length === 0) return null;
  return (
    <div className="banner editor-unknown" data-tone="info">
      <Icon name="info" />
      <div className="banner-body">
        {own.length > 0 && (
          <p>
            {own.length === 1
              ? 'This stream has a setting that this console does not know: '
              : 'This stream has settings that this console does not know: '}
            <Keys keys={own} />
            {own.length === 1
              ? '. The form keeps it as it is, and a save sends it back.'
              : '. The form keeps them as they are, and a save sends them back.'}
          </p>
        )}
        {given.length > 0 && (
          <p>
            {given.length === 1
              ? 'The template gives this stream a setting that this console does not know: '
              : 'The template gives this stream settings that this console does not know: '}
            <Keys keys={given} />
            {given.length === 1
              ? '. It stays in the template, and is copied here if you edit the block it is in.'
              : '. They stay in the template, and are copied here if you edit the block they are in.'}
          </p>
        )}
      </div>
      {own.length > 0 && (
        <Button onClick={model.toJson}>{own.length === 1 ? 'Edit it as JSON' : 'Edit them as JSON'}</Button>
      )}
    </div>
  );
}
