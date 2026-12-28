import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../common/Button';
import { ComplaintDialog } from './ComplaintDialog';

/** On the page of an order, so that the complaint says which one it is about. */
export function OrderHelp({ order, area }: { order: { id: string; requestNumber: string }; area: 'customer' | 'pharmacy' | 'rider' }) {
  const [isOpen, setIsOpen] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <Button look="secondary" className="self-start" onClick={() => setIsOpen(true)}>
        Get help
      </Button>
      {isOpen ? <ComplaintDialog order={order} onSaved={({ id }) => void navigate(`/${area}/help/${id}`)} onClose={() => setIsOpen(false)} /> : null}
    </>
  );
}
