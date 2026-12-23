import type { ReactNode } from 'react';
import { Icon, type IconName } from './icons';

/** What a view shows when it has nothing yet: what is missing, and the way forward (Tabler's .empty). */
export function EmptyState({
  title,
  children,
  action,
  icon,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  icon?: IconName;
}) {
  return (
    <div className="empty">
      {icon !== undefined && (
        <div className="empty-icon">
          <Icon name={icon} />
        </div>
      )}
      <h2 className="empty-title">{title}</h2>
      {children !== undefined && <p className="empty-subtitle">{children}</p>}
      {action !== undefined && <div className="empty-action">{action}</div>}
    </div>
  );
}
