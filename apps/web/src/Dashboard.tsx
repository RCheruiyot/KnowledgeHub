import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Card,
  Container,
  Dialog,
  Flex,
  Grid,
  Heading,
  Separator,
  Text,
  TextField,
} from '@radix-ui/themes';
import {
  Auth,
  Citation,
  Conversation,
  DocumentDetail,
  DocumentRecord,
  MemberRole,
  Message,
  WorkspaceMember,
  UploadFailure,
  listUploadFailures,
  askQuestion,
  deleteDocument,
  getDocument,
  listConversations,
  listDocuments,
  listMembers,
  listMessages,
  reprocessDocument,
  uploadDocument,
} from './api';
import { WorkspaceSettings } from './WorkspaceSettings';
import './workspace.css';

type Props = {
  auth: Auth;
  onSignOut: () => void;
};

export function Dashboard({ auth, onSignOut }: Props) {
  const [uploadFailures, setUploadFailures] = useState<UploadFailure[]>([]);
  const [dismissedFailures, setDismissedFailures] = useState<string[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [selectedDocument, setSelectedDocument] = useState<DocumentDetail | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [currentUserRole, setCurrentUserRole] = useState<MemberRole>(
    auth.organization.role || 'member',
  );
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string>();
  const [file, setFile] = useState<File | null>(null);
  const [question, setQuestion] = useState('');
  const [notice, setNotice] = useState('');
  const [settingsNotice, setSettingsNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [documentBusy, setDocumentBusy] = useState(false);
  const [workspaceState, setWorkspaceState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const questionInput = useRef<HTMLInputElement>(null);
  const readyDocuments = documents.filter((document) => document.status === 'ready');
  const hasProcessingDocuments = documents.some((document) => document.status === 'processing');

  useEffect(() => {
    if (!hasProcessingDocuments && selectedDocument?.status !== 'processing') return;
    let cancelled = false;
    let refreshing = false;
    const timer = window.setInterval(async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const nextDocuments = await listDocuments(auth);
        const failures = await listUploadFailures(auth);
        if (!cancelled) {
          setDocuments(nextDocuments);
          setUploadFailures(failures);
          if (selectedDocument && !nextDocuments.some((document) => document.id === selectedDocument.id)) {
            setSelectedDocument((current) => current?.id === selectedDocument.id ? null : current);
          }
        }
        if (selectedDocument && nextDocuments.some((document) => document.id === selectedDocument.id)) {
          const detail = await getDocument(auth, selectedDocument.id);
          if (!cancelled) setSelectedDocument((current) => current?.id === detail.id ? detail : current);
        }
      } catch {
        // Keep the last known state; the Refresh action reports connection errors.
      } finally {
        refreshing = false;
      }
    }, 3000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [auth.token, auth.organization.id, hasProcessingDocuments, selectedDocument?.id, selectedDocument?.status]);

  function selectFile(nextFile: File | null) {
    setFile(null);
    if (!nextFile) return;
    if (!/\.(pdf|docx|md|markdown|txt)$/i.test(nextFile.name)) {
      setNotice('Choose a PDF, DOCX, Markdown, or text file.');
      return;
    }
    if (nextFile.size > 20 * 1024 * 1024) {
      setNotice('Choose a file smaller than 20 MB.');
      return;
    }
    setNotice('');
    setFile(nextFile);
  }

  useEffect(() => {
    void refreshWorkspace();
  }, [auth.token, auth.organization.id]);

  async function refreshWorkspace() {
    try {
      const [nextDocuments, nextConversations, nextMembers] = await Promise.all([
        listDocuments(auth),
        listConversations(auth),
        listMembers(auth),
      ]);

      const failures = await listUploadFailures(auth);
      setUploadFailures(failures);
      setWorkspaceState('ready');
      setDocuments(nextDocuments);
      setConversations(nextConversations);
      setMembers(nextMembers.members);
      setCurrentUserRole(nextMembers.currentUserRole);

      if (selectedDocument) {
        const stillExists = nextDocuments.some((document) => document.id === selectedDocument.id);
        if (!stillExists) {
          setSelectedDocument(null);
        } else {
          const detail = await getDocument(auth, selectedDocument.id);
          setSelectedDocument((current) => current?.id === detail.id ? detail : current);
        }
      }
    } catch (error) {
      setWorkspaceState('error');
      setNotice(error instanceof Error ? error.message : 'Could not load workspace');
    }
  }

  async function handleUpload(event: FormEvent) {
    event.preventDefault();
    if (!file || busy || uploading) return;

    setUploading(true);

    setBusy(true);
    setNotice('');

    try {
      const document = await uploadDocument(auth, file);
      setNotice(`${document.filename} was uploaded and is processing.`);
      setSelectedDocument(document);
      setFile(null);
      if (fileInput.current) fileInput.current.value = '';
      await refreshWorkspace();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Upload failed');
    } finally {
      setBusy(false);
      setUploading(false);
    }
  }

  async function handleAsk(event: FormEvent) {
    event.preventDefault();
    const trimmedQuestion = question.trim();
    if (!trimmedQuestion || busy || readyDocuments.length === 0) return;

    setBusy(true);
    setNotice('');

    try {
      const result = await askQuestion(auth, trimmedQuestion, activeConversationId);
      setActiveConversationId(result.conversationId);
      setQuestion('');
      setMessages((current) => [
        ...current,
        makeLocalMessage('user', trimmedQuestion),
        makeLocalMessage('assistant', result.answer, result.citations),
      ]);
      setConversations(await listConversations(auth));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Question failed');
    } finally {
      setBusy(false);
    }
  }

  async function openConversation(conversationId: string) {
    setBusy(true);
    setNotice('');

    try {
      setActiveConversationId(conversationId);
      setMessages(await listMessages(auth, conversationId));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not load conversation');
    } finally {
      setBusy(false);
    }
  }

  function startNewConversation() {
    setActiveConversationId(undefined);
    setMessages([]);
    setQuestion('');
  }

  async function openDocument(documentId: string) {
    setDocumentBusy(true);
    setNotice('');

    try {
      setSelectedDocument(await getDocument(auth, documentId));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not load document');
    } finally {
      setDocumentBusy(false);
    }
  }

  async function handleReprocessDocument(documentId: string) {
    setDocumentBusy(true);
    setNotice('');

    try {
      const document = await reprocessDocument(auth, documentId);
      setSelectedDocument(document);
      setNotice(`${document.filename} was queued for reprocessing.`);
      await refreshWorkspace();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not reprocess document');
    } finally {
      setDocumentBusy(false);
    }
  }

  async function handleDeleteDocument(documentId: string) {
    const document = documents.find((item) => item.id === documentId);
    const confirmed = window.confirm(`Delete ${document?.filename || 'this document'}?`);

    if (!confirmed) {
      return;
    }

    setDocumentBusy(true);
    setNotice('');

    try {
      await deleteDocument(auth, documentId);
      setSelectedDocument(null);
      setNotice(`${document?.filename || 'Document'} was deleted.`);
      await refreshWorkspace();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not delete document');
    } finally {
      setDocumentBusy(false);
    }
  }

  function handleMembersChanged(nextMembers: WorkspaceMember[], nextRole: MemberRole) {
    setMembers(nextMembers);
    setCurrentUserRole(nextRole);
  }

  const canUploadDocuments = ['owner', 'admin'].includes(currentUserRole);

  return (
    <Container size="4" style={{ padding: '24px 24px 72px' }}>
      <Flex align="center" gap="4" wrap="wrap">
        <Box>
          <Heading as="h1" size="5">
            {auth.organization.name}
          </Heading>
          <Text size="2" color="gray">
            KnowledgeHub workspace
          </Text>
        </Box>

        <Dialog.Root>
          <Dialog.Trigger>
            <Button variant="soft" size="2" type="button" ml="auto">Workspace settings</Button>
          </Dialog.Trigger>
          <Dialog.Content style={{ maxWidth: 640 }}>
            <Dialog.Title>Workspace settings</Dialog.Title>
            <Dialog.Description size="2" color="gray" mb="4">Manage workspace members and their roles.</Dialog.Description>
            <WorkspaceSettings
              auth={auth}
              currentUserRole={currentUserRole}
              members={members}
              onChanged={handleMembersChanged}
              onNotice={setSettingsNotice}
            />
            {settingsNotice && <Text as="p" role="status" size="2" mt="3">{settingsNotice}</Text>}
            <Flex justify="end" mt="4">
              <Dialog.Close><Button type="button" variant="soft">Done</Button></Dialog.Close>
            </Flex>
          </Dialog.Content>
        </Dialog.Root>
        <Button variant="ghost" size="2" type="button" onClick={onSignOut}>
          Sign out
        </Button>
      </Flex>

      <Grid columns={{ initial: '1', md: '280px minmax(0, 1fr)' }} gap="4" mt="5">
        <Flex direction="column" gap="4">
          <Card size="2">
            <Flex align="center" justify="between" gap="3">
              <Heading as="h2" size="3">
                Conversations
              </Heading>
              <Button size="1" variant="soft" type="button" onClick={startNewConversation} disabled={busy}>
                New
              </Button>
            </Flex>

            <Flex direction="column" gap="2" mt="3">
              {conversations.length === 0 ? (
                <Text size="2" color="gray">
                  No chats yet.
                </Text>
              ) : (
                conversations.map((conversation) => (
                  <Button
                    key={conversation.id}
                    type="button"
                    variant={conversation.id === activeConversationId ? 'solid' : 'soft'}
                    color={conversation.id === activeConversationId ? 'violet' : 'gray'}
                    disabled={busy}
                    onClick={() => openConversation(conversation.id)}
                    style={{ justifyContent: 'flex-start', minWidth: 0 }}
                  >
                    <span className="truncate" title={conversation.title}>{conversation.title}</span>
                  </Button>
                ))
              )}
            </Flex>
          </Card>

          <Card size="2">
            <Flex align="center" justify="between" gap="3">
              <Heading as="h2" size="3">
                Documents
              </Heading>
              <Button
                size="1"
                variant="soft"
                color="gray"
                type="button"
                disabled={documentBusy}
                onClick={() => void refreshWorkspace()}
              >
                Refresh
              </Button>
            </Flex>

            {canUploadDocuments ? (
              <form onSubmit={handleUpload}>
                <Flex direction="column" gap="3" mt="3">
                  <label
                    className={`upload-zone${dragging ? ' is-dragging' : ''}`}
                    onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDragging(false);
                      if (!busy) selectFile(event.dataTransfer.files[0] || null);
                    }}
                  >
                    <input
                      ref={fileInput}
                      className="upload-input"
                      type="file"
                      disabled={busy}
                      aria-label="Choose a document to upload"
                      aria-describedby="upload-help"
                      accept=".pdf,.docx,.md,.markdown,.txt"
                      onChange={(event) => {
                        selectFile(event.target.files?.[0] || null);
                        event.target.value = '';
                      }}
                    />
                    <span className="upload-zone-title">{file ? file.name : 'Choose a file or drop it here'}</span>
                    <span id="upload-help">PDF, DOCX, Markdown, or text · Up to 20 MB</span>
                  </label>
                  <Button type="submit" variant="solid" disabled={!file || busy}>
                    {uploading ? 'Uploading…' : 'Upload document'}
                  </Button>
                </Flex>
              </form>
            ) : (
              <Text size="2" color="gray" as="p" mt="3">
                Members can ask questions, but only owners and admins can upload documents.
              </Text>
            )}

            <Separator size="4" my="4" />

            <Flex direction="column" gap="2">
              {documents.length === 0 ? (
                <Text size="2" color="gray">
                  {workspaceState === 'loading' ? 'Loading documents…' : workspaceState === 'error' ? 'Could not load documents. Try Refresh.' : 'Your uploaded documents will appear here.'}
                </Text>
              ) : (
                documents.map((document) => (
                  <Box key={document.id}>
                    <Flex align="center" gap="2">
                      <Button
                        type="button"
                        variant={selectedDocument?.id === document.id ? 'soft' : 'ghost'}
                        color={selectedDocument?.id === document.id ? 'violet' : 'gray'}
                        onClick={() => openDocument(document.id)}
                        style={{ flex: 1, justifyContent: 'flex-start', minWidth: 0 }}
                      >
                        <span className="truncate" title={document.filename}>{document.filename}</span>
                      </Button>
                      <Badge color={statusColor(document.status)}>
                        {document.status === 'ready'
                          ? 'Ready'
                          : document.status}
                      </Badge>
                    </Flex>
                  </Box>
                ))
              )}
            </Flex>
          </Card>
        </Flex>

        <Card size="3" className="workspace-main">
          <Flex direction="column" gap="4">
            <Box>
              <Heading as="h2" size="7">
                Ask your documents
              </Heading>
              <Text size="3" color="gray" mt="2">
                Answers use your uploaded documents and include citations when sources are found.
              </Text>
            </Box>

            {uploadFailures.filter((failure) => !dismissedFailures.includes(failure.id)).map((failure) => (
              <Box key={failure.id} className="document-failure" role="status">
                <Flex align="start" justify="between" gap="3">
                  <Text as="p" size="2" weight="bold" color="red" style={{ overflowWrap: 'anywhere' }}>Could not process {failure.filename}</Text>
                  <Button type="button" variant="ghost" color="red" size="1" onClick={() => setDismissedFailures((current) => [...current, failure.id])}>Dismiss</Button>
                </Flex>
                <Text as="p" size="2" color="red" mt="2">{failure.reason}</Text>
              </Box>
            ))}

            {messages.length === 0 && readyDocuments.length === 0 && (
              <Box className="onboarding" aria-live="polite">
                <Heading as="h3" size="5">
                  {workspaceState === 'loading' ? 'Loading your workspace…' : workspaceState === 'error' ? 'Unable to load your workspace' : documents.length === 0 ? 'Upload documents to start asking questions' : hasProcessingDocuments ? 'Your documents are being prepared' : 'Your documents need attention'}
                </Heading>
                <Text as="p" size="3" color="gray" mt="2">
                  {workspaceState === 'error' ? 'Refresh to try loading your workspace again.' : workspaceState === 'loading' ? 'Checking your documents and conversations.' : documents.length === 0 ? canUploadDocuments ? 'Add your team’s guides, policies, or notes, then get answers with sources you can check.' : 'Ask a workspace owner or admin to upload documents. You can ask questions once they are ready.' : hasProcessingDocuments ? 'You can ask questions as soon as a document is ready. This page updates automatically.' : 'Open a failed document to review it. Owners and admins can reprocess it or upload another file.'}
                </Text>
                {workspaceState === 'ready' && documents.length === 0 && canUploadDocuments && (
                  <Button type="button" size="3" mt="4" disabled={busy} onClick={() => fileInput.current?.click()}>Choose your first document</Button>
                )}
                {workspaceState === 'error' && <Button type="button" mt="4" onClick={() => void refreshWorkspace()}>Retry</Button>}
              </Box>
            )}

            <form onSubmit={handleAsk}>
              <label htmlFor="workspace-question" style={{ display: 'block', marginBottom: 8 }}><Text size="2" weight="medium">Question</Text></label>
              <Flex gap="3" wrap="wrap">
                <TextField.Root style={{ flex: 1, minWidth: 0 }}>
                  <TextField.Input
                    id="workspace-question"
                    ref={questionInput}
                    disabled={readyDocuments.length === 0 || busy}
                    aria-describedby={readyDocuments.length === 0 ? 'question-help' : undefined}
                    placeholder="e.g. What is our refund policy?"
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                  />
                </TextField.Root>
                <Button size="3" type="submit" variant="solid" disabled={busy || !question.trim() || readyDocuments.length === 0}>
                  {busy && !uploading ? 'Working…' : 'Ask'}
                </Button>
              </Flex>
            </form>

            {readyDocuments.length === 0 && <Text id="question-help" size="2" color="gray">Questions become available when a document is ready.</Text>}
            {messages.length === 0 && readyDocuments.length > 0 && (
              <Box>
                <Text size="2" color="gray">Try a question, or open a previous conversation.</Text>
                <Flex gap="2" wrap="wrap" mt="3">
                  {[`Summarize the key points in "${readyDocuments[0].filename}".`, 'What topics do these documents cover?', 'What action items are mentioned in these documents?'].map((prompt) => (
                    <Button className="suggestion" key={prompt} type="button" variant="soft" disabled={busy} onClick={() => { setQuestion(prompt); questionInput.current?.focus(); }}>{prompt}</Button>
                  ))}
                </Flex>
              </Box>
            )}
            {messages.length > 0 && <MessageList messages={messages} />}

            <DocumentDetails
              document={selectedDocument}
              canManageDocuments={canUploadDocuments}
              busy={documentBusy}
              onReprocess={handleReprocessDocument}
              onDelete={handleDeleteDocument}
            />

            {notice && !uploadFailures.some((failure) => notice.includes(failure.filename)) && (
              <Text role="status" size="2" color={noticeColor(notice)}>
                {notice}
              </Text>
            )}
          </Flex>
        </Card>
      </Grid>
    </Container>
  );
}

function DocumentDetails({
  document,
  canManageDocuments,
  busy,
  onReprocess,
  onDelete,
}: {
  document: DocumentDetail | null;
  canManageDocuments: boolean;
  busy: boolean;
  onReprocess: (documentId: string) => void;
  onDelete: (documentId: string) => void;
}) {
  if (!document) {
    return null;
  }

  return (
    <Card variant="surface">
      <Flex align="start" justify="between" gap="3" wrap="wrap">
        <Box>
          <Text size="1" weight="bold" color="gray">
            DOCUMENT
          </Text>
          <Heading as="h3" size="4" mt="1" style={{ overflowWrap: 'anywhere' }}>
            {document.filename}
          </Heading>
          <Flex gap="2" mt="2" wrap="wrap">
            <Badge color={statusColor(document.status)}>{document.status}</Badge>
            <Badge color="gray">{document.chunk_count} chunks</Badge>
            <Badge color="gray">{document.mime_type}</Badge>
          </Flex>
        </Box>

        {canManageDocuments && (
          <Flex gap="2">
            <Button
              size="2"
              variant="soft"
              type="button"
              disabled={busy || document.status === 'processing'}
              onClick={() => onReprocess(document.id)}
            >
              Reprocess
            </Button>
            <Button
              size="2"
              variant="soft"
              color="red"
              type="button"
              disabled={busy}
              onClick={() => onDelete(document.id)}
            >
              Delete
            </Button>
          </Flex>
        )}
      </Flex>

      <Separator size="4" my="4" />

      {document.chunks.length === 0 ? (
        <Text size="2" color="gray">
          {document.status === 'failed' ? 'Your file was uploaded, but processing did not finish.' : 'No chunks are stored for this document yet.'}
        </Text>
      ) : (
        <Flex direction="column" gap="3">
          {document.chunks.map((chunk) => (
            <Box key={chunk.id}>
              <Text size="2" weight="bold">
                Chunk {chunk.chunk_index + 1}
              </Text>
              <Text size="2" color="gray" as="p" mt="1">
                {chunk.preview}
                {chunk.content.length > chunk.preview.length ? '...' : ''}
              </Text>
            </Box>
          ))}
        </Flex>
      )}
    </Card>
  );
}

function MessageList({ messages }: { messages: Message[] }) {

  return (
    <Flex direction="column" gap="3">
      {messages.map((message) => (
        <Card key={message.id} variant={message.role === 'assistant' ? 'surface' : 'classic'}>
          <Text size="2" weight="bold" color={message.role === 'assistant' ? 'violet' : 'gray'}>
            {message.role === 'assistant' ? 'KnowledgeHub' : 'You'}
          </Text>
          <Text as="p" mt="2">
            {message.content}
          </Text>

          {message.citations.length > 0 && <Sources citations={message.citations} />}
        </Card>
      ))}
    </Flex>
  );
}

function Sources({ citations }: { citations: Citation[] }) {
  return (
    <Box mt="4">
      <Text size="2" weight="bold">
        Sources
      </Text>
      <Flex direction="column" gap="2" mt="2">
        {citations.map((citation) => (
          <Box key={`${citation.number}-${citation.filename}`}>
            <Text size="2" weight="bold">
              [{citation.number}] {citation.filename}
            </Text>
            <Text size="2" color="gray" as="div">
              {citation.excerpt}...
            </Text>
          </Box>
        ))}
      </Flex>
    </Box>
  );
}

function makeLocalMessage(role: Message['role'], content: string, citations: Citation[] = []) {
  return {
    id: `${role}-${Date.now()}-${Math.random()}`,
    role,
    content,
    citations,
    created_at: new Date().toISOString(),
  };
}

function statusColor(status: DocumentRecord['status']) {
  if (status === 'ready') return 'green';
  if (status === 'failed') return 'red';
  return 'yellow';
}

function noticeColor(notice: string) {
  if (
    notice.includes('uploaded') ||
    notice.includes('deleted') ||
    notice.includes('queued')
  ) {
    return 'green';
  }

  return 'red';
}
