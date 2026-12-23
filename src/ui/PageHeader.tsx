import type { ReactNode } from 'react';

/**
 * A page's header in Tabler's markup: a pretitle (the section), the page's
 * one h1, anything under it (children), and the page's actions at the end.
 */
export function PageHeader({
  title,
  pretitle,
  actions,
  children,
  titleClassName,
}: {
  title: ReactNode;
  /** The section, or a link back up (Streams, the stream an editor belongs to). */
  pretitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  titleClassName?: string;
}) {
  return (
    <div className="page-header d-print-none">
      <div className="row g-2 align-items-center">
        <div className="col">
          {pretitle !== undefined && <div className="page-pretitle">{pretitle}</div>}
          <h1 className={titleClassName === undefined ? 'page-title' : `page-title ${titleClassName}`}>{title}</h1>
          {children}
        </div>
        {actions !== undefined && (
          <div className="col-12 col-sm-auto ms-sm-auto">
            <div className="btn-list">{actions}</div>
          </div>
        )}
      </div>
    </div>
  );
}
