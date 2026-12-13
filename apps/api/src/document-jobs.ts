import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import mammoth = require('mammoth');
import pdf = require('pdf-parse');
import { DatabaseService } from './database.service';
import { OpenAIService } from './openai.service';
import { StorageService } from './storage.service';
import { processingFailureReason, ProcessingStage } from './document-errors';
import { FailedUploadsService } from './failed-uploads';

@Injectable()
export class DocumentProcessorService {
  constructor(
    private db: DatabaseService,
    private storage: StorageService,
    private ai: OpenAIService,
    private failedUploads: FailedUploadsService,
  ) {}

  async process(documentId: string) {
    const result = await this.db.query(
      `
        SELECT id, organization_id, filename, storage_key, mime_type
        FROM documents
        WHERE id = $1
      `,
      [documentId],
    );
    const document = result.rows[0];

    // The document may have been deleted while its job was waiting.
    if (!document) {
      return;
    }

    let stage: ProcessingStage = 'storage';
    try {
      const buffer = await this.storage.get(document.storage_key);
      stage = 'extraction';
      const text = await extractText(buffer, document.mime_type);
      const chunks = splitIntoChunks(text);

      if (chunks.length === 0) {
        throw new Error('No extractable text was found in this document');
      }

      stage = 'embedding';
      const embeddings = await this.ai.embed(chunks);
      stage = 'indexing';
      const client = await this.db.connect();

      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM document_chunks WHERE document_id=$1', [documentId]);

        for (let index = 0; index < chunks.length; index += 1) {
          await client.query(
            `
              INSERT INTO document_chunks(document_id, content, chunk_index, embedding)
              VALUES($1, $2, $3, $4::vector)
            `,
            [documentId, chunks[index], index, `[${embeddings[index].join(',')}]`],
          );
        }

        await client.query("UPDATE documents SET status='ready', failure_reason=NULL WHERE id=$1", [documentId]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      const reason = processingFailureReason(error, stage);
      // Reprocessing rolls back atomically. Keep the previous searchable version on failure.
      const restored = await this.db.query(
        `UPDATE documents SET status='ready', failure_reason=$2 WHERE id=$1
         AND EXISTS (SELECT 1 FROM document_chunks WHERE document_id=$1)`,
        [documentId, reason],
      );
      if (restored.rowCount) throw error;
      await this.db.query("UPDATE documents SET status='failed', failure_reason=$2 WHERE id=$1", [
        documentId,
        reason,
      ]);
      try {
        await this.failedUploads.discard(document, reason);
      } catch {
        // The cleanup service retries failed deletions without repeating AI requests.
      }
      throw error;
    }
  }
}

@Injectable()
export class DocumentJobsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DocumentJobsService.name);
  private readonly queue: string[] = [];
  private readonly queuedDocumentIds = new Set<string>();
  private isWorking = false;

  constructor(
    private db: DatabaseService,
    private processor: DocumentProcessorService,
  ) {}

  async onApplicationBootstrap() {
    const documents = await this.db.query(
      "SELECT id FROM documents WHERE status='processing' ORDER BY created_at ASC",
    );

    for (const document of documents.rows) {
      this.enqueue(document.id);
    }
  }

  enqueue(documentId: string) {
    if (this.queuedDocumentIds.has(documentId)) {
      return;
    }

    this.queuedDocumentIds.add(documentId);
    this.queue.push(documentId);
    setImmediate(() => void this.work());
  }

  private async work() {
    if (this.isWorking) {
      return;
    }

    this.isWorking = true;

    try {
      while (this.queue.length > 0) {
        const documentId = this.queue.shift();

        if (!documentId) {
          continue;
        }

        try {
          await this.processor.process(documentId);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.error(`Document ${documentId} failed: ${message}`);
        } finally {
          this.queuedDocumentIds.delete(documentId);
        }
      }
    } finally {
      this.isWorking = false;
    }
  }
}

export async function extractText(buffer: Buffer, mimeType: string) {
  if (mimeType === 'application/pdf') {
    // PDF.js expects Uint8Array slicing semantics; Buffer.slice() returns a view.
    // pdf-parse's older type definitions only declare Buffer input.
    return (await pdf(new Uint8Array(buffer) as Buffer)).text;
  }

  if (mimeType.includes('wordprocessingml')) {
    return (await mammoth.extractRawText({ buffer })).value;
  }

  return buffer.toString('utf8');
}

function splitIntoChunks(text: string) {
  const size = 1400;
  const overlap = 200;
  const cleanText = text.replace(/\s+/g, ' ').trim();
  const chunks: string[] = [];

  for (let start = 0; start < cleanText.length; start += size - overlap) {
    chunks.push(cleanText.slice(start, start + size));
  }

  return chunks.filter(Boolean);
}
