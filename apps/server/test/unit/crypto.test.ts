import { describe, expect, it } from 'vitest';
import { encryptSecret, decryptSecret, maskSecret } from '../../src/util/crypto';
import { redactPii } from '../../src/util/redact';

describe('secret encryption', () => {
  const secret = 'test-secret-0123456789abcdef0123';

  it('roundtrips API keys', () => {
    const key = 'sk-proj-abc123def456ghi789';
    expect(decryptSecret(encryptSecret(key, secret), secret)).toBe(key);
  });

  it('produces different ciphertext per call', () => {
    const a = encryptSecret('same', secret);
    const b = encryptSecret('same', secret);
    expect(a).not.toBe(b);
  });

  it('fails when the app secret differs (auth tag mismatch)', () => {
    const enc = encryptSecret('value', secret);
    expect(() => decryptSecret(enc, 'different-secret')).toThrow();
  });

  it('fails on tampered ciphertext', () => {
    const enc = encryptSecret('value', secret);
    const parts = enc.split(':');
    parts[3] = parts[3].slice(0, -2) + 'xx';
    expect(() => decryptSecret(parts.join(':'), secret)).toThrow();
  });

  it('masks secrets for display', () => {
    expect(maskSecret('sk-proj-abcdefgh1234')).toBe('sk-…1234');
    expect(maskSecret('')).toBe('');
  });
});

describe('PII redaction', () => {
  it('redacts emails, keys, cards and phones', () => {
    const { text, found } = redactPii(
      'Contact jane.doe@example.com or +1 415 555 2671. Card 4111 1111 1111 1111. Key sk-proj-abc123def456.'
    );
    expect(found).toContain('email');
    expect(found).toContain('phone');
    expect(found).toContain('credit_card');
    expect(found).toContain('api_key');
    expect(text).not.toContain('jane.doe@example.com');
    expect(text).toContain('[redacted-email]');
    expect(text).toContain('[redacted-card]');
    expect(text).toContain('[redacted-key]');
  });

  it('leaves normal text untouched', () => {
    const { text, found } = redactPii('Deploy the dashboard to three regions by Friday.');
    expect(text).toBe('Deploy the dashboard to three regions by Friday.');
    expect(found).toHaveLength(0);
  });
});
