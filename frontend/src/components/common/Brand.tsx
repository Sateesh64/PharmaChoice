/** The name with its mark. Change both here, and public/icon.svg, for another client. */
export const Brand = ({ isLarge = false }: { isLarge?: boolean }) => (
  <span className={`flex items-center gap-2.5 font-display font-bold tracking-tight ${isLarge ? 'text-2xl' : 'text-lg'}`}>
    <svg viewBox="0 0 32 32" aria-hidden="true" className={`shrink-0 ${isLarge ? 'size-10' : 'size-8'}`}>
      <rect width="32" height="32" rx="9" className="fill-accent" />
      <path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" className="fill-deep" />
    </svg>
    PharmaChoice
  </span>
);
