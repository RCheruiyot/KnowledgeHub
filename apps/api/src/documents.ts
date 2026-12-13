import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Header,
  StreamableFile,
  Injectable,
  Param,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { AuthGuard } from './auth.guard';
import { DatabaseService } from './database.service';
import { DocumentJobsService, extractText } from './document-jobs';
import { StorageService } from './storage.service';
import { FailedUploadsService } from './failed-uploads';

type AuthedRequest = Request & { user: { sub: string } };
type MemberRole = 'owner' | 'admin' | 'member';

const acceptedMimeTypes = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/markdown',
  'text/plain',
];

@Injectable()
export class DocumentsService {
  constructor(
    private db: DatabaseService,
    private storage: StorageService,
    private jobs: DocumentJobsService,
    private failedUploads: FailedUploadsService,
  ) {}

  async list(organizationId: string, userId: string) {
    await this.member(organizationId, userId);

    const documents = (
      await this.db.query(
        `
          SELECT
            d.id,
            d.filename,
            d.mime_type,
            d.storage_key,
            d.size_bytes,
            d.status,
            d.failure_reason,
            d.created_at,
            COUNT(c.id)::int chunk_count
          FROM documents d
          LEFT JOIN document_chunks c ON c.document_id = d.id
          WHERE d.organization_id = $1
            AND d.status <> 'failed'
          GROUP BY d.id
          ORDER BY d.created_at DESC
        `,
        [organizationId],
      )
    ).rows;

    // Backfill metadata for older uploads without downloading their contents.
    await Promise.all(documents.filter(d => d.size_bytes == null).slice(0, 10).map(async d => {
      const size = await this.storage.size(d.storage_key).catch(() => undefined);
      if (size !== undefined) {
        await this.db.query('UPDATE documents SET size_bytes=$2 WHERE id=$1', [d.id, size]);
        d.size_bytes = size;
      }
    }));
    return documents.map(({ storage_key, ...metadata }) => metadata);
  }

  async preview(organizationId: string, userId: string, documentId: string) {
    await this.member(organizationId, userId);
    const document = await this.requireDocument(organizationId, documentId);
    const buffer = await this.storage.get(document.storage_key);
    if (document.mime_type === 'application/pdf') {
      return new StreamableFile(buffer, { type: 'application/pdf' });
    }
    const text = await extractText(buffer, document.mime_type);
    return new StreamableFile(Buffer.from(text), { type: 'text/plain; charset=utf-8' });
  }

  async failures(organizationId: string, userId: string) {
    await this.member(organizationId, userId);
    return this.failedUploads.list(organizationId);
  }

  async detail(organizationId: string, userId: string, documentId: string) {
    await this.member(organizationId, userId);
    const document = await this.requireDocument(organizationId, documentId);
    const chunks = await this.db.query(
      `
        SELECT id, chunk_index, content
        FROM document_chunks
        WHERE document_id = $1
        ORDER BY chunk_index ASC
        LIMIT 10
      `,
      [documentId],
    );

    return {
      ...document,
      chunks: chunks.rows.map((chunk) => ({
        ...chunk,
        preview: chunk.content.slice(0, 500),
      })),
    };
  }

  async upload(organizationId: string, userId: string, file: Express.Multer.File) {
    await this.requireDocumentManager(organizationId, userId);
    this.requireSupportedFile(file);

    const key = `${organizationId}/${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    await this.storage.put(key, file.buffer, file.mimetype);

    let documentId: string | undefined;
    try {
      const document = await this.db.query(
        `
          INSERT INTO documents(organization_id, filename, storage_key, mime_type, size_bytes)
          VALUES($1, $2, $3, $4, $5)
          RETURNING id, filename, mime_type, status, created_at
        `,
        [organizationId, file.originalname, key, file.mimetype, file.size],
      );

      documentId = document.rows[0].id;
      const detail = await this.detail(organizationId, userId, document.rows[0].id);
      this.jobs.enqueue(document.rows[0].id);
      return detail;
    } catch (error) {
      await this.storage.remove(key);
      if (documentId) await this.db.query('DELETE FROM documents WHERE id=$1', [documentId]);
      throw error;
    }
  }

  async reprocess(organizationId: string, userId: string, documentId: string) {
    await this.requireDocumentManager(organizationId, userId);
    await this.requireDocument(organizationId, documentId);

    await this.db.query("UPDATE documents SET status='processing', failure_reason=NULL WHERE id=$1", [documentId]);
    const detail = await this.detail(organizationId, userId, documentId);
    this.jobs.enqueue(documentId);
    return detail;
  }

  async remove(organizationId: string, userId: string, documentId: string) {
    await this.requireDocumentManager(organizationId, userId);
    const document = await this.requireDocument(organizationId, documentId);

    await this.db.query('DELETE FROM documents WHERE id=$1 AND organization_id=$2', [
      documentId,
      organizationId,
    ]);

    await this.storage.remove(document.storage_key);

    return { ok: true };
  }

  private async member(organizationId: string, userId: string) {
    const result = await this.db.query(
      'SELECT role FROM memberships WHERE organization_id=$1 AND user_id=$2',
      [organizationId, userId],
    );

    if (!result.rows[0]) {
      throw new BadRequestException('Organization access denied');
    }

    return result.rows[0] as { role: MemberRole };
  }

  private async requireDocumentManager(organizationId: string, userId: string) {
    const membership = await this.member(organizationId, userId);

    if (!['owner', 'admin'].includes(membership.role)) {
      throw new BadRequestException('Only admins can manage documents');
    }
  }

  private async requireDocument(organizationId: string, documentId: string) {
    const result = await this.db.query(
      `
        SELECT
          d.id,
          d.filename,
          d.storage_key,
          d.size_bytes,
          d.mime_type,
          d.status,
          d.failure_reason,
          d.created_at,
          COUNT(c.id)::int chunk_count
        FROM documents d
        LEFT JOIN document_chunks c ON c.document_id = d.id
        WHERE d.organization_id = $1
          AND d.id = $2
        GROUP BY d.id
      `,
      [organizationId, documentId],
    );

    if (!result.rows[0]) {
      throw new BadRequestException('Document not found');
    }

    return result.rows[0];
  }

  private requireSupportedFile(file: Express.Multer.File) {
    const hasSupportedMimeType = acceptedMimeTypes.includes(file.mimetype);
    const hasSupportedExtension = /\.(md|markdown|txt)$/i.test(file.originalname);

    if (!hasSupportedMimeType && !hasSupportedExtension) {
      throw new BadRequestException(
        'Only PDF, DOCX, Markdown, and text files are supported',
      );
    }
  }
}

@Controller('organizations/:organizationId/documents')
@UseGuards(AuthGuard)
export class DocumentsController {
  constructor(private documents: DocumentsService) {}

  @Get()
  list(@Param('organizationId') organizationId: string, @Req() req: AuthedRequest) {
    return this.documents.list(organizationId, req.user.sub);
  }

  @Get('failures')
  failures(@Param('organizationId') organizationId: string, @Req() req: AuthedRequest) {
    return this.documents.failures(organizationId, req.user.sub);
  }

  @Get(':documentId/preview')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  preview(
    @Param('organizationId') organizationId: string,
    @Param('documentId') documentId: string,
    @Req() req: AuthedRequest,
  ) {
    return this.documents.preview(organizationId, req.user.sub, documentId);
  }

  @Get(':documentId')
  detail(
    @Param('organizationId') organizationId: string,
    @Param('documentId') documentId: string,
    @Req() req: AuthedRequest,
  ) {
    return this.documents.detail(organizationId, req.user.sub, documentId);
  }

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  upload(
    @Param('organizationId') organizationId: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: AuthedRequest,
  ) {
    if (!file) {
      throw new BadRequestException('A file is required');
    }

    return this.documents.upload(organizationId, req.user.sub, file);
  }

  @Post(':documentId/reprocess')
  reprocess(
    @Param('organizationId') organizationId: string,
    @Param('documentId') documentId: string,
    @Req() req: AuthedRequest,
  ) {
    return this.documents.reprocess(organizationId, req.user.sub, documentId);
  }

  @Delete(':documentId')
  remove(
    @Param('organizationId') organizationId: string,
    @Param('documentId') documentId: string,
    @Req() req: AuthedRequest,
  ) {
    return this.documents.remove(organizationId, req.user.sub, documentId);
  }
}
