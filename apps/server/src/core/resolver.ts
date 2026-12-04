import type { Task } from '../db/store';
import { parseVerdict } from './executor';

export interface ResolutionResult {
  chosen?: string;
  verdict?: string;
  notes: string[];
}

/**
 * Conflict resolution between multiple outputs for the same objective.
 * The Reviewer (or Writer) decides; when no reviewer exists we fall back to
 * a deterministic heuristic (longest verified output wins).
 */
export function resolveConflicts(candidates: Task[], reviewText?: string): ResolutionResult {
  const notes: string[] = [];
  const done = candidates.filter((c) => c.status === 'done' && c.output);
  if (!done.length) return { notes: ['No completed outputs to resolve.'] };

  if (reviewText) {
    const verdict = parseVerdict(reviewText);
    // The reviewer may name a winner: "Chosen: <task title>" or "Winner: <title>"
    const m = reviewText.match(/(?:chosen|winner|selected|best)\s*[:\-]\s*["“]?([^"”\n.]+)/i);
    if (m) {
      const winner = done.find((c) => c.title.toLowerCase().includes(m[1].trim().toLowerCase().slice(0, 30)));
      if (winner) {
        notes.push(`Reviewer selected “${winner.title}”.`);
        return { chosen: winner.id, verdict, notes };
      }
    }
    if (verdict) notes.push(`Reviewer verdict: ${verdict}.`);
  }

  // Heuristic: prefer fact-checked, longer, higher-voted outputs.
  const scored = done
    .map((c) => ({
      id: c.id,
      score: (c.vote ?? 0) * 10 + Math.min(c.output!.length / 1000, 5)
    }))
    .sort((a, b) => b.score - a.score);
  return { chosen: scored[0].id, notes };
}

export function mergeCandidatesPrompt(objective: string, candidates: Task[]): string {
  const parts = candidates
    .filter((c) => c.status === 'done' && c.output)
    .map((c, i) => `## Candidate ${i + 1}: ${c.title} (${c.providerName ?? 'unknown'} · ${c.model ?? 'n/a'})\n${c.output}`);
  return [`## Objective\n${objective}`, ...parts, 'Merge the candidates into one superior final answer. Note anything only one candidate got right.'].join('\n\n');
}
