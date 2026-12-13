import { FormEvent, ReactNode, useState } from 'react';
import { Button, Dialog, DropdownMenu, Flex, Heading, IconButton, Text, TextField, Tooltip } from '@radix-ui/themes';
import {
  ChatBubbleIcon, DotsHorizontalIcon, FileTextIcon, MagnifyingGlassIcon, Pencil1Icon,
  PlusIcon, ReloadIcon, TrashIcon,
} from '@radix-ui/react-icons';
import {
  Auth, Conversation, DocumentRecord, deleteConversation, deleteDocument, renameConversation, reprocessDocument,
} from './api';
import { documentInfo } from './DocumentPreview';

type Props = {
  auth: Auth;
  conversations: Conversation[];
  activeId?: string;
  documents: DocumentRecord[];
  canManage: boolean;
  busy: boolean;
  onOpen: (conversation?: Conversation) => void;
  onPreview: (doc: DocumentRecord) => void;
  onConversations: (next: Conversation[]) => void;
  onRefresh: () => Promise<void>;
  upload: ReactNode;
};

type Action = { kind: 'rename' | 'deleteChat'; chat: Conversation } | { kind: 'deleteFile'; doc: DocumentRecord };

export function WorkspaceSidebar({ auth, conversations, activeId, documents, canManage, busy, onOpen,
                                   onPreview, onConversations, onRefresh, upload }: Props) {
  const [search, setSearch] = useState('');
  const [action, setAction] = useState<Action>();
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const filtered = conversations.filter(chat => chat.title.toLowerCase().includes(search.trim().toLowerCase()));

  function confirm(next: Action) {
    setError('');
    setAction(next);
    if (next.kind === 'rename') setTitle(next.chat.title);
  }

  async function perform(event: FormEvent) {
    event.preventDefault();
    if (!action || saving) return;
    setSaving(true);
    setError('');
    try {
      if (action.kind === 'deleteFile') {
        await deleteDocument(auth, action.doc.id);
        await onRefresh();
      } else if (action.kind === 'deleteChat') {
        await deleteConversation(auth, action.chat.id);
        onConversations(conversations.filter(item => item.id !== action.chat.id));
        if (activeId === action.chat.id) onOpen();
      } else {
        await renameConversation(auth, action.chat.id, title.trim());
        onConversations(conversations.map(item => item.id === action.chat.id ? { ...item, title: title.trim() } : item));
        setSearch('');
      }
      setAction(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes.');
    } finally {
      setSaving(false);
    }
  }

  async function reprocess(doc: DocumentRecord) {
    setSaving(true);
    setError('');
    try {
      await reprocessDocument(auth, doc.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reprocess the document.');
    } finally {
      setSaving(false);
    }
  }

  return <aside className="workspace-sidebar" aria-label="Workspace library">
    <section>
      <Flex align="center" justify="between" mb="3">
        <Heading as="h2" size="3">Conversations</Heading>
        <Button size="1" variant="soft" disabled={busy || saving} onClick={() => { setSearch(''); onOpen(); }}><PlusIcon /> New</Button>
      </Flex>
      {conversations.length > 0 && <TextField.Root>
        <TextField.Slot><MagnifyingGlassIcon /></TextField.Slot>
        <TextField.Input type="search" value={search} onChange={e => setSearch(e.target.value)}
          aria-label="Search conversations" placeholder="Search conversations" />
      </TextField.Root>}
      <div className="conversation-list">
        {filtered.length === 0 && <Text size="2" color="gray">{search ? 'No matching conversations.' : 'No conversations yet.'}</Text>}
        {filtered.map(chat => <div key={chat.id} className={`library-row${activeId === chat.id ? ' selected' : ''}`}>
          <Tooltip content={chat.title}>
            <button type="button" className="library-link" aria-current={activeId === chat.id ? 'page' : undefined}
              disabled={busy || saving} onClick={() => onOpen(chat)}>
              <ChatBubbleIcon /><span className="truncate">{chat.title}</span>
            </button>
          </Tooltip>
          {chat.can_manage && <DropdownMenu.Root>
            <DropdownMenu.Trigger><IconButton variant="ghost" color="gray" size="1" disabled={busy || saving}
              aria-label={`Actions for ${chat.title}`}><DotsHorizontalIcon /></IconButton></DropdownMenu.Trigger>
            <DropdownMenu.Content align="end">
              <DropdownMenu.Item onSelect={() => confirm({ kind: 'rename', chat })}><Pencil1Icon /> Rename</DropdownMenu.Item>
              <DropdownMenu.Item color="red" onSelect={() => confirm({ kind: 'deleteChat', chat })}><TrashIcon /> Delete</DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>}
        </div>)}
      </div>
    </section>
    <section>
      <Flex align="center" justify="between" mb="3">
        <Heading as="h2" size="3">Documents</Heading>
        <Tooltip content="Refresh documents"><IconButton size="1" variant="soft" color="gray" aria-label="Refresh documents"
          disabled={busy || saving} onClick={onRefresh}><ReloadIcon /></IconButton></Tooltip>
      </Flex>
      {canManage ? upload : <Text size="2" color="gray">Owners and admins can upload documents.</Text>}
      {error && !action && <Text color="red" size="2" role="alert">{error}</Text>}
      {documents.map(doc => <div key={doc.id}>
        <div className="library-row file-row">
          <Tooltip content={doc.filename}>
            <button type="button" className="library-link" onClick={() => onPreview(doc)}>
              <FileTextIcon width="18" height="18" />
              <span className="file-details">
                <span className="file-name">{doc.filename}</span>
                <span className="file-meta">{documentInfo(doc)}</span>
                <span className={doc.status === 'ready' ? 'ready' : 'processing'}>
                  {doc.status === 'ready' ? 'Ready' : 'Processing…'}
                </span>
              </span>
            </button>
          </Tooltip>
          {canManage && <DropdownMenu.Root>
            <DropdownMenu.Trigger><IconButton variant="ghost" size="1" color="gray" disabled={busy || saving}
              aria-label={`Actions for ${doc.filename}`}><DotsHorizontalIcon /></IconButton></DropdownMenu.Trigger>
            <DropdownMenu.Content align="end">
              <DropdownMenu.Item disabled={doc.status !== 'ready'} onSelect={() => void reprocess(doc)}><ReloadIcon /> Reprocess</DropdownMenu.Item>
              <DropdownMenu.Item color="red" onSelect={() => confirm({ kind: 'deleteFile', doc })}><TrashIcon /> Delete</DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>}
        </div>
        {doc.failure_reason && <Text size="1" color="red" role="alert">Reprocessing failed. The previous version is still searchable. {doc.failure_reason}</Text>}
      </div>)}
    </section>
    <Dialog.Root open={!!action} onOpenChange={open => { if (!open && !saving) { setAction(undefined); setError(''); } }}>
      {action && <Dialog.Content style={{ maxWidth: 420, overflowWrap: 'anywhere' }}>
        <Dialog.Title>{action.kind === 'rename' ? 'Rename conversation' : action.kind === 'deleteFile' ? 'Delete document?' : 'Delete conversation?'}</Dialog.Title>
        <form onSubmit={perform}>
          <Dialog.Description size="2" mb="3">
            {action.kind === 'rename' ? 'Choose a title your team will recognize.'
              : `“${action.kind === 'deleteFile' ? action.doc.filename : action.chat.title}” will be removed for everyone in this workspace. This cannot be undone.`}
          </Dialog.Description>
          {action.kind === 'rename' && <TextField.Root><TextField.Input aria-label="Conversation title" value={title}
            onChange={e => setTitle(e.target.value)} maxLength={120} required /></TextField.Root>}
          {error && <Text as="p" role="alert" color="red" mt="3" size="2">{error}</Text>}
          <Flex justify="end" gap="3" mt="4">
            <Dialog.Close><Button type="button" color="gray" variant="soft" disabled={saving}>Cancel</Button></Dialog.Close>
            <Button type="submit" disabled={saving || (action.kind === 'rename' && !title.trim())}
              color={action.kind === 'rename' ? 'violet' : 'red'}>{action.kind === 'rename' ? 'Save' : 'Delete'}</Button>
          </Flex>
        </form>
      </Dialog.Content>}
    </Dialog.Root>
  </aside>;
}
