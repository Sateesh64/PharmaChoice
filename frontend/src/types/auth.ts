export const roles = ['customer', 'pharmacy', 'rider', 'admin'] as const;
export type Role = (typeof roles)[number];

export interface User {
  id: string;
  fullName: string;
  email: string | null;
  emailVerified: boolean;
  phone: string | null;
  phoneVerified: boolean;
  hasPassword: boolean;
  roles: Role[];
  status: string;
  createdAt: string;
}

export interface Session {
  accessToken: string;
  expiresInSeconds: number;
  user: User;
  dashboardPath: string;
}

export interface CodeSent {
  challengeId: string;
  sentTo: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  /** True while texts and emails are simulated. */
  isTest: boolean;
  /** Only on the public showcase. */
  testCode?: string;
}

export interface ResetGrant {
  resetToken: string;
  expiresInSeconds: number;
}

export interface Device {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastActiveAt: string;
  isCurrent: boolean;
}
