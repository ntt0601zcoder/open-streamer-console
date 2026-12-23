import { Fragment, type ReactNode } from 'react';
import { Icon } from '../../../ui/icons';

const Keys = ({ keys }: { keys: readonly string[] }) =>
  keys.map((k, i) => (
    <Fragment key={k}>
      {i > 0 && ', '}
      <span className="font-monospace">{k}</span>
    </Fragment>
  ));

/**
 * The note on the settings that a form has no control for, since the
 * server is newer than this console: it names the stream's or policy's own
 * (keys) and says that a save keeps them, with children, which leads to
 * where they can be changed; and those of a stream's template (given), which
 * the stream does not hold. Nothing when the form knows every key.
 */
export function UnknownKeys({
  of,
  keys,
  given = [],
  children,
}: {
  of: 'stream' | 'policy';
  keys: readonly string[];
  given?: readonly string[];
  children: ReactNode;
}) {
  if (keys.length === 0 && given.length === 0) return null;
  return (
    <div className="banner editor-unknown" data-tone="info">
      <Icon name="info" />
      <div className="banner-body">
        {keys.length > 0 && (
          <p>
            {`This ${of} has ${keys.length === 1 ? 'a setting' : 'settings'} that this console does not know: `}
            <Keys keys={keys} />
            {keys.length === 1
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
      {keys.length > 0 && children}
    </div>
  );
}
