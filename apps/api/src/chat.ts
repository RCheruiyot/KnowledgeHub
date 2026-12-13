import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get,
  Injectable, Logger, Param, Patch, Post, Req, Res, UseGuards,
} from '@nestjs/common';
import { ArrayNotEmpty, ArrayUnique, IsArray, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { Request, Response } from 'express';
import { AuthGuard } from './auth.guard';
import { DatabaseService } from './database.service';
import { OpenAIService } from './openai.service';

class AskDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(4000)
  question!: string;

  @IsOptional()
  @IsUUID()
  conversationId?: string;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsUUID('all', { each: true })
  documentIds?: string[];
}

class RenameDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  title!: string;
}

type AuthedRequest = Request & { user: { sub: string } };
type HistoryRow = { role: string; content: string; citations: { documentId: string }[] };

@Injectable()
export class ChatService {
  constructor(private db: DatabaseService, private ai: OpenAIService) {}

  async ask(organizationId: string, userId: string, dto: AskDto, onDelta?: (text: string) => void) {
    await this.requireMember(organizationId, userId);
    if (dto.conversationId) await this.requireConversation(organizationId, dto.conversationId);

    const scope = dto.documentIds ?? null;
    const ready = await this.db.query(
      `SELECT id FROM documents WHERE organization_id=$1 AND status='ready'
       AND ($2::uuid[] IS NULL OR id = ANY($2))`,
      [organizationId, scope],
    );
    const allowed = new Set(ready.rows.map(row => row.id));
    if (!allowed.size || (scope && allowed.size !== scope.length)) {
      throw new BadRequestException('Choose available, ready documents and try again.');
    }

    const history = dto.conversationId ? await this.history(dto.conversationId, allowed) : [];
    const lastQuestion = history.filter(item => item.role === 'user').at(-1)?.content;
    const query = lastQuestion ? lastQuestion.slice(0, 600) + '\n' + dto.question : dto.question;
    const [embedding] = await this.ai.embed(query);
    const matches = await this.db.query(
      `SELECT c.content, d.id document_id, d.filename, 1 - (c.embedding <=> $2::vector) similarity
       FROM document_chunks c JOIN documents d ON d.id = c.document_id
       WHERE d.organization_id = $1 AND d.status = 'ready' AND d.id = ANY($3::uuid[])
       ORDER BY c.embedding <=> $2::vector LIMIT 6`,
      [organizationId, `[${embedding.join(',')}]`, [...allowed]],
    );
    if (!matches.rows.length) throw new BadRequestException('No searchable text found. Refresh your documents and try again.');

    const citations = matches.rows.map((match, index) => ({
      number: index + 1, documentId: match.document_id, filename: match.filename,
      excerpt: match.content, similarity: Number(match.similarity),
    }));
    const context = citations.map(c => `[${c.number}] ${c.filename}\n${c.excerpt}`).join('\n\n');
    const answer = await this.ai.answer(dto.question, context, history, onDelta);
    if (!answer.trim()) throw new BadRequestException('No answer was returned. Try again.');

    // Commit the conversation and both messages together only after generation completes.
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const saved = dto.conversationId
        ? await client.query('UPDATE conversations SET document_ids=$3 WHERE organization_id=$1 AND id=$2 RETURNING id',
            [organizationId, dto.conversationId, scope])
        : await client.query('INSERT INTO conversations(organization_id,title,created_by,document_ids) VALUES($1,$2,$3,$4) RETURNING id',
            [organizationId, dto.question.slice(0, 120), userId, scope]);
      if (!saved.rows.length) throw new BadRequestException('Conversation no longer exists.');
      const conversationId = saved.rows[0].id;
      await client.query(
        `INSERT INTO messages(conversation_id, role, content, citations)
         VALUES ($1, 'user', $2, '[]'::jsonb), ($1, 'assistant', $3, $4::jsonb)`,
        [conversationId, dto.question, answer, JSON.stringify(citations)],
      );
      await client.query('COMMIT');
      return { conversationId, answer, citations };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async history(conversationId: string, allowed: Set<string>) {
    const { rows } = await this.db.query<HistoryRow>(
      `SELECT role, content, citations FROM messages WHERE conversation_id=$1
       ORDER BY created_at DESC, role ASC LIMIT 12`,
      [conversationId],
    );
    // Each pair shares a timestamp. Discard pairs from other source selections.
    const history = [];
    for (let i = rows.length - 1; i > 0; i -= 2) {
      const question = rows[i];
      const answer = rows[i - 1];
      if (question.role !== 'user' || answer.role !== 'assistant' || !answer.citations.length ||
          !answer.citations.every(c => allowed.has(c.documentId))) continue;
      for (const { role, content } of [question, answer]) history.push({ role, content: content.slice(0, 2000) });
    }
    return history;
  }

  async list(organizationId: string, userId: string) {
    const role = await this.requireMember(organizationId, userId);
    return (await this.db.query(
      `SELECT c.id, c.title, c.created_at, c.document_ids,
              ($3::boolean OR c.created_by IS NOT DISTINCT FROM $2::uuid) can_manage,
              COUNT(m.id)::int message_count, MAX(m.created_at) last_message_at
       FROM conversations c LEFT JOIN messages m ON m.conversation_id = c.id
       WHERE c.organization_id = $1 GROUP BY c.id
       ORDER BY COALESCE(MAX(m.created_at), c.created_at) DESC`,
      [organizationId, userId, role !== 'member'],
    )).rows;
  }

  async messages(organizationId: string, userId: string, conversationId: string) {
    await this.requireMember(organizationId, userId);
    await this.requireConversation(organizationId, conversationId);
    return (await this.db.query(
      `SELECT id, role, content, citations, created_at FROM messages
       WHERE conversation_id = $1 ORDER BY created_at ASC, role DESC`,
      [conversationId],
    )).rows;
  }

  async manage(organizationId: string, userId: string, conversationId: string, action: RenameDto | 'delete') {
    const role = await this.requireMember(organizationId, userId);
    const conversation = await this.requireConversation(organizationId, conversationId);
    if (role === 'member' && conversation.created_by !== userId) {
      throw new ForbiddenException('Only the creator or a workspace admin can manage this conversation.');
    }
    if (action === 'delete') {
      await this.db.query('DELETE FROM conversations WHERE organization_id=$1 AND id=$2', [organizationId, conversationId]);
    } else {
      await this.db.query('UPDATE conversations SET title=$3 WHERE organization_id=$1 AND id=$2', [organizationId, conversationId, action.title.trim()]);
    }
    return { ok: true };
  }

  private async requireMember(organizationId: string, userId: string) {
    const member = await this.db.query(
      'SELECT role FROM memberships WHERE organization_id=$1 AND user_id=$2',
      [organizationId, userId],
    );
    if (!member.rows[0]) throw new ForbiddenException('Organization access denied');
    return member.rows[0].role;
  }

  private async requireConversation(organizationId: string, conversationId: string) {
    const conversation = await this.db.query(
      'SELECT created_by FROM conversations WHERE organization_id=$1 AND id=$2',
      [organizationId, conversationId],
    );
    if (!conversation.rows[0]) throw new BadRequestException('Conversation not found');
    return conversation.rows[0];
  }
}

@Controller('organizations/:organizationId/chat')
@UseGuards(AuthGuard)
export class ChatController {
  constructor(private chat: ChatService) {}

  @Get('conversations')
  list(@Param('organizationId') id: string, @Req() req: AuthedRequest) {
    return this.chat.list(id, req.user.sub);
  }

  @Get('conversations/:conversationId/messages')
  messages(@Param('organizationId') id: string, @Param('conversationId') conversationId: string, @Req() req: AuthedRequest) {
    return this.chat.messages(id, req.user.sub, conversationId);
  }

  @Patch('conversations/:conversationId')
  rename(@Param('organizationId') id: string, @Param('conversationId') conversationId: string,
         @Req() req: AuthedRequest, @Body() dto: RenameDto) {
    return this.chat.manage(id, req.user.sub, conversationId, dto);
  }

  @Delete('conversations/:conversationId')
  remove(@Param('organizationId') id: string, @Param('conversationId') conversationId: string, @Req() req: AuthedRequest) {
    return this.chat.manage(id, req.user.sub, conversationId, 'delete');
  }

  @Post()
  ask(@Param('organizationId') id: string, @Body() dto: AskDto, @Req() req: AuthedRequest) {
    return this.chat.ask(id, req.user.sub, dto);
  }

  @Post('stream')
  async stream(@Param('organizationId') id: string, @Body() dto: AskDto, @Req() req: AuthedRequest, @Res() res: Response) {
    const send = (event: object) => {
      if (res.destroyed) throw new Error('Disconnected');
      if (!res.headersSent) res.status(200).set({
        'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no',
      });
      res.write(JSON.stringify(event) + '\n');
    };
    try {
      const result = await this.chat.ask(id, req.user.sub, dto, delta => send({ delta }));
      send({ result });
    } catch (error) {
      if (res.destroyed) return;
      if (!res.headersSent) throw error;
      Logger.error({ event: 'stream_interrupted', requestId: res.getHeader('X-Request-ID') }, 'Chat');
      send({ error: 'The answer was interrupted. Please try again.' });
    }
    res.end();
  }
}
