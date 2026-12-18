import { FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, Button, Dialog, DropdownMenu, Flex, Heading, Text } from '@radix-ui/themes';
import { ArrowUpIcon, ChevronDownIcon, FileTextIcon, GearIcon, HomeIcon, UploadIcon } from '@radix-ui/react-icons';
import {
  Auth, AuthUser, Conversation, DocumentRecord, MemberRole, Message, WorkspaceMember, UploadFailure,
  askQuestion, getProfile, listConversations, listDocuments, listMembers, listMessages, listUploadFailures, uploadDocument,
} from './api';
import { ChatMessage } from './ChatMessage';
import { DocumentPreview } from './DocumentPreview';
import { WorkspaceSettings } from './WorkspaceSettings';
import { WorkspaceSidebar } from './WorkspaceSidebar';
import './workspace.css';

type Props = {
  auth: Auth;
  onSignOut: () => void;
  onUserChanged: (user: AuthUser) => void;
};

export function Dashboard({ auth, onSignOut, onUserChanged }: Props) {
  const [uploadFailures, setUploadFailures] = useState<UploadFailure[]>([]);
  const [dismissedFailures, setDismissedFailures] = useState<string[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [preview, setPreview] = useState<DocumentRecord>();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string>();
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [currentUserRole, setCurrentUserRole] = useState<MemberRole>(auth.organization.role || 'member');
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, setPending] = useState<{ question: string; answer: string }>();
  const [scope, setScope] = useState<string[] | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [question, setQuestion] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [notice, setNotice] = useState('');
  const [settingsNotice, setSettingsNotice] = useState('');
  const [opening, setOpening] = useState(false);
  const [workspaceState, setWorkspaceState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [workspaceError, setWorkspaceError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const questionInput = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const failures = uploadFailures.filter(item => !dismissedFailures.includes(item.id));
  const busy = opening || !!pending || workspaceState === 'loading';
  const disableUpload = busy || uploading;
  const ready = documents.filter(doc => doc.status === 'ready');
  const selected = scope ? ready.filter(doc => scope.includes(doc.id)) : ready;
  const missing = !!scope && scope.length !== selected.length;
  const canAsk = workspaceState === 'ready' && !missing && selected.length > 0;
  const processing = documents.some(doc => doc.status === 'processing');
  const canUpload = currentUserRole !== 'member';
  const activeChat = conversations.find(chat => chat.id === activeId);

  useLayoutEffect(() => {
    if (follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [messages, pending, libraryOpen]);

  useEffect(() => { void refreshWorkspace(); }, [auth.token, auth.organization.id]);

  useEffect(() => {
    if (!processing) return;
    let cancelled = false;
    let inFlight = false;
    const timer = window.setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const docs = await listDocuments(auth);
        const failures = await listUploadFailures(auth);
        if (!cancelled) {
          setDocuments(docs);
          setUploadFailures(failures);
        }
      } catch {
        // Keep the last known state until the next poll or manual refresh.
      } finally {
        inFlight = false;
      }
    }, 3000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [auth.token, auth.organization.id, processing, documents]);

  async function refreshWorkspace() {
    if (workspaceState === 'error') setWorkspaceState('loading');
    try {
      const [docs, chats, people, profile] = await Promise.all([
        listDocuments(auth), listConversations(auth), listMembers(auth), getProfile(auth),
      ]);
      setUploadFailures(await listUploadFailures(auth));
      setDocuments(docs);
      setConversations(chats);
      setMembers(people.members);
      setCurrentUserRole(people.currentUserRole);
      onUserChanged(profile);
      setWorkspaceState('ready');
    } catch (error) {
      setWorkspaceState('error');
      setWorkspaceError(error instanceof Error ? error.message : 'Could not load workspace.');
    }
  }

  function selectFile(nextFile: File | null) {
    setFile(null);
    if (!nextFile) return;
    if (auth.demo && !/\.(md|markdown|txt)$/i.test(nextFile.name)) {
      setUploadError('Try a Markdown or text file in the demo. Create an account to upload PDF and Word documents.');
      return;
    }
    if (!/\.(pdf|docx|md|markdown|txt)$/i.test(nextFile.name)) {
      setUploadError('Choose a PDF, DOCX, Markdown, or text file.');
      return;
    }
    if (nextFile.size > (auth.demo ? 1 : 20) * 1024 * 1024) {
      setUploadError(auth.demo ? 'Choose a file smaller than 1 MB for the demo.' : 'Choose a file smaller than 20 MB.');
      return;
    }
    setUploadError('');
    setFile(nextFile);
  }

  async function handleUpload(event: FormEvent) {
    event.preventDefault();
    if (!file || disableUpload) return;
    setUploading(true);
    setUploadError('');
    try {
      const doc = await uploadDocument(auth, file);
      setDocuments(current => [doc, ...current.filter(item => item.id !== doc.id)]);
      setFile(null);
      setLibraryOpen(false);
      await refreshWorkspace();
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleAsk(event: FormEvent) {
    event.preventDefault();
    const text = question.trim();
    if (busy || uploading || !canAsk || !text) return;
    setNotice('');
    setQuestion('');
    follow.current = true;
    setPending({ question: text, answer: '' });
    try {
      const result = await askQuestion(auth, text, activeId, scope, delta =>
        setPending(prev => prev && { ...prev, answer: prev.answer + delta }));
      setActiveId(result.conversationId);
      const now = new Date().toISOString();
      setMessages(current => [
        ...current,
        { id: 'question-' + now, role: 'user', content: text, citations: [], created_at: now },
        { id: 'answer-' + now, role: 'assistant', content: result.answer, citations: result.citations, created_at: now },
      ]);
      setPending(undefined);
      setOpening(true);
      try {
        setConversations(await listConversations(auth));
      } catch {
        setNotice('Your answer was saved. Refresh to update the conversation list.');
      }
    } catch (error) {
      setQuestion(text);
      setNotice(error instanceof Error ? error.message : 'Question failed.');
    } finally {
      setPending(undefined);
      setOpening(false);
      requestAnimationFrame(() => questionInput.current?.focus());
    }
  }

  async function openConversation(chat?: Conversation) {
    setOpening(true);
    setNotice('');
    setLibraryOpen(false);
    try {
      const next = chat ? await listMessages(auth, chat.id) : [];
      follow.current = true;
      setMessages(next);
      setActiveId(chat?.id);
      setScope(chat?.document_ids ?? null);
      setQuestion('');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not open conversation.');
    } finally {
      setOpening(false);
    }
  }

  function handleMembersChanged(nextMembers: WorkspaceMember[], nextRole: MemberRole) {
    setMembers(nextMembers);
    setCurrentUserRole(nextRole);
  }

  return (
    <div className="workspace">
      <header className="workspace-header">
        <span className="landing-mark" aria-hidden="true"><i /><i /><i /></span>
        <Box className="workspace-name">
          <Heading as="h1" size="4">
            {auth.organization.name}
          </Heading>
          <Text size="2" color="gray">
            {auth.demo ? 'Explore KnowledgeHub' : auth.user?.username ? `Signed in as ${auth.user.username}` : 'KnowledgeHub workspace'}
          </Text>
        </Box>

        <nav className="workspace-navigation" aria-label="Main navigation">
          <Button asChild variant="ghost" size="2"><a href="#/home"><HomeIcon />Home</a></Button>
        <Dialog.Root>
          <Dialog.Trigger>
            <Button variant="soft" size="2" type="button" aria-label="Workspace settings"><GearIcon /><span className="settings-label">Workspace settings</span></Button>
          </Dialog.Trigger>
          <Dialog.Content style={{ maxWidth: 640 }}>
            <Dialog.Title>Workspace settings</Dialog.Title>
            <Dialog.Description size="2" color="gray" mb="4">{auth.demo ? 'Explore the sample team and workspace roles.' : 'Manage workspace members and their roles.'}</Dialog.Description>
            <WorkspaceSettings
              auth={auth}
              currentUserRole={currentUserRole}
              members={members}
              onChanged={handleMembersChanged}
              onNotice={setSettingsNotice}
              onProfileChanged={(user) => { onUserChanged(user); void refreshWorkspace(); }}
            />
            {settingsNotice && <Text as="p" role="status" size="2" mt="3">{settingsNotice}</Text>}
            <Flex justify="end" mt="4">
              <Dialog.Close><Button type="button" variant="soft">Done</Button></Dialog.Close>
            </Flex>
          </Dialog.Content>
        </Dialog.Root>
        <Button variant="ghost" size="2" type="button" onClick={onSignOut}>
          {auth.demo ? 'Exit demo' : 'Sign out'}
        </Button>
        </nav>

      </header>
      {auth.demo && <aside className="demo-banner" aria-label="About this demo">
        <div>
          <Text as="p" size="2" weight="bold">You’re exploring a demo workspace</Text>
          <Text as="p" size="2">Sample answers quote matching document passages. Changes stay in this tab and reset when you leave or refresh.</Text>
        </div>
        <Button asChild size="2" variant="soft"><a href="#/register">Create your own workspace</a></Button>
      </aside>}
      <div className="mobile-switch">
        <Button size="2" variant={libraryOpen ? 'soft' : 'solid'} onClick={() => setLibraryOpen(false)}>Chat</Button>
        <Button size="2" variant={libraryOpen ? 'solid' : 'soft'} onClick={() => setLibraryOpen(true)}>Conversations &amp; files</Button>
      </div>
      {failures.length > 0 && <div className="upload-failures">
        {failures.map(failure => (
          <Box key={failure.id} className="document-failure" role="alert">
            <Flex align="start" justify="between" gap="3">
              <Text as="p" size="2" weight="bold" color="red">Could not process {failure.filename}</Text>
              <Button type="button" variant="ghost" color="red" size="1"
                onClick={() => setDismissedFailures(current => [...current, failure.id])}>Dismiss</Button>
            </Flex>
            <Text as="p" size="2" color="red" mt="1">{failure.reason}</Text>
          </Box>
        ))}
      </div>}
      <div className={`workspace-body${libraryOpen ? ' library-open' : ''}`}>
        <WorkspaceSidebar auth={auth} conversations={conversations} activeId={activeId} documents={documents}
          canManage={canUpload} busy={busy || uploading} onOpen={openConversation} onPreview={setPreview}
          onRefresh={refreshWorkspace} onConversations={setConversations}
          upload={
              <form onSubmit={handleUpload}>
                <Flex direction="column" gap="3" mt="3">
                  <label
                    className={`upload-zone${dragging ? ' is-dragging' : ''}`}
                    onDragOver={(event) => { event.preventDefault(); if (!disableUpload) setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDragging(false);
                      if (!disableUpload) selectFile(event.dataTransfer.files[0] || null);
                    }}
                  >
                    <input
                      ref={fileInput}
                      className="upload-input"
                      type="file"
                      disabled={disableUpload}
                      aria-label="Choose a document to upload"
                      aria-describedby="upload-help"
                      accept={auth.demo ? '.md,.markdown,.txt' : '.pdf,.docx,.md,.markdown,.txt'}
                      onChange={(event) => {
                        selectFile(event.target.files?.[0] || null);
                        event.target.value = '';
                      }}
                    />
                    <UploadIcon /><span className="upload-zone-title">{file ? file.name : 'Choose a file or drop it here'}</span>
                    <span id="upload-help">{auth.demo ? 'Markdown or text · Up to 1 MB · Kept in this tab' : 'PDF, DOCX, Markdown, or text · Up to 20 MB'}</span>
                  </label>
                  {uploadError && <Text color="red" role="alert" size="2">{uploadError}</Text>}
                  {file && <Button type="submit" variant="solid" disabled={disableUpload}>
                    {uploading ? 'Uploading…' : 'Upload document'}
                  </Button>}
                </Flex>
              </form>
          }
        />
        <main className="workspace-main">
          <div className="chat-header">
            <Heading as="h2" size="4" className="truncate" title={activeChat?.title}>{activeChat?.title || 'Ask your documents'}</Heading>
            <Text color="gray" size="2">{auth.demo ? 'Explore sample answers and follow citations back to the source.' : 'Answers use your workspace documents and include sources you can check.'}</Text>
          </div>
          <div className="transcript" ref={scroll} onScroll={e => {
            const box = e.currentTarget;
            follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
          }}>
            <div className="chat-column">
              {workspaceState === 'error' ? (
                <div className="onboarding" role="alert">
                  <Heading as="h3" size="5">Unable to load your workspace</Heading>
                  <Text as="p" size="2" mt="2">{workspaceError}</Text>
                  <Button mt="4" onClick={refreshWorkspace}>Retry</Button>
                </div>
              ) : !pending && !messages.length && (
                <div className="onboarding" aria-live="polite">
                  {workspaceState === 'loading' ? 'Loading your workspace…' : !ready.length ? <>
                    <Heading as="h3" size="5">{processing ? 'Preparing your documents…' : 'Add a document to get started'}</Heading>
                    <Text as="p" color="gray" mt="2">{processing ? 'You can ask a question as soon as a document is ready.'
                      : canUpload ? 'Upload a guide, policy or report to ask questions about it.' : 'Ask a workspace owner or admin to upload a document.'}</Text>
                    {!processing && canUpload && <Button disabled={disableUpload} mt="4" onClick={() => { setLibraryOpen(true); fileInput.current?.click(); }}>Choose your first document</Button>}
                  </> : <>
                    <Heading as="h3" size="5">What would you like to know?</Heading>
                    <Text as="p" color="gray" size="2" mt="2">Try a question or pick up a previous conversation.</Text>
                    <Flex gap="2" wrap="wrap" mt="4">
                      {(auth.demo ? ['What is our learning budget?', 'How do I request time off?', 'What are the launch action items?']
                        : ['Summarize the key points.', 'What topics are covered?', 'List the action items.']).map(prompt =>
                        <Button key={prompt} variant="soft" disabled={!canAsk || busy} onClick={() => {
                          setQuestion(prompt);
                          questionInput.current?.focus();
                        }}>{prompt}</Button>)}
                    </Flex>
                  </>}
                </div>
              )}
              {messages.map(message => <ChatMessage key={message.id} message={message} documents={documents} onPreview={setPreview} />)}
              {pending && <>
                <ChatMessage message={{ role: 'user', content: pending.question, citations: [] }} documents={documents} onPreview={setPreview} />
                <ChatMessage streaming message={{ role: 'assistant', content: pending.answer, citations: [] }} documents={documents} onPreview={setPreview} />
              </>}
            </div>
          </div>
          <div className="composer-wrap">
            <div className="chat-column">
              {notice && <Text role="alert" as="p" size="2" color="red" mb="2">{notice}</Text>}
              {missing && <Text as="p" color="red" size="2" mb="2">A selected document is unavailable. Change your selection to continue.</Text>}
              <form className="composer" onSubmit={handleAsk}>
                <textarea aria-label="Question" ref={questionInput} value={question} maxLength={4000}
                  rows={2} disabled={!canAsk || busy} onChange={e => setQuestion(e.target.value)}
                  placeholder={!ready.length ? 'Questions become available when a document is ready.' : messages.length ? 'Ask a follow-up question…' : 'Ask a question about your documents…'}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }} />
                <Flex align="center" justify="between" gap="2">
                  <DropdownMenu.Root>
                    <DropdownMenu.Trigger>
                      <Button type="button" className="scope-button" size="2" variant="soft" color="gray" disabled={busy || !ready.length}>
                        <FileTextIcon /><span className="truncate">{!scope ? 'All documents' : missing ? 'Change documents'
                          : selected.length === 1 ? selected[0].filename : selected.length + ' documents'}</span><ChevronDownIcon />
                      </Button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Content side="top" align="start" style={{ maxWidth: 'min(360px, 86vw)', maxHeight: '50vh' }}>
                      <DropdownMenu.Label>Use for this conversation</DropdownMenu.Label>
                      <DropdownMenu.CheckboxItem checked={!scope} onCheckedChange={() => setScope(null)}>All documents</DropdownMenu.CheckboxItem>
                      <DropdownMenu.Separator />
                      {ready.map(doc => <DropdownMenu.CheckboxItem key={doc.id} checked={!!scope?.includes(doc.id)}
                        onSelect={e => e.preventDefault()} onCheckedChange={checked => {
                          const ids = selected.filter(item => item.id !== doc.id).map(item => item.id);
                          if (checked) setScope(scope ? [...ids, doc.id] : [doc.id]);
                          else setScope(ids.length ? ids : null);
                        }}><span className="truncate" title={doc.filename}>{doc.filename}</span></DropdownMenu.CheckboxItem>)}
                    </DropdownMenu.Content>
                  </DropdownMenu.Root>
                  <Button type="submit" disabled={busy || uploading || !canAsk || !question.trim()}><ArrowUpIcon />Ask</Button>
                </Flex>
              </form>
            </div>
          </div>
        </main>
      </div>
      {preview && <DocumentPreview auth={auth} doc={preview} close={() => setPreview(undefined)} />}
    </div>
  );
}
