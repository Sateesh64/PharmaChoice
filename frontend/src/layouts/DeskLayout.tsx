import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Brand } from '../components/common/Brand';
import { Icon } from '../components/common/Icon';
import { SignOutButton } from '../components/common/SignOutButton';
import { NotificationBell } from '../components/notifications/NotificationBell';
import type { NavItem } from './PhoneLayout';

interface DeskLayoutProps {
  area: string;
  /** The heading of each part of the menu. An empty one shows no heading. */
  groups: Record<string, NavItem[]>;
}

/** For pharmacies and administrators, who work at a desk: a side menu. On a small screen it opens with a button. */
export function DeskLayout({ area, groups }: DeskLayoutProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="flex min-h-dvh flex-col md:flex-row md:items-start">
      <header className="flex flex-col gap-3 bg-deep p-3 text-white md:sticky md:top-0 md:h-dvh md:w-60 md:shrink-0 md:overflow-y-auto md:py-5 print:hidden">
        <div className="flex items-center justify-between gap-2 px-1.5">
          <span className="flex items-center gap-3 md:flex-col md:items-start md:gap-2.5">
            <Brand />
            <span className="rounded-full bg-white/12 px-3 py-0.5 text-sm font-semibold max-sm:sr-only">{area}</span>
          </span>
          <span className="flex items-center gap-2">
            <NotificationBell />
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls="desk-menu"
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-white/60 px-3.5 font-semibold md:hidden"
              onClick={() => setIsOpen(!isOpen)}
            >
              <Icon name="menu" className="size-5 max-[22.5rem]:hidden" />
              Menu
            </button>
          </span>
        </div>
        <nav id="desk-menu" aria-label={`${area} menu`} className={`${isOpen ? 'flex' : 'hidden'} flex-col gap-1 md:flex`}>
          {Object.entries(groups).map(([title, items]) => (
            <div key={title} className="flex flex-wrap gap-1 md:flex-col">
              {title ? <span className="w-full px-2.5 pt-3 pb-0.5 text-sm font-semibold text-accent">{title}</span> : null}
              {items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setIsOpen(false)}
                  className={({ isActive }) =>
                    `flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 font-semibold md:min-h-10 ${isActive ? 'bg-white text-deep' : 'text-white hover:bg-white/10'}`
                  }
                >
                  <Icon name={item.icon} />
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
          <SignOutButton />
        </nav>
      </header>
      <main className="min-w-0 flex-1 max-md:w-full">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
