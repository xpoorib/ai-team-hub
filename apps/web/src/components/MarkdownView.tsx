'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export function MarkdownView({ text }: { text: string }) {
  return (
    <div className="prose prose-sm prose-invert max-w-none prose-headings:font-semibold prose-headings:text-zinc-100 prose-p:text-zinc-300 prose-li:text-zinc-300 prose-strong:text-zinc-100 prose-code:rounded prose-code:bg-zinc-800 prose-code:px-1 prose-code:text-[13px] prose-pre:bg-zinc-950 prose-pre:border prose-pre:border-hub-border prose-th:text-zinc-300 prose-td:text-zinc-300 prose-a:text-indigo-400">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  );
}
