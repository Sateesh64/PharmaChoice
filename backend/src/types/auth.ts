export type Role = 'customer' | 'pharmacy' | 'rider' | 'admin';
export type UserStatus = 'pending' | 'active' | 'suspended' | 'deleted';
export type CodePurpose = 'register' | 'login' | 'second_factor' | 'reset_password' | 'change_contact';
export type Channel = 'sms' | 'email';

export interface User {
  id: number;
  publicId: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  passwordHash: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  isLocked: boolean;
  status: UserStatus;
  roles: Role[]; // the first one is the primary role
  createdAt: Date;
}

/** Who is making this request. Set by the authenticate middleware. */
export interface Identity {
  user: User;
  sessionId: string;
}

/** Where a request came from, for limits, the session list and the audit log. */
export interface Client {
  ip: string;
  userAgent: string;
}
