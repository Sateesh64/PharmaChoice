import { Link, NavLink, Outlet } from 'react-router-dom';
import { Brand } from '../components/common/Brand';
import { Icon, type IconName } from '../components/common/Icon';
import { SignOutButton } from '../components/common/SignOutButton';
import { NotificationBell } from '../components/notifications/NotificationBell';

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  /** Active only on this exact address, not on the pages below it. */
  isExact?: boolean;
}

/**
 * For customers and riders, who mostly use a phone: the menu sits at the bottom, within reach of a thumb.
 * On a computer the same menu stands in the header. A page with `data-wide` on it gets the whole width there.
 */
export function PhoneLayout({ area, items }: { area: string; items: NavItem[] }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="z-20 bg-deep text-white lg:sticky lg:top-0">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-2 max-[22.5rem]:gap-1 max-[22.5rem]:px-3 lg:gap-6 lg:px-6">
          <Link to={items[0]!.to} aria-label={`PharmaChoice, ${area.toLowerCase()} home`} className="flex min-h-11 items-center rounded-lg">
            <Brand />
          </Link>
          <nav
            aria-label={`${area} menu`}
            className="flex max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-20 max-lg:border-t max-lg:border-line max-lg:bg-white max-lg:pb-[env(safe-area-inset-bottom)] max-lg:shadow-raised lg:gap-1"
          >
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.isExact ?? false}
                className={({ isActive }) =>
                  `flex items-center justify-center font-semibold max-lg:min-h-15 max-lg:min-w-0 max-lg:flex-1 max-lg:flex-col max-lg:gap-0.5 max-lg:text-xs lg:min-h-11 lg:gap-2 lg:rounded-lg lg:px-3.5 ${
                    isActive ? 'max-lg:text-brand lg:bg-white lg:text-deep' : 'max-lg:text-muted lg:text-white lg:hover:bg-white/10'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className={`flex items-center justify-center max-lg:h-7 max-lg:w-13 max-lg:rounded-full ${isActive ? 'max-lg:bg-brand-soft' : ''}`}>
                      <Icon name={item.icon} />
                    </span>
                    {item.label}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1 text-sm">
            <span className="mr-1 rounded-full bg-white/12 px-3 py-1 font-semibold max-sm:sr-only">{area}</span>
            <NotificationBell />
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 pt-5 pb-24 has-data-wide:max-w-6xl lg:gap-5 lg:px-6 lg:py-8">
        <Outlet />
      </main>
    </div>
  );
}
