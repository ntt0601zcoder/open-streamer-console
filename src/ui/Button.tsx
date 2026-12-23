import type { ButtonHTMLAttributes, MouseEvent, Ref } from 'react';
import { Icon, type IconName } from './icons';

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';

/** Tabler's class for each variant; btn--<variant> stays beside it as the console's hook. */
const VARIANT: Record<Variant, string> = {
  primary: 'btn-primary',
  secondary: '',
  quiet: 'btn-ghost-secondary',
  danger: 'btn-danger',
};

interface BaseProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary: the one main action of a view; danger: removes or ends something; quiet: a low-key action. */
  variant?: Variant;
  icon?: IconName;
  /** Working: the button stays focusable (so focus is not lost) but does nothing. */
  busy?: boolean;
  /** Tabler's small button, for rows and toolbars. */
  size?: 'sm';
  ref?: Ref<HTMLButtonElement>;
}

/** An icon-only button has no text, so it must carry its name in aria-label. */
export type ButtonProps =
  | (BaseProps & { iconOnly?: false })
  | (BaseProps & { iconOnly: true; icon: IconName; 'aria-label': string });

/** A button. type is "button" unless set, so no button submits a form by accident. */
export function Button({
  variant = 'secondary',
  icon,
  busy = false,
  size,
  iconOnly = false,
  type = 'button',
  className,
  children,
  onClick,
  ...rest
}: ButtonProps) {
  const click = (e: MouseEvent<HTMLButtonElement>) => {
    if (busy) {
      e.preventDefault();
      return;
    }
    onClick?.(e);
  };
  const classes = [
    'btn',
    VARIANT[variant],
    `btn--${variant}`,
    size === 'sm' ? 'btn-sm' : '',
    iconOnly ? 'btn-icon' : '',
    className,
  ];
  return (
    <button
      type={type}
      className={classes.filter(Boolean).join(' ')}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={click}
      {...rest}
    >
      {icon !== undefined && <Icon name={icon} />}
      {children}
    </button>
  );
}
