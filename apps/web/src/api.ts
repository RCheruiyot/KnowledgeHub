import { readAnswer } from './answerStream';
import { createRequest } from './request';
import { withDemo } from './demo';

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';

export type AuthUser = { id: string; email: string; username: string | null };

export type Auth = {
  demo?: true;
  user?: AuthUser;
  token: string;
  organization: {
    id: string;
    name: string;
    role: MemberRole;
  };
};

export type MemberRole = 'owner' | 'admin' | 'member';

export type Citation = {
  number: number;
  documentId: string;
  filename: string;
  excerpt: string;
};

export type Conversation = {
  id: string;
  title: string;
  can_manage: boolean;
  document_ids: string[] | null;
  message_count: number;
  last_message_at: string | null;
};

export type DocumentRecord = {
  id: string;
  filename: string;
  mime_type: string;
  status: 'processing' | 'ready' | 'failed';
  failure_reason: string | null;
  created_at: string;
  size_bytes: number | null;
};

export type UploadFailure = { id: string; filename: string; reason: string };

export type Message = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  created_at: string;
};

export type WorkspaceMember = {
  user_id: string;
  email: string;
  username: string | null;
  role: MemberRole;
  joined_at: string;
};

export type WorkspaceMembersResponse = {
  currentUserRole: MemberRole;
  members: WorkspaceMember[];
};

const request = withDemo(createRequest(API));

export function authenticate(mode: 'login' | 'register', identifier: string, password: string, username?: string) {
  return request<Auth>(`/auth/${mode}`, {
    method: 'POST',
    timeoutMs: 30_000,
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(mode === 'register' ? { email: identifier.trim(), username: username?.trim(), password } : { identifier: identifier.trim(), password }),
  });
}

export function getProfile(auth: Auth) {
  return request<AuthUser>('/auth/me', { token: auth.token });
}

export function updateProfile(auth: Auth, username: string) {
  return request<AuthUser>('/auth/me', {
    token: auth.token,
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: username.trim() }),
  });
}

export function listDocuments(auth: Auth) {
  return request<DocumentRecord[]>(`/organizations/${auth.organization.id}/documents`, {
    token: auth.token,
  });
}

export function listUploadFailures(auth: Auth) {
  return request<UploadFailure[]>(`/organizations/${auth.organization.id}/documents/failures`, {
    token: auth.token,
  });
}

export function uploadDocument(auth: Auth, file: File) {
  const body = new FormData();
  body.append('file', file);

  return request<DocumentRecord>(`/organizations/${auth.organization.id}/documents`, {
    method: 'POST',
    token: auth.token,
    body,
  });
}

export function previewDocument(auth: Auth, documentId: string) {
  return request<Blob>(`/organizations/${auth.organization.id}/documents/${documentId}/preview`,
    { token: auth.token }, response => response.blob());
}

export function reprocessDocument(auth: Auth, documentId: string) {
  return request<DocumentRecord>(
    `/organizations/${auth.organization.id}/documents/${documentId}/reprocess`,
    {
      method: 'POST',
      token: auth.token,
    },
  );
}

export function deleteDocument(auth: Auth, documentId: string) {
  return request<{ ok: true }>(
    `/organizations/${auth.organization.id}/documents/${documentId}`,
    {
      method: 'DELETE',
      token: auth.token,
    },
  );
}

export function askQuestion(auth: Auth, question: string, conversationId: string | undefined,
                            documentIds: string[] | null, onDelta: (delta: string) => void) {
  return request<{ conversationId: string; answer: string; citations: Citation[] }>(
    `/organizations/${auth.organization.id}/chat/stream`, {
      method: 'POST',
      token: auth.token,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question, conversationId, documentIds }),
    }, response => readAnswer(response, onDelta));
}

export function renameConversation(auth: Auth, id: string, title: string) {
  return request<{ ok: true }>(`/organizations/${auth.organization.id}/chat/conversations/${id}`, {
    method: 'PATCH', token: auth.token, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title }),
  });
}

export function deleteConversation(auth: Auth, id: string) {
  return request<{ ok: true }>(`/organizations/${auth.organization.id}/chat/conversations/${id}`, {
    method: 'DELETE', token: auth.token,
  });
}

export function listConversations(auth: Auth) {
  return request<Conversation[]>(`/organizations/${auth.organization.id}/chat/conversations`, {
    token: auth.token,
  });
}

export function listMessages(auth: Auth, conversationId: string) {
  return request<Message[]>(
    `/organizations/${auth.organization.id}/chat/conversations/${conversationId}/messages`,
    {
      token: auth.token,
    },
  );
}

export function listMembers(auth: Auth) {
  return request<WorkspaceMembersResponse>(
    `/organizations/${auth.organization.id}/members`,
    {
      token: auth.token,
    },
  );
}

export function addMember(auth: Auth, email: string, role: Exclude<MemberRole, 'owner'>) {
  return request<WorkspaceMembersResponse>(`/organizations/${auth.organization.id}/members`, {
    method: 'POST',
    token: auth.token,
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ email, role }),
  });
}

export function updateMemberRole(auth: Auth, userId: string, role: MemberRole) {
  return request<WorkspaceMembersResponse>(
    `/organizations/${auth.organization.id}/members/${userId}`,
    {
      method: 'PATCH',
      token: auth.token,
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({ role }),
    },
  );
}

export function removeMember(auth: Auth, userId: string) {
  return request<WorkspaceMembersResponse>(
    `/organizations/${auth.organization.id}/members/${userId}`,
    {
      method: 'DELETE',
      token: auth.token,
    },
  );
}
