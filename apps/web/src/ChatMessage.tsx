import { Children, memo, ReactNode, useId, useState } from 'react';
import { Button, Flex, Text } from '@radix-ui/themes';
import { CheckIcon, ChevronDownIcon, CopyIcon, FileTextIcon } from '@radix-ui/react-icons';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Citation, DocumentRecord, Message } from './api';

type Props = {
  message: Pick<Message, 'role' | 'content' | 'citations'>;
  documents: DocumentRecord[];
  onPreview: (doc: DocumentRecord) => void;
  streaming?: boolean;
};

export const ChatMessage = memo(function ChatMessage({ message, documents, onPreview, streaming }: Props) {
  const [copy, setCopy] = useState('Copy');
  const id = useId();
  if (message.role === 'user') return <div className="question-bubble">{message.content}</div>;

  const groups = new Map<string, Citation[]>();
  for (const citation of message.citations) {
    const key = citation.documentId || citation.filename;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(citation);
  }

  function showSource(number: number) {
    const excerpt = document.getElementById(id + '-' + number);
    if (!excerpt) return;
    excerpt.closest('details')!.open = true;
    excerpt.focus({ preventScroll: true });
    excerpt.scrollIntoView({ block: 'nearest' });
  }

  function cite(children: ReactNode) {
    return Children.map(children, child => typeof child !== 'string' ? child :
      child.split(/(\[\d+\])/g).map((part, index) => {
        const source = message.citations.find(item => part === `[${item.number}]`);
        return source ? <button type="button" className="citation" key={index}
          aria-label={`Show source ${source.number}, ${source.filename}`}
          onClick={() => showSource(source.number)}>{part}</button> : part;
      }));
  }

  async function copyAnswer() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopy('Copied');
    } catch {
      setCopy('Copy failed');
    }
    window.setTimeout(() => setCopy('Copy'), 2000);
  }

  return (
    <article className="answer">
      <Flex gap="2" align="center" mb="2">
        <span className="landing-mark" aria-hidden="true"><i /><i /><i /></span>
        <Text weight="bold" size="2">KnowledgeHub</Text>
        {!streaming && <Button type="button" size="1" color="gray" variant="ghost" ml="auto" onClick={copyAnswer}>
          {copy === 'Copied' ? <CheckIcon /> : <CopyIcon />}<span aria-live="polite">{copy}</span>
        </Button>}
      </Flex>
      {streaming && !message.content ? <div className="thinking" role="status">Searching your documents<span>…</span></div> :
        <div className="answer-text">
          <Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
            img: () => null,
            a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
            p: ({ children }) => <p>{cite(children)}</p>,
            li: ({ children, className }) => <li className={className}>{cite(children)}</li>,
            td: ({ children }) => <td>{cite(children)}</td>,
          }}>{message.content}</Markdown>
        </div>}
      {groups.size > 0 && <div className="sources">
        <Text weight="medium" size="2" color="gray">Sources</Text>
        {[...groups].map(([key, items]) => {
          const doc = documents.find(item => item.id === key);
          return <details key={key}>
            <summary>
              <FileTextIcon /><span className="truncate" title={items[0].filename}>{items[0].filename}</span>
              <span>{items.map(item => `[${item.number}]`).join(' ')}</span><ChevronDownIcon />
            </summary>
            {items.map(item => <blockquote key={item.number} tabIndex={-1} id={id + '-' + item.number}>
              <strong>[{item.number}]</strong> {item.excerpt}
            </blockquote>)}
            {doc ? <Button type="button" size="1" variant="soft" onClick={() => onPreview(doc)}>Open document</Button>
              : <Text size="1" color="gray">Original document unavailable</Text>}
          </details>;
        })}
      </div>}
    </article>
  );
});
