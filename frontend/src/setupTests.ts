import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { fakeIo } from './testing/liveServer';

afterEach(cleanup);
// Each area of the website is loaded when it is opened. On a busy computer that takes longer than the usual second.
configure({ asyncUtilTimeout: 5_000 });

// No test opens a real connection. testing/liveServer.ts plays the server.
vi.mock('socket.io-client', () => ({ io: fakeIo }));

// The test browser has no dialog methods yet. Real browsers do, and the dialogs are also checked in one.
HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
  this.open = false;
};
// Nor does it scroll.
Element.prototype.scrollIntoView ??= () => undefined;
