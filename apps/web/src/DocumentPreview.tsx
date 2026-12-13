import { useEffect, useState } from 'react';
import { Button, Dialog, Flex, IconButton, Text } from '@radix-ui/themes';
import { Cross2Icon, ExternalLinkIcon } from '@radix-ui/react-icons';
import { Auth, DocumentRecord, previewDocument } from './api';

export function documentInfo(doc: DocumentRecord) {
  const date = new Date(doc.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const size = doc.size_bytes;
  if (size == null) return date;
  const label = size >= 1048576 ? (size / 1048576).toFixed(1) + ' MB'
    : size >= 1024 ? Math.round(size / 1024) + ' KB' : size + ' B';
  return label + ' · ' + date;
}

export function DocumentPreview({ auth, doc, close }: { auth: Auth; doc: DocumentRecord; close: () => void }) {
  const [preview, setPreview] = useState<{ pdf?: string; text?: string; error?: string }>({});
  useEffect(() => {
    let url = '';
    let active = true;
    previewDocument(auth, doc.id).then(async file => {
      if (!active) return;
      if (file.type === 'application/pdf') {
        url = URL.createObjectURL(file);
        setPreview({ pdf: url });
      } else if (file.type.startsWith('text/plain')) {
        const text = await file.text();
        if (active) setPreview({ text });
      } else throw new Error('Unsupported preview format.');
    }).catch(error => {
      if (active) setPreview({ error: error.message || 'Could not open this document.' });
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [auth.token, auth.organization.id, doc.id]);

  return <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
    <Dialog.Content className="document-preview" style={{ maxWidth: 940 }}>
      <Flex align="start" gap="4" justify="between">
        <Dialog.Title size="4" mb="1">{doc.filename}</Dialog.Title>
        <Dialog.Close><IconButton variant="soft" color="gray" aria-label="Close preview"><Cross2Icon /></IconButton></Dialog.Close>
      </Flex>
      <Dialog.Description size="2" color="gray" mb="3">{documentInfo(doc)}</Dialog.Description>
      {preview.pdf ? <>
        <iframe title={doc.filename} src={preview.pdf} />
        <Button asChild variant="soft" mt="3"><a href={preview.pdf} target="_blank" rel="noopener noreferrer">Open PDF in new tab <ExternalLinkIcon /></a></Button>
      </> : preview.error ? <Text color="red" role="alert">{preview.error}</Text>
        : preview.text !== undefined ? <div className="preview-text">{preview.text}</div>
        : <Text role="status">Opening document…</Text>}
    </Dialog.Content>
  </Dialog.Root>;
}
