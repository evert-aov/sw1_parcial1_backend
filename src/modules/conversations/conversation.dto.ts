import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export type ChatScope = 'group' | 'personal';
export type ChatChannel = 'chat' | 'call';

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
  @IsOptional() @IsBoolean() askAssistant?: boolean;
  @IsOptional() @IsIn(['group', 'personal']) scope?: ChatScope;
  @IsOptional() @IsIn(['chat', 'call']) channel?: ChatChannel;
  @IsOptional() @IsIn(['es', 'en']) language?: 'es' | 'en';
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
  @IsIn(['marcelo']) voice: 'marcelo' = 'marcelo';
}

/** Hallazgo estructural local detectado antes de solicitar redacción breve a Kanon. */
export class SuggestionFindingDto {
  @IsOptional() @IsString() @MaxLength(80) code?: string;
  @IsOptional() @IsString() @MaxLength(80) ruleId?: string;
  @IsOptional() @IsString() @MaxLength(140) title?: string;
  @IsOptional() @IsString() @MaxLength(500) detail?: string;
  @IsOptional() @IsIn(['info', 'warning']) severity?: 'info' | 'warning';
  @IsOptional() @IsArray() @IsString({ each: true }) elementIds?: string[];
}

/** Solicita una sugerencia proactiva breve sobre el diagrama actual sin persistirla en el chat. */
export class ChatSuggestionRequestDto {
  @IsOptional() @IsIn(['ollama', 'vertex']) provider?: 'ollama' | 'vertex';
  @IsOptional() @IsUUID() clientSuggestionId?: string;
  @IsOptional() @IsString() diagramType?: string;
  @IsOptional() @IsIn(['es', 'en']) language?: 'es' | 'en';
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => SuggestionFindingDto)
  findings?: SuggestionFindingDto[];
}

/** Siembra una sugerencia aceptada de forma idempotente en el chat personal o grupal del usuario. */
export class ChatSuggestionAcceptDto {
  @IsUUID() clientSuggestionId: string;
  @IsString() @MaxLength(140) title: string;
  @IsString() @MaxLength(2000) summary: string;
  @IsOptional() @IsIn(['es', 'en']) language?: 'es' | 'en';
  @IsOptional() @IsIn(['group', 'personal']) scope?: ChatScope;
}
