import PDFDocument from 'pdfkit';
import type { Store, Run, Task } from '../db/store';
import { roleLabel } from '../core/roles';

interface Streamable extends NodeJS.WritableStream {
  writable: boolean;
}

export async function buildPdf(run: Run, tasks: Task[], teamName: string | undefined, write: Streamable): Promise<void> {
  const doc = new PDFDocument({ margin: 54, size: 'A4' });
  doc.pipe(write as unknown as import('stream').Writable);
  doc.fontSize(20).font('Helvetica-Bold').text(run.title ?? 'AI Team Run');
  doc.moveDown(0.4);
  doc.fontSize(9).font('Helvetica').fillColor('#555');
  doc.text(`Run ${run.id} · ${run.status} · mode ${run.mode}${teamName ? ` · team ${teamName}` : ''}`);
  if (run.usage) {
    doc.text(`Tokens: ${run.usage.inputTokens} in / ${run.usage.outputTokens} out · Cost: $${(run.cost ?? 0).toFixed(4)}`);
  }
  doc.fillColor('#000');
  doc.moveDown();

  doc.fontSize(13).font('Helvetica-Bold').text('Prompt');
  doc.moveDown(0.3);
  doc.fontSize(10).font('Helvetica').text(run.prompt.slice(0, 4000), { paragraphGap: 4 });
  doc.moveDown();

  doc.fontSize(13).font('Helvetica-Bold').text('Workflow');
  doc.moveDown(0.3);
  for (const t of tasks.filter((x) => x.key !== 'plan')) {
    doc
      .fontSize(9)
      .font('Helvetica')
      .text(`• [${t.status}] ${t.title} — ${roleLabel(t.role)}${t.agentName ? ` (${t.agentName})` : ''} · ${t.providerName ?? 'n/a'} · $${(t.cost ?? 0).toFixed(4)}`);
  }
  doc.moveDown();

  if (run.kind === 'team') {
    for (const t of tasks.filter((x) => x.key !== 'plan' && x.output)) {
      section(doc, `${t.title} — ${roleLabel(t.role)}`, t.output!);
    }
  } else {
    for (const t of tasks.filter((x) => x.key.startsWith('c') && x.output)) {
      section(doc, `${t.title} (${t.model ?? ''}) — votes: ${t.vote ?? 0}`, t.output!);
    }
  }
  if (run.result) {
    section(doc, 'Final result', run.result);
  }
  doc.end();
  await new Promise<void>((resolve) => {
    write.on('finish', () => resolve());
    write.on('close', () => resolve());
  });
}

function section(doc: PDFKit.PDFDocument, title: string, body: string): void {
  doc.moveDown(0.6);
  doc.fontSize(12).font('Helvetica-Bold').text(title.slice(0, 120));
  doc.moveDown(0.2);
  doc.fontSize(9.5).font('Helvetica').text(mdToText(body).slice(0, 6000), { paragraphGap: 3 });
}

/** Very small markdown → plain text conversion for PDF rendering. */
export function mdToText(md: string): string {
  return md
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-•]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n');
}
