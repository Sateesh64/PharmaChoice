import { generateKeyPairSync } from 'node:crypto';
import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSmtp } from '../../src/services/integrations/email/smtp.js';
import { createFcm } from '../../src/services/integrations/push/fcm.js';

// Stand-ins that answer in the form of the documentation. They prove our side of the conversation. Only a run with a
// real Firebase project and a real mail server can prove the rest.
describe('Firebase', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const message = { token: 'installation-1', title: 'Title', body: 'Text', link: 'https://shop.example/customer/requests/1', seconds: 30 };

  function start(answer: () => Response) {
    const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
    const push = createFcm({
      projectId: 'demo',
      clientEmail: 'sender@demo.example',
      privateKey,
      request: async (url, options) => {
        calls.push({ url: String(url), headers: options!.headers as Record<string, string>, body: String(options!.body) });
        return String(url).includes('oauth2') ? Response.json({ access_token: 'short-lived', expires_in: 3600 }) : answer();
      },
    });
    return { push, calls };
  }

  it('signs for a short-lived token once, and sends in the form of HTTP v1', async () => {
    const { push, calls } = start(() => Response.json({ name: 'projects/demo/messages/1' }));
    expect(await push.send(message)).toBe('sent');
    expect(await push.send({ ...message, link: 'http://localhost:5173/' })).toBe('sent');
    expect(calls.map(({ url }) => url)).toEqual([
      'https://oauth2.googleapis.com/token',
      'https://fcm.googleapis.com/v1/projects/demo/messages:send',
      'https://fcm.googleapis.com/v1/projects/demo/messages:send',
    ]);
    const assertion = new URLSearchParams(calls[0]!.body).get('assertion')!;
    expect(jwt.verify(assertion, publicKey, { algorithms: ['RS256'], audience: 'https://oauth2.googleapis.com/token' })).toMatchObject({ iss: 'sender@demo.example', scope: 'https://www.googleapis.com/auth/firebase.messaging' });
    expect(calls[1]!.headers.Authorization).toBe('Bearer short-lived');
    expect(JSON.parse(calls[1]!.body)).toEqual({
      message: {
        fid: 'installation-1',
        notification: { title: 'Title', body: 'Text' },
        webpush: { headers: { TTL: '30', Urgency: 'high' }, fcm_options: { link: message.link } },
        data: { link: message.link },
      },
    });
    expect(JSON.parse(calls[2]!.body).message.webpush.fcm_options).toBeUndefined(); // Firebase takes only https
  });

  it('tells a browser that is gone from a problem that may pass, and never puts the token in an error', async () => {
    const gone = start(() => Response.json({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 }));
    expect(await gone.push.send(message)).toBe('gone');
    const down = start(() => Response.json({ error: { message: 'installation-1' } }, { status: 503 }));
    await expect(down.push.send(message)).rejects.toThrow(/^Firebase answered 503$/);
  });
});

describe('SMTP', () => {
  let server: Server;
  let lines: string[] = [];
  let hasEncryption = false;
  beforeAll(async () => {
    server = createServer((socket) => {
      let isText = false;
      socket.on('error', () => undefined);
      socket.write('220 test\r\n');
      socket.on('data', (chunk) => {
        for (const line of chunk.toString().split('\r\n').filter(Boolean)) {
          lines.push(line);
          if (isText) {
            if (line === '.') {
              isText = false;
              socket.write('250 saved\r\n');
            }
          } else if (line.startsWith('EHLO')) socket.write(hasEncryption ? '250-test\r\n250 STARTTLS\r\n' : '250 test\r\n');
          else if (line === 'DATA') {
            isText = true;
            socket.write('354 go on\r\n');
          } else if (line === 'QUIT') socket.end('221 bye\r\n');
          else socket.write('250 ok\r\n');
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  afterAll(() => void server.close());
  const settings = (allowPlain: boolean) => ({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, isSecure: false, user: '', password: '', from: 'PharmaChoice <no-reply@example.com>', allowPlain });

  it('sends to exactly one address', async () => {
    lines = [];
    await createSmtp(settings(true)).send({ to: 'asha@example.com', subject: 'Payment received', text: 'Your order is paid.' });
    expect(lines.filter((line) => line.startsWith('RCPT TO'))).toEqual(['RCPT TO:<asha@example.com>']);
    expect(lines).toEqual(expect.arrayContaining(['MAIL FROM:<no-reply@example.com>', 'Subject: Payment received', 'Your order is paid.']));
  });

  it('refuses to send over a connection without encryption', async () => {
    lines = [];
    hasEncryption = false;
    await expect(createSmtp(settings(false)).send({ to: 'asha@example.com', subject: 'A', text: 'B' })).rejects.toThrow();
    expect(lines.some((line) => line.startsWith('MAIL FROM'))).toBe(false);
  });
});
