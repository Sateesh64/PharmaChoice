import { useQuery } from '@tanstack/react-query';
import { getFileLink } from '../../services/customer.service';
import { QueryState } from '../common/QueryState';
import { Dialog } from './Dialog';

interface FileViewerProps {
  fileId: string;
  title: string;
  /** For a file that has its own address in the API, such as a bill. */
  getLink?: () => Promise<string>;
  onClose: () => void;
}

/** Asks for a new link each time it opens, because a link works for two minutes only. */
export function FileViewer({ fileId, title, getLink = () => getFileLink(fileId), onClose }: FileViewerProps) {
  const link = useQuery({ queryKey: ['file-link', fileId], queryFn: getLink, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false });
  return (
    <Dialog title={title} onClose={onClose}>
      <QueryState query={link} label="Opening the file">
        {(url) => (
          <a href={url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center text-link">
            Open the file in a new tab
          </a>
        )}
      </QueryState>
    </Dialog>
  );
}
