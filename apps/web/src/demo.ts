import type { Auth, AuthUser, Citation, Conversation, DocumentRecord, Message, WorkspaceMember } from './api';
import type { createRequest, RequestOptions } from './request';

type DemoDocument = { record: DocumentRecord; text: string };
type DemoChat = { record: Conversation; messages: Message[] };
type DemoSession = { user: AuthUser; documents: DemoDocument[]; chats: DemoChat[]; members: WorkspaceMember[] };
const sessions = new Map<string, DemoSession>();
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const copy = <T,>(value: T): T => structuredClone(value);

const samples = [
  {
    filename: 'Team handbook.md',
    text: '# Team handbook\n\n## Learning budget\nEach teammate can spend up to $500 per year on courses and books. Send receipts to your manager for reimbursement.\n\n## Time off\nRequest time off in the team calendar at least two weeks in advance. Your manager approves the request and helps arrange coverage.\n\n## Remote work\nThe team works remotely. Core collaboration hours are 10:00 to 14:00 UTC, Monday through Friday.',
  },
  {
    filename: 'Product launch.md',
    text: '# Product launch\n\n## Launch plan\nThe team is preparing a new customer help center. The launch owner is Maya. The target launch date is April 15.\n\n## Action items\nMaya will publish the getting-started guide. Alex will check the support links. Sam will prepare the launch announcement. All three tasks are due April 12.\n\n## Success criteria\nThe help center must include a getting-started guide, ten frequently asked questions, and a working contact form before launch.',
  },
  {
    filename: 'Customer support.md',
    text: '# Customer support\n\n## Support hours\nThe support team is available Monday through Friday, 09:00 to 17:00 UTC. Contact support@example.com for help.\n\n## Response targets\nUrgent incidents have a first-response target of one hour during support hours. General questions have a first-response target of one business day.\n\n## Escalation\nFor an urgent incident, include the affected workspace, the time the issue started, and steps to reproduce it. The support lead coordinates the response.',
  },
];

function document(filename: string, text: string): DemoDocument {
  return { text, record: { id: id(), filename, mime_type: 'text/plain', status: 'ready', failure_reason: null,
    created_at: now(), size_bytes: new TextEncoder().encode(text).length } };
}

export function createDemoAuth(): Auth {
  const token = 'demo:' + id();
  const user: AuthUser = { id: id(), email: 'visitor@example.com', username: 'Visitor' };
  const documents = samples.map(sample => document(sample.filename, sample.text));
  const citation: Citation = { number: 1, documentId: documents[0].record.id, filename: documents[0].record.filename,
    excerpt: 'Each teammate can spend up to $500 per year on courses and books. Send receipts to your manager for reimbursement.' };
  const messages: Message[] = [
    { id: id(), role: 'user', content: 'Can I use my learning budget for books?', citations: [], created_at: now() },
    { id: id(), role: 'assistant', content: 'Yes. Books and courses count toward your $500 annual learning budget. Send receipts to your manager for reimbursement. [1]', citations: [citation], created_at: now() },
  ];
  sessions.set(token, { user, documents,
    chats: [{ record: { id: id(), title: 'Learning budget for books', can_manage: true, document_ids: null,
      message_count: 2, last_message_at: now() }, messages }],
    members: [
      { user_id: user.id, email: user.email, username: user.username, role: 'owner', joined_at: now() },
      { user_id: id(), email: 'maya@example.com', username: 'Maya', role: 'admin', joined_at: now() },
      { user_id: id(), email: 'alex@example.com', username: 'Alex', role: 'member', joined_at: now() },
    ],
  });
  return { demo: true, user: copy(user), token, organization: { id: 'demo', name: 'Demo workspace', role: 'owner' } };
}

export function releaseDemo(auth: Auth) {
  sessions.delete(auth.token);
}

// Only demo tokens enter this adapter. Every demo request stays in memory,
// including unsupported operations and requests made after the session ends.
export function withDemo(liveRequest: ReturnType<typeof createRequest>): ReturnType<typeof createRequest> {
  return async <T,>(path: string, options: RequestOptions = {}, read?: (response: Response) => Promise<T>): Promise<T> => {
    if (!options.token?.startsWith('demo:')) return liveRequest(path, options, read);
    const session = sessions.get(options.token);
    if (!session) throw new Error('This demo has ended. Open Try demo to start again.');
    const data = await handleRequest(session, path, options);
    if (read) return read(data instanceof Response ? data : Response.json(data));
    return copy(data) as T;
  };
}

async function handleRequest(session: DemoSession, path: string, options: RequestOptions): Promise<unknown> {
  const method = options.method || 'GET';
  if (path === '/auth/me' && method === 'GET') return session.user;
  const prefix = '/organizations/demo/';
  if (!path.startsWith(prefix)) throw new Error('This action is unavailable in the demo.');
  const route = path.slice(prefix.length).split('/');
  if (route[0] === 'members' && method === 'GET') return { currentUserRole: 'owner', members: session.members };
  if (route[0] === 'documents') {
    if (route[1] === 'failures' && method === 'GET') return [];
    if (!route[1]) {
      if (method === 'GET') return session.documents.map(doc => doc.record);
      if (method === 'POST') {
        const file = (options.body as FormData).get('file') as File | null;
        if (!file || !/\.(md|markdown|txt)$/i.test(file.name)) {
          throw new Error('Try a Markdown or text file in the demo. Create an account to upload PDF and Word documents.');
        }
        if (file.size > 1024 * 1024) throw new Error('Choose a file smaller than 1 MB for the demo.');
        const text = await file.text();
        if (!text.trim()) throw new Error('Choose a document with some text.');
        const doc = document(file.name, text);
        session.documents.unshift(doc);
        return doc.record;
      }
    }
    const doc = session.documents.find(item => item.record.id === route[1]);
    if (!doc) throw new Error('This document is no longer in the demo.');
    if (route[2] === 'preview' && method === 'GET') return new Response(doc.text, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    if (route[2] === 'reprocess' && method === 'POST') return doc.record;
    if (route.length === 2 && method === 'DELETE') {
      session.documents = session.documents.filter(item => item !== doc);
      return { ok: true };
    }
  }
  if (route[0] === 'chat') {
    if (route[1] === 'stream' && method === 'POST') {
      const body = JSON.parse(options.body as string) as { question: string; conversationId?: string; documentIds: string[] | null };
      return answer(session, body);
    }
    if (route[1] === 'conversations') {
      if (!route[2] && method === 'GET') return session.chats.map(chat => chat.record);
      const chat = session.chats.find(item => item.record.id === route[2]);
      if (!chat) throw new Error('This conversation is no longer in the demo.');
      if (route[3] === 'messages' && method === 'GET') return chat.messages;
      if (route.length === 3 && method === 'PATCH') {
        const title = (JSON.parse(options.body as string) as { title: string }).title.trim();
        if (!title || title.length > 120) throw new Error('Choose a title between 1 and 120 characters.');
        chat.record.title = title;
        return { ok: true };
      }
      if (route.length === 3 && method === 'DELETE') {
        session.chats = session.chats.filter(item => item !== chat);
        return { ok: true };
      }
    }
  }
  throw new Error('Create an account to use this feature in your own workspace.');
}

function answer(session: DemoSession, body: { question: string; conversationId?: string; documentIds: string[] | null }) {
  const question = body.question.trim();
  if (!question) throw new Error('Enter a question.');
  const documents = session.documents.filter(doc => body.documentIds === null || body.documentIds.includes(doc.record.id));
  if (!documents.length) throw new Error('Select an available document to ask a question.');
  const summary = /summari[sz]e|key points|topics.*covered/i.test(question);
  const ignored = new Set('a an the what how who when where why is are do does can i my our your we to for of in on and it about please'.split(' '));
  const words = [...new Set((question.toLowerCase().match(/[a-z0-9]+/g) || []).filter(word => !ignored.has(word)))];
  const sections = documents.flatMap(doc => doc.text.split(/^#{1,3} /m.test(doc.text) ? /\n(?=#{1,3} )/ : /\n\s*\n/).filter(text => text.trim() && !/^#{1,3} [^\n]+$/.test(text.trim()))
    .map(text => ({ doc, text: text.trim(), score: words.filter(word => text.toLowerCase().includes(word)).length })));
  const matches = summary
    ? documents.flatMap(doc => sections.filter(section => section.doc === doc).slice(0, 1))
    : sections.filter(section => section.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
  const citations: Citation[] = matches.map((match, index) => ({ number: index + 1,
    documentId: match.doc.record.id, filename: match.doc.record.filename, excerpt: match.text.slice(0, 800) }));
  const content = citations.length
    ? 'Here are the relevant passages from your selected documents:\n\n' + citations.map(citation =>
      // Escape Markdown so uploaded text cannot impersonate demo UI or add links.
      citation.excerpt.replace(/[\\`*_{}\[\]<>()#+.!|~>-]/g, '\\$&').replace(/\n/g, ' ') + ` [${citation.number}]`).join('\n\n')
    : 'I couldn’t find a matching passage in the selected documents. Try asking about the learning budget, time off, the product launch, or support hours. You can also select different documents.';
  let chat = body.conversationId ? session.chats.find(chat => chat.record.id === body.conversationId) : undefined;
  if (body.conversationId && !chat) throw new Error('This conversation is no longer in the demo.');
  if (!chat) {
    chat = { record: { id: id(), title: question.slice(0, 80), can_manage: true, document_ids: copy(body.documentIds),
      message_count: 0, last_message_at: null }, messages: [] };
    session.chats.unshift(chat);
  }
  chat.messages.push(
    { id: id(), role: 'user', content: question, citations: [], created_at: now() },
    { id: id(), role: 'assistant', content, citations, created_at: now() },
  );
  chat.record.document_ids = copy(body.documentIds);
  chat.record.message_count = chat.messages.length;
  chat.record.last_message_at = now();
  const result = { conversationId: chat.record.id, answer: content, citations };
  const events = [...(content.match(/.{1,60}/gs) || []).map(delta => ({ delta })), { result }];
  const encoder = new TextEncoder();
  return new Response(new ReadableStream<Uint8Array>({
    async pull(controller) {
      await new Promise(resolve => setTimeout(resolve, 15));
      controller.enqueue(encoder.encode(JSON.stringify(events.shift()) + '\n'));
      if (!events.length) controller.close();
    },
  }), { headers: { 'content-type': 'application/x-ndjson' } });
}
