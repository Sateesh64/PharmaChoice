import { roles, type Role } from '../../types/auth';
import { Button } from '../common/Button';
import { Card } from '../common/Card';

const names: Record<Role, string> = { customer: 'Customer', pharmacy: 'Pharmacy', rider: 'Rider', admin: 'Administrator' };

/** One press for each role, instead of an email and a password. */
export function ShowcaseRoles({ busy, onChoose }: { busy: boolean; onChoose: (role: Role) => void }) {
  return (
    <Card title="Try a role">
      <p className="text-muted">No account needed. To see two roles at the same time, open the second one in a private window.</p>
      <div className="grid grid-cols-2 gap-3">
        {roles.map((role) => (
          <Button key={role} look="soft" disabled={busy} onClick={() => onChoose(role)}>
            {names[role]}
          </Button>
        ))}
      </div>
    </Card>
  );
}
