import { BANNED_WORDS } from '@rayon/shared';
import { bad } from './errors';

const ALLOWED = /^[\p{L}\p{N} _.-]+$/u;
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '@': 'a', $: 's' };

export function containsBanned(text: string): boolean {
  const low = text.toLowerCase();
  const norm = low.replace(/[0134@$]/g, (ch) => LEET[ch] ?? ch).replace(/[^\p{L}\p{N}]/gu, '');
  return BANNED_WORDS.some((w) => low.includes(w) || norm.includes(w));
}

export function cleanName(raw: string, min: number, max: number, label: string): string {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length < min || name.length > max) {
    throw bad('bad_name', `${label}: от ${min} до ${max} символов`);
  }
  if (!ALLOWED.test(name)) {
    throw bad('bad_name', `${label}: только буквы, цифры, пробел, _ . -`);
  }
  if (containsBanned(name)) {
    throw bad('banned_word', `${label}: недопустимое слово`);
  }
  return name;
}
