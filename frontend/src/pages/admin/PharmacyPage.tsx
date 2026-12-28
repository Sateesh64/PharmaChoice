import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Decisions } from '../../components/admin/Decisions';
import { DocumentReview } from '../../components/admin/DocumentReview';
import { PayoutAccounts } from '../../components/admin/PayoutAccounts';
import { QrCodes } from '../../components/admin/QrCodes';
import { CommissionDialog } from '../../components/admin/RuleDialogs';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { businessStatus } from '../../components/pharmacy/businessStatus';
import { decide, getPharmacy, reviewDocument } from '../../services/admin.service';
import { getCommissionRules } from '../../services/finance.service';
import { days, documentNames, type Business, type Day } from '../../types/pharmacy';
import { formatDate, formatPhone, oneLineAddress } from '../../utils/format';

const hoursOf = (business: Business) =>
  (Object.keys(days) as Day[]).map((day) => {
    const periods = business.openingHours[day] ?? [];
    return `${days[day].slice(0, 3)} ${periods.length ? periods.map(([from, to]) => `${from} to ${to}`).join(' and ') : 'closed'}`;
  });

function Facts({ business }: { business: Business }) {
  const facts: [string, string | undefined][] = [
    ['Owner', business.ownerName],
    ['Phone', formatPhone(business.contactPhone)],
    ['Email', business.contactEmail],
    ['Drug licence, Form 20', business.licenceNumber20],
    ['Drug licence, Form 21', business.licenceNumber21],
    ['Licence ends on', `${formatDate(business.licenceExpiresOn)}${business.isLicenceCurrent ? '' : ' (expired)'}`],
    ['Pharmacist', `${business.pharmacistName}, ${business.pharmacistRegistration}`],
    ['GSTIN', business.gstin],
    ['Address', `${oneLineAddress(business)}, ${business.district} district`],
    ['Opening hours', hoursOf(business).join(', ')],
  ];
  return (
    <Card title="Details">
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-sm text-muted">{name}</dt>
            <dd className="break-words">{value ?? 'Not given'}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function Money({ business }: { business: Business }) {
  const [isShown, setIsShown] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const rules = useQuery({ queryKey: ['admin', 'commission-rules'], queryFn: ({ signal }) => getCommissionRules(signal) });
  const inForce = rules.data?.filter((rule) => rule.isInForce);
  const own = inForce?.find(({ pharmacyId }) => pharmacyId === business.id);
  const current = own ?? inForce?.find(({ pharmacyId }) => !pharmacyId);
  return (
    <Card title="Commission and bank account">
      <QueryState query={rules} label="Loading the commission">
        {() => (
          <p>
            {current?.commissionPercent}% commission, {own ? 'agreed with this pharmacy' : 'as for every pharmacy'}
          </p>
        )}
      </QueryState>
      <div className="flex flex-wrap gap-3">
        <Button look="secondary" disabled={!rules.data} onClick={() => setIsEditing(true)}>
          Set its own commission
        </Button>
        {isShown ? null : (
          <Button look="secondary" onClick={() => setIsShown(true)}>
            Show bank accounts
          </Button>
        )}
      </div>
      {isShown ? <PayoutAccounts payee={{ role: 'pharmacy', id: business.id }} /> : null}
      {isEditing ? <CommissionDialog current={current} pharmacy={business} onSaved={() => void rules.refetch()} onClose={() => setIsEditing(false)} /> : null}
    </Card>
  );
}

export function PharmacyPage() {
  const { pharmacyId = '' } = useParams();
  const queryClient = useQueryClient();
  const key = ['admin', 'pharmacy', pharmacyId];
  const pharmacy = useQuery({ queryKey: key, queryFn: ({ signal }) => getPharmacy(pharmacyId, signal) });
  const refresh = async () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'pharmacies'] });
    await pharmacy.refetch();
  };
  return (
    <>
      <Link to="/admin/pharmacies" className="flex min-h-11 items-center self-start text-link">
        All pharmacies
      </Link>
      <QueryState query={pharmacy} label="Loading the pharmacy">
        {(file) => (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="page-title">{file.profile.name}</h1>
              <StatusBadge tone={businessStatus[file.profile.verificationStatus].tone}>{businessStatus[file.profile.verificationStatus].label}</StatusBadge>
            </div>
            {file.profile.statusReason ? <p>Reason: {file.profile.statusReason}</p> : null}
            <p className="text-muted">
              {file.completedOrders} orders completed, {file.quoteAcceptancePercent}% of answered quotations accepted, {file.expiredReservations} requests ran out of time.
            </p>
            <DocumentReview
              owner="pharmacy"
              names={documentNames}
              documents={file.documents}
              required={file.profile.requiredDocuments}
              review={reviewDocument}
              refresh={refresh}
            />
            <Facts business={file.profile} />
            <Money business={file.profile} />
            <QrCodes pharmacyId={pharmacyId} isApproved={file.profile.verificationStatus === 'approved'} />
            <Decisions
              owner="pharmacy"
              status={file.profile.verificationStatus}
              documentNames={documentNames}
              suspendMessage="It stops at once. Requests that it holds and that are not paid go back to the customers."
              decide={(decision, reason) => decide(pharmacyId, decision, reason)}
              refresh={refresh}
            />
          </>
        )}
      </QueryState>
    </>
  );
}
