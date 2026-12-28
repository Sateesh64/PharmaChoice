import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { Notice } from '../../components/common/Notice';
import { QueryState } from '../../components/common/QueryState';
import { ReasonDialog } from '../../components/modals/ReasonDialog';
import { useToast } from '../../components/notifications/Toasts';
import { getProfile } from '../../services/pharmacy.service';
import { getPharmacyQr, reissuePharmacyQr } from '../../services/rider.service';
import { formatDateTime } from '../../utils/format';

const WARN_DAYS = 14;

/** The code that riders scan at the counter. When printed, only the sheet with the code comes out. */
export function QrPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [isAsking, setIsAsking] = useState(false);
  const profile = useQuery({ queryKey: ['business'], queryFn: ({ signal }) => getProfile(signal) });
  const isApproved = profile.data?.verificationStatus === 'approved';
  const code = useQuery({ queryKey: ['pharmacy-qr'], queryFn: ({ signal }) => getPharmacyQr(signal), enabled: isApproved, staleTime: 0, gcTime: 0 });
  return (
    <>
      <h1 className="page-title print:hidden">Code for riders</h1>
      <QueryState query={profile} label="Loading your pharmacy">
        {(business) =>
          isApproved ? (
            <QueryState query={code} label="Loading your code">
              {(current) => (
                <>
                  <p className="print:hidden">Print this sheet and keep it at the counter. A rider scans it before you hand over an order.</p>
                  {current.isExpired ? <Notice tone="wait">This code has expired. Make a new one and print it.</Notice> : null}
                  {!current.isExpired && Date.parse(current.expiresAt) - Date.now() < WARN_DAYS * 86_400_000 ? (
                    <Notice tone="wait">This code stops working soon. Make a new one and print it.</Notice>
                  ) : null}
                  <section className="flex max-w-md flex-col items-center gap-3 panel p-6 text-center print:mx-auto print:border-0">
                    <span className="font-display text-xl font-semibold">{business?.name}</span>
                    <img src={current.imageUrl} alt="Code for riders" className="w-full max-w-80" />
                    <span className="font-semibold">PharmaChoice riders: scan here</span>
                    <span className="text-sm text-muted">Works until {formatDateTime(current.expiresAt)}</span>
                  </section>
                  <div className="flex flex-wrap gap-3 print:hidden">
                    <Button disabled={current.isExpired} onClick={() => window.print()}>
                      Print
                    </Button>
                    <Button look={current.isExpired ? 'primary' : 'secondary'} onClick={() => setIsAsking(true)}>
                      Make a new code
                    </Button>
                  </div>
                </>
              )}
            </QueryState>
          ) : (
            <Card>
              <p>You get your code when an administrator has approved your pharmacy.</p>
              <Link to="/pharmacy/business" className="flex min-h-11 items-center self-start text-link">
                Open business details
              </Link>
            </Card>
          )
        }
      </QueryState>
      {isAsking ? (
        <ReasonDialog
          title="Make a new code?"
          message="The code on your counter stops working at once. Print the new one and throw the old one away."
          label="Reason"
          confirmLabel="Make a new code"
          onConfirm={async (reason) => {
            queryClient.setQueryData(['pharmacy-qr'], await reissuePharmacyQr(reason));
            toast('New code ready to print');
          }}
          onClose={() => setIsAsking(false)}
        />
      ) : null}
    </>
  );
}
