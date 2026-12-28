import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card } from '../../components/common/Card';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DocumentsCard } from '../../components/documents/DocumentsCard';
import { SubmitCard } from '../../components/documents/SubmitCard';
import { useToast } from '../../components/notifications/Toasts';
import { BusinessForm } from '../../components/pharmacy/BusinessForm';
import { businessStatus } from '../../components/pharmacy/businessStatus';
import { addDocument, getDocuments, getProfile, submitForApproval } from '../../services/pharmacy.service';
import { documentNames, type Business } from '../../types/pharmacy';

export function BusinessPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const profile = useQuery({ queryKey: ['business'], queryFn: ({ signal }) => getProfile(signal) });
  const save = (message: string) => (business: Business) => {
    queryClient.setQueryData(['business'], business);
    toast(message);
  };
  return (
    <>
      <h1 className="page-title">Business details</h1>
      <QueryState query={profile} label="Loading your business">
        {(business) => (
          <>
            {business ? (
              <div className="flex flex-col items-start gap-2">
                <StatusBadge tone={businessStatus[business.verificationStatus].tone}>{businessStatus[business.verificationStatus].label}</StatusBadge>
                {business.statusReason ? <p>Reason: {business.statusReason}</p> : null}
              </div>
            ) : (
              <p>First save your details. Then you can add your documents.</p>
            )}
            {business ? (
              <DocumentsCard
                names={documentNames}
                required={business.requiredDocuments}
                purpose="pharmacy_document"
                load={getDocuments}
                add={addDocument}
                profileKey={['business']}
                canChange={business.verificationStatus !== 'suspended'}
                replaceWarning={business.verificationStatus === 'approved' ? 'A new document needs a new approval. You stop taking new requests until then.' : undefined}
              />
            ) : null}
            {business && ['draft', 'rejected'].includes(business.verificationStatus) ? (
              <SubmitCard
                message="An administrator checks your licence, pharmacist and documents. You can take orders after that."
                names={documentNames}
                send={submitForApproval}
                onSent={save('Sent for approval')}
              />
            ) : null}
            {business?.verificationStatus === 'suspended' ? null : (
              <Card title="Details">
                <BusinessForm key={business?.id ?? 'new'} business={business} onSaved={save('Details saved')} />
              </Card>
            )}
          </>
        )}
      </QueryState>
    </>
  );
}
