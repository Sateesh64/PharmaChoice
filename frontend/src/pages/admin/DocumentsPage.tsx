import { Link } from 'react-router-dom';
import { PagedList } from '../../components/common/PagedList';
import { SelectField } from '../../components/forms/SelectField';
import { useFilters } from '../../hooks/useFilters';
import { usePages } from '../../hooks/usePages';
import { getWaitingDocuments } from '../../services/management.service';
import { documentNames } from '../../types/pharmacy';
import { riderDocumentNames } from '../../types/rider';
import { formatDateTime } from '../../utils/format';

const names: Record<string, string> = { ...documentNames, ...riderDocumentNames };

/** The check itself is on the page of the pharmacy or rider, beside the details that the document must match. */
export function DocumentsPage() {
  const [filter, change] = useFilters(['owner']);
  const documents = usePages(['admin', 'documents'], getWaitingDocuments, filter);
  return (
    <>
      <h1 className="page-title">Documents to check</h1>
      <div className="max-w-xs">
        <SelectField label="Show" value={filter.owner} onChange={(event) => change('owner', event.target.value)}>
          <option value="">All</option>
          <option value="pharmacy">Pharmacies</option>
          <option value="rider">Riders</option>
        </SelectField>
      </div>
      <PagedList query={documents} label="Loading documents" empty="Every document is checked.">
        {(document) => (
          <>
            <Link
              to={`/admin/${document.owner === 'pharmacy' ? 'pharmacies' : 'riders'}/${document.ownerId}`}
              className="flex min-h-11 items-center self-start text-link"
            >
              {names[document.documentType] ?? document.documentType} of {document.ownerName}
            </Link>
            <span className="text-sm text-muted">
              {document.owner === 'pharmacy' ? 'Pharmacy' : 'Rider'}, sent {formatDateTime(document.createdAt)}
            </span>
          </>
        )}
      </PagedList>
    </>
  );
}
