/**
 * Lightweight PII redaction applied to prompts before they leave the hub
 * when privacy.redactPii is enabled (globally or per project).
 */

const PATTERNS: Array<{ name: string; re: RegExp; replacement: string }> = [
  { name: 'email', re: /\b[\w.+-]+@[\w-]+\.[\w.-]{2,}\b/g, replacement: '[redacted-email]' },
  { name: 'credit_card', re: /\b(?:\d[ -]?){13,16}\b/g, replacement: '[redacted-card]' },
  { name: 'api_key', re: /\b(sk|rk|pk|ghp|gho|xoxb|xoxp|AIza|AKIA)[A-Za-z0-9_-]{10,}\b/g, replacement: '[redacted-key]' },
  { name: 'bearer', re: /\bBearer\s+[A-Za-z0-9._-]{16,}\b/g, replacement: 'Bearer [redacted]' },
  { name: 'phone', re: /\b(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/g, replacement: '[redacted-phone]' }
];

export interface RedactionResult {
  text: string;
  found: string[];
}

export function redactPii(text: string): RedactionResult {
  const found: string[] = [];
  let out = text;
  for (const p of PATTERNS) {
    if (p.re.test(out)) {
      found.push(p.name);
      out = out.replace(p.re, p.replacement);
    }
    p.re.lastIndex = 0;
  }
  return { text: out, found };
}
