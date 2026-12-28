import { Link } from 'react-router-dom';
import { Brand } from '../components/common/Brand';
import { Icon, IconTile, type IconName, type IconTone } from '../components/common/Icon';
import { MedicineArt } from '../components/common/MedicineArt';
import { useAuth } from '../context/AuthContext';
import { isShowcase } from '../services/showcase';

const steps: { icon: IconName; tone: IconTone; title: string; text: string }[] = [
  { icon: 'list', tone: 'sky', title: 'Send your list', text: 'Search for your medicines and add a photo of the prescription where one is needed.' },
  { icon: 'store', tone: 'violet', title: 'A pharmacy checks it', text: 'A pharmacist near you confirms what is available and sends a price.' },
  { icon: 'payments', tone: 'leaf', title: 'Approve, then pay', text: 'You see every price first. Nothing is ordered before you accept.' },
  { icon: 'delivery', tone: 'aqua', title: 'Follow it to your door', text: 'See where your order is. A code confirms that it reached you.' },
];
const joinLinks: { to: string; icon: IconName; tone: IconTone; title: string; text: string }[] = [
  {
    to: '/register?as=pharmacy',
    icon: 'store',
    tone: 'mint',
    title: 'Register a pharmacy',
    text: 'Receive medicine requests from customers near you, after we check your licence.',
  },
  {
    to: '/register?as=rider',
    icon: 'delivery',
    tone: 'aqua',
    title: 'Deliver as a rider',
    text: 'Collect paid orders and earn for each delivery, after we check your documents.',
  },
];
const mainButton = 'inline-flex min-h-13 items-center justify-center gap-2 rounded-xl bg-accent px-6 text-lg font-bold text-deep transition-colors hover:bg-brand-soft';

export function HomePage() {
  const { state } = useAuth();
  const isSignedIn = state.status === 'signedIn';
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-deep text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 lg:px-6">
          <Brand />
          {isSignedIn ? null : (
            <Link to="/login" className="flex min-h-11 items-center rounded-xl border border-white/50 px-4 font-semibold hover:bg-white/10">
              Sign in
            </Link>
          )}
        </div>
      </header>

      <main className="flex-1">
        <div className="bg-deep text-white">
          <section className="mx-auto grid max-w-6xl items-center gap-8 px-4 pt-8 pb-12 md:grid-cols-[1.1fr_1fr] md:pt-12 md:pb-16 lg:px-6">
            <div className="flex flex-col items-start gap-5">
              <h1 className="page-title text-4xl leading-[1.08] text-balance lg:text-6xl">Medicines from licensed pharmacies near you</h1>
              <p className="max-w-prose text-lg leading-relaxed text-white/85">
                Send your list and prescription. A pharmacist checks it and sends a price. You pay only after you approve it.
              </p>
              {isSignedIn ? (
                <Link to={state.dashboardPath} className={mainButton}>
                  Go to my dashboard
                </Link>
              ) : (
                <Link to={isShowcase ? '/login' : '/register'} className={mainButton}>
                  {isShowcase ? 'Try the live demo' : 'Create an account'}
                </Link>
              )}
            </div>
            <MedicineArt className="mx-auto w-full max-w-sm md:max-w-lg" />
          </section>
        </div>

        <div className="mx-auto flex max-w-6xl flex-col gap-12 px-4 py-12 lg:px-6">
          <section aria-labelledby="how" className="flex flex-col gap-6">
            <h2 id="how" className="section-title text-2xl">
              How it works
            </h2>
            <ol className="grid gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((step) => (
                <li key={step.title} className="flex gap-4 lg:flex-col lg:gap-3">
                  <IconTile name={step.icon} tone={step.tone} />
                  <div className="flex flex-col gap-1">
                    <h3 className="text-lg font-bold">{step.title}</h3>
                    <p className="text-muted">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          {isSignedIn ? null : (
            <section aria-label="Work with us" className="grid gap-4 md:grid-cols-2">
              {joinLinks.map((link) => (
                <div key={link.to} className="flex items-start gap-4 panel p-5 sm:p-6">
                  <IconTile name={link.icon} tone={link.tone} />
                  <div className="flex flex-col items-start gap-1">
                    <p>{link.text}</p>
                    <Link to={link.to} className="flex min-h-11 items-center gap-1.5 text-link">
                      {link.title}
                      <Icon name="arrow" className="size-4" />
                    </Link>
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      </main>
      <footer className="border-t border-line bg-white text-sm text-muted">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-x-5 px-4 py-1.5 lg:px-6">
          <span className="flex min-h-11 items-center">Demonstration project. No real medicines are sold.</span>
          <Link to="/privacy" className="flex min-h-11 items-center underline">
            Privacy
          </Link>
          <Link to="/status" className="flex min-h-11 items-center underline">
            System status
          </Link>
        </div>
      </footer>
    </div>
  );
}
