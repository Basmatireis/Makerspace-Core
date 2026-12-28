import { useEffect, useRef } from 'react';
import { InlineNotification } from '@carbon/react';
import {
  Asleep,
  ChevronDown,
  Light,
  Logout,
  Notification,
  Password,
  User,
  WarningAltFilled,
} from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import { useCurrentUser, useLogout } from '../features/auth/auth';
import { PersonAvatar } from '../features/users/PersonAvatar';
import { setColorScheme, useColorScheme } from './colorScheme';
import { WarningNote } from './components/WarningNote';

type Props = {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  /** Off while the consent question takes the place of the application. */
  links: boolean;
};

/** The signed-in person's menu: as tall as its content, it opens below their name. */
export function AccountMenu({ open, onToggle, onClose, links }: Props) {
  const { person, session, laborordnungStatus } = useCurrentUser();
  const logout = useLogout();
  const dark = useColorScheme() === 'dark';
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const name = `${person.firstName} ${person.lastName}`;
  // The same things as under "Missing" in the own profile.
  const missing = [
    person.profileImageRequired && !person.profileImage && 'Picture missing',
    laborordnungStatus.actionRequired && 'Lab Rules not confirmed',
  ].filter((hint) => hint !== false);
  const hint = missing.length > 1 ? `${missing.length} things missing` : missing[0];

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      onClose();
      button.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, onClose]);

  return (
    <div className="account-menu" ref={box}>
      <button
        ref={button}
        type="button"
        className="account-menu__button"
        data-guide="header-profile"
        aria-label={`${open ? 'Close' : 'Open'} profile menu for ${name}${links && hint ? `, ${hint}` : ''}`}
        aria-expanded={open}
        aria-controls="account-menu"
        onClick={onToggle}
      >
        <span className="account-menu__picture">
          <PersonAvatar
            firstName={person.firstName}
            lastName={person.lastName}
            profileImage={person.profileImage}
            size="sm"
            decorative
          />
          {links && hint && <WarningAltFilled className="warning-icon" aria-hidden="true" />}
        </span>
        <span className="account-menu__name">{name}</span>
        <ChevronDown aria-hidden="true" className="account-menu__chevron" />
      </button>
      {open && (
        <div id="account-menu" className="account-menu__panel">
          {links && (
            <nav aria-label="Your account">
              <Link className="account-menu__item" to="/profile" onClick={onClose}>
                <User size={20} />
                Profile
                {hint && <WarningNote>{hint}</WarningNote>}
              </Link>
              <Link className="account-menu__item" to="/profile?tab=security" onClick={onClose}>
                <Password size={20} />
                Sign-in & security
              </Link>
              <Link className="account-menu__item" to="/profile?tab=notifications" onClick={onClose}>
                <Notification size={20} />
                Notifications
              </Link>
            </nav>
          )}
          <button type="button" className="account-menu__item" onClick={() => setColorScheme(dark ? 'light' : 'dark')}>
            {dark ? <Light size={20} /> : <Asleep size={20} />}
            {dark ? 'Light mode' : 'Dark mode'}
          </button>
          <button
            type="button"
            className="account-menu__item"
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
          >
            <Logout size={20} />
            {logout.isPending
              ? 'Signing out…'
              : session.postSessionDestination === 'visitor_terminal'
                ? 'Return to public kiosk'
                : 'Sign out'}
          </button>
          {logout.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Sign out failed"
              subtitle="Sign-out could not be confirmed. Check the connection and try again."
            />
          )}
        </div>
      )}
    </div>
  );
}
