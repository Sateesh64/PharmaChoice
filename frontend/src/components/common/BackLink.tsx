import { Link } from 'react-router-dom';
import { Icon } from './Icon';

export const BackLink = ({ to, children }: { to: string; children: string }) => (
  <Link to={to} className="flex min-h-11 items-center gap-1.5 self-start text-link">
    <Icon name="arrow" className="size-4 rotate-180" />
    {children}
  </Link>
);
