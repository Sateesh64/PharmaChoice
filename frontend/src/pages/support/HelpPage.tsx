import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/common/Button';
import { PagedList } from '../../components/common/PagedList';
import { ComplaintDialog } from '../../components/support/ComplaintDialog';
import { ComplaintHead } from '../../components/support/ComplaintHead';
import { usePages } from '../../hooks/usePages';
import { getOwnComplaints } from '../../services/support.service';

/** The same for customers, pharmacies and riders. */
export function HelpPage() {
  const [isOpen, setIsOpen] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const complaints = usePages(['complaints'], getOwnComplaints);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Help</h1>
        <Button onClick={() => setIsOpen(true)}>Tell us what is wrong</Button>
      </div>
      <p className="text-muted">If it is about an order, open that order first and press "Get help". We then see which one you mean.</p>
      <PagedList query={complaints} label="Loading your complaints" empty="You have not written to us yet.">
        {(complaint) => <ComplaintHead complaint={complaint} to={complaint.id} isAdmin={false} />}
      </PagedList>
      {isOpen ? (
        <ComplaintDialog
          onSaved={({ id }) => {
            void queryClient.invalidateQueries({ queryKey: ['complaints'] });
            void navigate(id);
          }}
          onClose={() => setIsOpen(false)}
        />
      ) : null}
    </>
  );
}
