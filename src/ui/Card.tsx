import { type ReactNode, type Ref, useId } from 'react';

/**
 * A Tabler card. A titled card is a region named by its title, so a screen
 * reader can jump between a page's cards. flush leaves out .card-body, for
 * a card-table table or tabs that run to the card's edges. focusableTitle
 * lets a jump focus the title (tabIndex -1), and titleRef reaches it.
 * footer goes in .card-footer, under the body.
 */
export function Card({
  title,
  subtitle,
  actions,
  level = 2,
  flush = false,
  className,
  id,
  titleRef,
  focusableTitle = false,
  footer,
  children,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  level?: 2 | 3;
  flush?: boolean;
  className?: string;
  id?: string;
  titleRef?: Ref<HTMLHeadingElement>;
  focusableTitle?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const H = level === 3 ? 'h3' : 'h2';
  const head = title !== undefined || subtitle !== undefined || actions !== undefined;
  return (
    <section
      id={id}
      className={className === undefined ? 'card' : `card ${className}`}
      aria-labelledby={title === undefined ? undefined : titleId}
    >
      {head && (
        <div className="card-header">
          <div>
            {title !== undefined && (
              <H id={titleId} className="card-title" ref={titleRef} tabIndex={focusableTitle ? -1 : undefined}>
                {title}
              </H>
            )}
            {subtitle !== undefined && <div className="card-subtitle">{subtitle}</div>}
          </div>
          {actions !== undefined && <div className="card-actions">{actions}</div>}
        </div>
      )}
      {flush ? children : <div className="card-body">{children}</div>}
      {footer !== undefined && <div className="card-footer">{footer}</div>}
    </section>
  );
}
