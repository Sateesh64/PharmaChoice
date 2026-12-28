const pockets = [0, 1, 2, 3].flatMap((row) => [0, 1].map((column) => ({ x: 26 + column * 46, y: 28 + row * 44, isEmpty: row === 0 && column === 1 })));

/** A bottle, a strip and an approved list, drawn in the colours of the brand. */
export const MedicineArt = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 420 330" aria-hidden="true" className={className}>
    <ellipse cx="214" cy="300" rx="188" ry="20" className="fill-ink/25" />

    <g transform="translate(150 24) rotate(5)">
      <rect width="164" height="232" rx="16" className="fill-white" />
      <rect x="20" y="24" width="72" height="12" rx="6" className="fill-brand" />
      {[64, 104, 144].map((y) => (
        <g key={y}>
          <circle cx="32" cy={y + 6} r="11" className="fill-brand-soft" />
          <path d={`M27 ${y + 6}l4 4 7-8`} fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="stroke-brand" />
          <rect x="54" y={y} width="56" height="10" rx="5" className="fill-line" />
          <rect x="122" y={y} width="24" height="10" rx="5" className="fill-control/60" />
        </g>
      ))}
      <rect x="20" y="182" width="124" height="30" rx="10" className="fill-accent" />
      <rect x="50" y="192" width="64" height="10" rx="5" className="fill-deep" />
    </g>

    <g transform="translate(28 108)">
      <rect x="18" width="92" height="38" rx="9" className="fill-accent" />
      {[34, 50, 66, 82].map((x) => (
        <path key={x} d={`M${x + 4} 9v20`} strokeWidth="4" strokeLinecap="round" className="stroke-sun-ink/35" />
      ))}
      <rect x="28" y="38" width="72" height="12" className="fill-coral" />
      <rect y="50" width="128" height="144" rx="22" className="fill-coral-ink" />
      <rect y="82" width="128" height="78" className="fill-white" />
      <path d="M57 98h14v15h15v14H71v15H57v-15H42v-14h15z" className="fill-brand" />
    </g>

    <g transform="translate(292 92) rotate(12)">
      <rect width="98" height="202" rx="14" className="fill-sky" />
      <rect x="5" y="5" width="88" height="192" rx="10" fill="none" strokeWidth="2" strokeDasharray="4 5" className="stroke-sky-ink/40" />
      {pockets.map(({ x, y, isEmpty }) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r="17" className={isEmpty ? 'fill-sky-ink/20' : 'fill-white'} />
          {isEmpty ? null : <path d={`M${x - 9} ${y}h18`} strokeWidth="3" strokeLinecap="round" className="stroke-sky-ink/40" />}
        </g>
      ))}
    </g>

    <g transform="translate(176 268) rotate(-14)">
      <rect width="74" height="30" rx="15" className="fill-white" />
      <path d="M37 0h22a15 15 0 0 1 0 30H37z" className="fill-accent" />
    </g>
  </svg>
);
