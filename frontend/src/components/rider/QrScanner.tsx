import { useEffect, useRef, useState } from 'react';
import { isShowcase } from '../../services/showcase';
import { Button } from '../common/Button';

const WIDTH = 640; // enough for a code that fills a third of the picture, and quick on a cheap phone
const EVERY = 200;

type Trouble = 'denied' | 'missing';
const words: Record<Trouble, string> = {
  denied: 'The browser may not use the camera. Allow it for this website in the settings of your browser, then try again.',
  missing: 'No camera was found, or another app is using it. Close other apps that use the camera, then try again.',
};

/** For the showcase, where one person plays the pharmacy and the rider on one computer and cannot film the own screen. */
function PictureReader({ onRead }: { onRead: (text: string) => void }) {
  const [isUnreadable, setIsUnreadable] = useState(false);
  const read = async (file: File) => {
    try {
      const [{ default: jsQR }, picture] = await Promise.all([import('jsqr'), createImageBitmap(file)]);
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1200 / Math.max(picture.width, picture.height));
      canvas.width = Math.round(picture.width * scale);
      canvas.height = Math.round(picture.height * scale);
      const context = canvas.getContext('2d')!;
      context.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const text = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data;
      if (text) onRead(text);
      else setIsUnreadable(true);
    } catch {
      setIsUnreadable(true);
    }
  };
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <p>Showcase: sign in as the pharmacy in a private window, open Rider code and save a screenshot of it. Then choose it here.</p>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Picture of the code
        <input
          type="file"
          accept="image/*"
          className="min-h-11 font-normal"
          onChange={(event) => {
            const file = event.target.files?.[0];
            setIsUnreadable(false);
            if (file) void read(file);
          }}
        />
      </label>
      {isUnreadable ? <p className="text-bad-ink">No code was found in this picture. Take a screenshot that shows the whole code.</p> : null}
    </div>
  );
}

/** Reads the text of a QR code with the camera. It decides nothing: the API checks if the code is real and the right one. */
export function QrScanner({ onRead }: { onRead: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const report = useRef(onRead);
  const [trouble, setTrouble] = useState<Trouble>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    report.current = onRead;
  });

  useEffect(() => {
    let isGone = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = async () => {
      if (!('mediaDevices' in navigator)) {
        setTrouble('missing');
        return;
      }
      // The reader is downloaded only here, because no other page needs it.
      const [{ default: jsQR }, given] = await Promise.all([import('jsqr'), navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })]);
      stream = given;
      const player = video.current;
      if (isGone || !player) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      player.srcObject = stream;
      await player.play();
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const look = () => {
        if (isGone || !context) return;
        if (player.videoWidth) {
          canvas.width = Math.min(WIDTH, player.videoWidth);
          canvas.height = Math.round((player.videoHeight * canvas.width) / player.videoWidth);
          context.drawImage(player, 0, 0, canvas.width, canvas.height);
          const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
          const text = jsQR(data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' })?.data;
          if (text) {
            report.current(text);
            return;
          }
        }
        timer = setTimeout(look, EVERY);
      };
      look();
    };
    start().catch((error: unknown) => {
      if (!isGone) setTrouble(error instanceof DOMException && error.name === 'NotAllowedError' ? 'denied' : 'missing');
    });
    return () => {
      isGone = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [attempt]);

  if (trouble) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-bad-ink">{words[trouble]}</p>
        <p>If it still does not work, call support. An administrator can confirm that you are at the pharmacy.</p>
        <Button
          look="secondary"
          onClick={() => {
            setTrouble(undefined);
            setAttempt((count) => count + 1);
          }}
        >
          Try again
        </Button>
        {isShowcase ? <PictureReader onRead={onRead} /> : null}
      </div>
    );
  }
  return (
    <>
      <video ref={video} muted playsInline aria-label="Camera" className="aspect-square w-full rounded-lg bg-ink object-cover" />
      <p>Hold the phone so that the code at the counter fills the picture.</p>
      {isShowcase ? <PictureReader onRead={onRead} /> : null}
    </>
  );
}
