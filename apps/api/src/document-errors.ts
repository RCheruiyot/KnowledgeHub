export type ProcessingStage = 'storage' | 'extraction' | 'embedding' | 'indexing';

// Store actionable messages, never raw provider errors (which may contain credentials).
export function processingFailureReason(error: unknown, stage: ProcessingStage): string {
  const detail = error as { status?: number; code?: string; message?: string; error?: { code?: string } } | null;
  const code = detail?.code || detail?.error?.code;

  if (stage === 'embedding') {
    if (code === 'credit_balance_exhausted' || code === 'insufficient_quota') {
      return 'The AI service has no available API credits or quota. Ask a workspace admin to check API billing, then upload the document again.';
    }
    if (detail?.message === 'OPENAI_API_KEY is required for document processing and chat') {
      return 'The AI service is not configured. Ask a workspace admin to configure the API key, then upload the document again.';
    }
    if (detail?.status === 401 || detail?.status === 403) {
      return 'The AI service rejected the API credentials or permissions. Ask a workspace admin to check the API configuration, then upload the document again.';
    }
    if (detail?.status === 429) {
      return 'The AI service is temporarily rate limited. Wait a few minutes, then upload the document again.';
    }
    return 'The AI service could not prepare this document for search. Try uploading it again. If the problem continues, ask a workspace admin to check the AI service.';
  }
  if (stage === 'storage') {
    return 'The uploaded file could not be read from storage. Try uploading it again. If the problem continues, ask a workspace admin to check document storage.';
  }
  if (stage === 'extraction') {
    return detail?.message === 'No extractable text was found in this document'
      ? 'No readable text was found. Scanned PDFs need text recognition (OCR) first. Upload a version with selectable text or a text file.'
      : 'Text could not be extracted from this file. It may be damaged, password protected, or unsupported. Try exporting a new PDF, DOCX, or text file and uploading it.';
  }
  return 'The document could not be saved to the search index. Try uploading it again. If the problem continues, ask a workspace admin to check the database.';
}
