export interface EmailProvider {
  /** True when nothing is really sent. The website then shows a "Test mode" label. */
  readonly isTest: boolean;
  send(message: { to: string; subject: string; text: string }): Promise<void>;
}
