import { createTransport } from 'nodemailer';
import type { EmailProvider } from './interface.js';

export interface SmtpSettings {
  host: string;
  port: number;
  /** True: encrypted from the first byte, usually port 465. False: the connection starts plain and must then be encrypted, usually port 587. */
  isSecure: boolean;
  user: string;
  password: string;
  /** Shown as the sender, for example "PharmaChoice <no-reply@example.com>". */
  from: string;
  /** Only for a mail catcher on your own computer. */
  allowPlain: boolean;
}

/** Sends real email through any SMTP service, with Nodemailer. */
export function createSmtp({ host, port, isSecure, user, password, from, allowPlain }: SmtpSettings): EmailProvider {
  const transport = createTransport(
    {
      host,
      port,
      secure: isSecure,
      requireTLS: !isSecure && !allowPlain,
      ignoreTLS: allowPlain,
      ...(user ? { auth: { user, pass: password } } : {}),
      pool: true,
      maxConnections: 3,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      disableFileAccess: true,
      disableUrlAccess: true,
    },
    { from },
  );
  return {
    isTest: false,
    async send({ to, subject, text }) {
      // The address goes in as an object, so nothing in it can be read as a second address.
      await transport.sendMail({ to: { name: '', address: to }, subject, text });
    },
  };
}
