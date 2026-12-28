import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toApiError } from '../../services/apiClient';
import { isPushBlocked, isPushOn, isPushTest, pushSupport, turnPushOff, turnPushOn } from '../../services/push';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { Notice } from '../common/Notice';

/** Turns push messages on and off for this browser. */
export function PushCard() {
  const [isOn, setIsOn] = useState(isPushOn);
  const change = useMutation({ mutationFn: isOn ? turnPushOff : turnPushOn, onSettled: () => setIsOn(isPushOn()) });
  const support = pushSupport();
  return (
    <Card title="Messages on this device">
      {support === 'install_first' ? (
        <p>On an iPhone or iPad, first add PharmaChoice to your Home Screen: press Share, then "Add to Home Screen". Open it from there, and come back to this page.</p>
      ) : null}
      {support === 'no' ? <p>This browser cannot show messages while the website is closed. You still find everything here.</p> : null}
      {support === 'yes' ? (
        <>
          <p>{isOn ? 'You get a message on this device when something happens, also while the website is closed.' : 'Get a message on this device when something happens. It never names a medicine.'}</p>
          {isOn && isPushTest() ? (
            <Notice tone="wait">Test mode: no real push service is connected. You see test messages only while PharmaChoice is open in a tab behind another one.</Notice>
          ) : null}
          {!isOn && isPushBlocked() ? <Notice tone="wait">Your browser blocks notifications from this website. Allow them in the settings of your browser first.</Notice> : null}
          {change.isError ? <ErrorState error={toApiError(change.error)} /> : null}
          <Button look="secondary" className="self-start" disabled={change.isPending} onClick={() => change.mutate()}>
            {isOn ? 'Turn off on this device' : 'Turn on'}
          </Button>
        </>
      ) : null}
    </Card>
  );
}
