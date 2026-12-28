import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card } from '../../components/common/Card';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DocumentsCard } from '../../components/documents/DocumentsCard';
import { SubmitCard } from '../../components/documents/SubmitCard';
import { useToast } from '../../components/notifications/Toasts';
import { businessStatus } from '../../components/pharmacy/businessStatus';
import { RiderForm } from '../../components/rider/RiderForm';
import { useUser } from '../../context/AuthContext';
import { addRiderDocument, getRiderDocuments, getRiderProfile, submitRider } from '../../services/rider.service';
import { riderDocumentNames, type Rider } from '../../types/rider';
import { formatPhone } from '../../utils/format';

export function RegistrationPage() {
  const user = useUser();
  const queryClient = useQueryClient();
  const toast = useToast();
  const profile = useQuery({ queryKey: ['rider', 'profile'], queryFn: ({ signal }) => getRiderProfile(signal) });
  const save = (message: string) => (rider: Rider) => {
    queryClient.setQueryData(['rider', 'profile'], rider);
    void queryClient.invalidateQueries({ queryKey: ['rider', 'dashboard'] });
    toast(message);
  };
  return (
    <>
      <h1 className="page-title">Your registration</h1>
      <QueryState query={profile} label="Loading your registration">
        {(rider) => (
          <>
            {rider ? (
              <div className="flex flex-col items-start gap-2">
                <StatusBadge tone={businessStatus[rider.verificationStatus].tone}>{businessStatus[rider.verificationStatus].label}</StatusBadge>
                {rider.statusReason ? <p>Reason: {rider.statusReason}</p> : null}
              </div>
            ) : (
              <p>First save your details. Then you can add your documents.</p>
            )}
            {rider ? (
              <DocumentsCard
                names={riderDocumentNames}
                required={rider.requiredDocuments}
                purpose="rider_document"
                load={getRiderDocuments}
                add={addRiderDocument}
                profileKey={['rider']}
                canChange={rider.verificationStatus !== 'suspended'}
                replaceWarning={rider.verificationStatus === 'approved' ? 'A new document needs a new approval. You go offline until then.' : undefined}
              />
            ) : null}
            {rider && ['draft', 'rejected'].includes(rider.verificationStatus) ? (
              <SubmitCard
                message="An administrator checks your documents. You can deliver after that."
                names={riderDocumentNames}
                send={submitRider}
                onSent={save('Sent for approval')}
              />
            ) : null}
            <Card title="Details">
              <p className="text-sm text-muted">
                {[user.fullName, user.phone && formatPhone(user.phone), user.email].filter(Boolean).join(', ')}. You can change these under Account.
              </p>
              {rider?.verificationStatus === 'suspended' ? null : <RiderForm key={rider?.id ?? 'new'} rider={rider} onSaved={save('Details saved')} />}
            </Card>
          </>
        )}
      </QueryState>
    </>
  );
}
