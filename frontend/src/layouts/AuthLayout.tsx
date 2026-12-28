import { Link, Outlet } from 'react-router-dom';
import { Brand } from '../components/common/Brand';
import { Icon } from '../components/common/Icon';
import { MedicineArt } from '../components/common/MedicineArt';

const promises = ['Only pharmacies whose licence we checked', 'You see the price before you pay', 'Your prescription stays private'];

export function AuthLayout() {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(24rem,2fr)_3fr]">
      <header className="flex flex-col gap-8 bg-deep px-4 py-3 text-white lg:sticky lg:top-0 lg:h-dvh lg:justify-between lg:overflow-hidden lg:p-10">
        <Link to="/" className="flex min-h-11 items-center self-start rounded-lg">
          <Brand />
        </Link>
        <MedicineArt className="w-full max-w-md self-center max-lg:hidden" />
        <ul className="flex flex-col gap-3 text-lg max-lg:hidden">
          {promises.map((promise) => (
            <li key={promise} className="flex items-center gap-3">
              <Icon name="check" className="size-6 text-accent" />
              {promise}
            </li>
          ))}
        </ul>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 py-8 lg:justify-center lg:py-12">
        <Outlet />
      </main>
    </div>
  );
}
