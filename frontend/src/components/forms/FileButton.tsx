import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { toApiError } from '../../services/apiClient';
import { acceptedFiles, uploadFile, type FilePurpose } from '../../services/customer.service';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';

interface FileButtonProps {
  label: string;
  purpose: FilePurpose;
  onUploaded: (file: { id: string; name: string }) => void;
}

/** Reports the file only after the API has checked it. */
export function FileButton({ label, purpose, onUploaded }: FileButtonProps) {
  const isPicture = purpose === 'medicine_image' || purpose === 'chat';
  const input = useRef<HTMLInputElement>(null);
  const [percent, setPercent] = useState(0);
  const upload = useMutation({
    mutationFn: async (file: File) => ({ id: await uploadFile(file, purpose, setPercent), name: file.name }),
    onSuccess: onUploaded,
  });
  return (
    <div className="flex flex-col gap-2">
      <input
        ref={input}
        type="file"
        accept={isPicture ? 'image/jpeg,image/png' : acceptedFiles}
        aria-label={label}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ''; // so the same file can be chosen again
          setPercent(0);
          if (file) upload.mutate(file);
        }}
      />
      <Button look="secondary" disabled={upload.isPending} onClick={() => input.current?.click()}>
        {upload.isPending ? `Uploading ${percent}%` : label}
      </Button>
      <p className="text-sm text-muted">{isPicture ? 'JPG or PNG' : 'JPG, PNG or PDF'}, up to 10 MB</p>
      {upload.isError ? <ErrorState error={toApiError(upload.error)} /> : null}
    </div>
  );
}
