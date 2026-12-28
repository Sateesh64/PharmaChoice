import { isShowcase } from '../../services/showcase';

/** Everybody shares the accounts, so nobody may type something real. */
export function ShowcaseBar() {
  if (!isShowcase) return null;
  return (
    <p className="bg-accent px-4 py-2 text-center text-sm font-semibold text-deep print:hidden">
      Public showcase with invented data. Other visitors can see what you enter, so use nothing real.
    </p>
  );
}
