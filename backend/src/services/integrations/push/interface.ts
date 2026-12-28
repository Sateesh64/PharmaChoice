export interface PushMessage {
  /** The installation ID that Firebase gave to one browser. */
  token: string;
  title: string;
  body: string;
  /** Full address of the page that opens when the person taps it. */
  link: string;
  /** After this time the message is worthless and is dropped. */
  seconds: number;
}

export interface PushProvider {
  /** True when nothing is really sent. The website then shows a "Test mode" label. */
  readonly isTest: boolean;
  /** "gone" means that this browser does not take messages any more. Throws when it should be tried again. */
  send(message: PushMessage): Promise<'sent' | 'gone'>;
}
