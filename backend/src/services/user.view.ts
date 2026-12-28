import type { Role, User, UserStatus } from '../types/auth.js';

/** What the user may see about their own account. Internal IDs and the password hash never leave the backend. */
export interface PublicUser {
  id: string;
  fullName: string;
  email: string | null;
  emailVerified: boolean;
  phone: string | null;
  phoneVerified: boolean;
  hasPassword: boolean;
  roles: Role[];
  status: UserStatus;
  createdAt: string;
}

export const publicUser = (user: User): PublicUser => ({
  id: user.publicId,
  fullName: user.fullName,
  email: user.email,
  emailVerified: user.emailVerified,
  phone: user.phone,
  phoneVerified: user.phoneVerified,
  hasPassword: user.passwordHash !== null,
  roles: user.roles,
  status: user.status,
  createdAt: user.createdAt.toISOString(),
});

export const dashboardPath = (user: User) => `/${user.roles[0] ?? 'customer'}/dashboard`;
