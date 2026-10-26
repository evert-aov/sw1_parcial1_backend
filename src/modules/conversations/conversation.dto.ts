import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';

/** Adjunto acotado; FastAPI verifica además MIME, base64 y tamaño binario. */
export class ChatAttachmentDto {
  @IsIn(['image', 'audio']) kind: 'image' | 'audio';
  @IsString() @MaxLength(100) mimeType: string;
  @IsString() @MaxLength(7_000_000) data: string;
  @IsOptional() @IsString() @MaxLength(160) name?: string;
}

/** Entrada pública: identidad y snapshot se obtienen exclusivamente del servidor. */
export class ChatSubmissionDto {
  @IsUUID() clientMessageId: string;
  @IsString() @MaxLength(12000) content: string;
  @IsIn(['ollama', 'vertex']) provider: 'ollama' | 'vertex';
  @IsBoolean() askAssistant: boolean;
  @IsOptional() @ValidateNested() @Type(() => ChatAttachmentDto) attachment?: ChatAttachmentDto;
}

export interface ChatProposal {
  id: string;
  status: 'pending' | 'applied';
  baseRevision: string;
  ast: Record<string, unknown>;
  summary: string;
}

/** Solicita voz de una respuesta existente sin aceptar texto arbitrario ni identidad del cliente. */
export class ChatSpeechDto {
  @IsIn(['sofia', 'marcelo']) voice: 'sofia' | 'marcelo';
}
