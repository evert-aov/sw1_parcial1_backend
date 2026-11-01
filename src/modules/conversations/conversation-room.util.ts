import { createHash } from 'crypto';
import type { ChatScope } from './conversation.dto';

const PERSONAL_NAMESPACE_BYTES = Buffer.from('6ba7b8109dad11d180b400c04fd430c8', 'hex');

/**
 * Deriva un identificador determinista RFC 4122 UUIDv5 para aislar la sala
 * personal de cada usuario sobre un diagrama sin compartir su historial.
 */
export function resolveConversationRoomId(
  diagramId: string,
  userId: string,
  scope: ChatScope = 'group',
): string {
  if (scope !== 'personal') {
    return diagramId;
  }
  const digest = createHash('sha1')
    .update(PERSONAL_NAMESPACE_BYTES)
    .update(`personal:${diagramId}:${userId}`, 'utf8')
    .digest();
  const bytes = Buffer.from(digest.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

/** Normaliza el ámbito recibido por query o cuerpo al contrato soportado. */
export function normalizeChatScope(scope?: string | null): ChatScope {
  return scope === 'personal' ? 'personal' : 'group';
}
