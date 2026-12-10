import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { StorageService } from './storage.service';

type FailedUpload = {
  id: string;
  organization_id: string;
  filename: string;
  storage_key: string;
  failure_reason?: string;
};

@Injectable()
export class FailedUploadsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(FailedUploadsService.name);
  private readonly notices = new Map<string, { organizationId: string; id: string; filename: string; reason: string; expiresAt: number }>();
  private timer?: ReturnType<typeof setInterval>;
  private cleaning = false;

  constructor(private db: DatabaseService, private storage: StorageService) {}

  async onApplicationBootstrap() {
    await this.cleanup();
    // Retry cleanup if storage or the database was temporarily unavailable.
    this.timer = setInterval(() => void this.cleanup(), 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  list(organizationId: string) {
    this.prune();
    return [...this.notices.values()]
      .filter((notice) => notice.organizationId === organizationId)
      .map(({ id, filename, reason }) => ({ id, filename, reason }));
  }

  async discard(document: FailedUpload, reason: string) {
    this.prune();
    if (!this.notices.has(document.id)) {
      if (this.notices.size >= 1000) this.notices.delete(this.notices.keys().next().value!);
      this.notices.set(document.id, {
        organizationId: document.organization_id,
        id: document.id,
        filename: document.filename,
        reason: reason.replace(/reprocess this document/gi, 'upload the document again').replace(/ No new upload is needed\./g, ''),
        expiresAt: Date.now() + 15 * 60_000,
      });
    }
    // Delete the file first, keeping a retryable record if storage is unavailable.
    await this.storage.remove(document.storage_key);
    await this.db.query("DELETE FROM documents WHERE id=$1 AND status='failed'", [document.id]);
  }

  private prune() {
    for (const [id, notice] of this.notices) {
      if (notice.expiresAt <= Date.now()) this.notices.delete(id);
    }
  }

  private async cleanup() {
    if (this.cleaning) return;
    this.cleaning = true;
    try {
      const result = await this.db.query("SELECT id, organization_id, filename, storage_key, failure_reason FROM documents WHERE status='failed'");
      for (const document of result.rows) {
        try {
          await this.discard(document, document.failure_reason || 'Document processing failed. Please try uploading the file again.');
        } catch {
          this.logger.warn(`Cleanup will be retried for failed upload ${document.id}`);
        }
      }
    } catch {
      this.logger.warn('Failed upload cleanup will be retried');
    } finally {
      this.cleaning = false;
    }
  }
}
