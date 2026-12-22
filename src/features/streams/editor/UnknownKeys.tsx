import { Fragment, type ReactNode } from 'react';
import { Icon } from '../../../ui/icons';

/**
 * The note on the settings that a form has no control for, since the
 * server is newer than this console: it names them (keys) and says that a
 * save of the stream or policy (of) keeps them. children leads to where they
 * can be changed. Nothing when the form knows every key.
 */
export function UnknownKeys({
  of,
  keys,
  children,
}: {
  of: 'stream' | 'policy';
  keys: readonly string[];
  children: ReactNode;
}) {
  if (keys.length === 0) return null;
  const one = keys.length === 1;
  return (
    <div className="banner editor-unknown" data-tone="info">
      <Icon name="info" />
      <div className="banner-body">
        <p>
          {`This ${of} has ${one ? 'a setting' : 'settings'} that this console does not know: `}
          {keys.map((k, i) => (
            <Fragment key={k}>
              {i > 0 && ', '}
              <span className="font-monospace">{k}</span>
            </Fragment>
          ))}
          {one
            ? '. The form keeps it as it is, and a save sends it back.'
            : '. The form keeps them as they are, and a save sends them back.'}
        </p>
      </div>
      {children}
    </div>
  );
}
