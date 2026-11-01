import {
  Header,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { User } from '../auth/entities/user.entity';
import { ConversationService } from './conversation.service';
import {
  ChatSpeechDto,
  ChatSubmissionDto,
  ChatSuggestionAcceptDto,
  ChatSuggestionRequestDto,
} from './conversation.dto';

/** API pública autenticada de conversación con Kanon (personal y grupal), independiente del motor de inferencia. */
@Controller('conversations')
@UseGuards(JwtAuthGuard)
export class ConversationController {
  /** Recibe el caso de uso autorizado. */
  constructor(private readonly conversations: ConversationService) {}

  /** Lista proveedores registrados y disponibilidad sin hacer inferencias. */
  @Get('models')
  models() {
    return this.conversations.models();
  }

  /** Entrega una página ordenada del historial grupal o personal. */
  @Get(':diagramId/messages')
  history(
    @Param('diagramId', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Query('before', new ParseIntPipe({ optional: true })) before?: number,
    @Query('scope') scope?: string,
  ) {
    return this.conversations.history(id, user, before, scope);
  }

  /** Acepta texto o un adjunto con una clave de idempotencia del cliente. */
  @Post(':diagramId/messages')
  submit(
    @Param('diagramId', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Body() input: ChatSubmissionDto,
  ) {
    return this.conversations.submit(id, user, input);
  }

  /** Reencola un mensaje fallido conservando su identidad. */
  @Post(':diagramId/messages/:messageId/retry')
  retry(
    @Param('diagramId', ParseUUIDPipe) id: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @CurrentUser() user: User,
    @Query('scope') scope?: string,
  ) {
    return this.conversations.retry(id, messageId, user, scope);
  }

  /** Devuelve bytes privados con caché desactivada. */
  @Get(':diagramId/messages/:messageId/attachment')
  async attachment(
    @Param('diagramId', ParseUUIDPipe) id: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @CurrentUser() user: User,
    @Query('scope') scope?: string,
    @Res() response?: Response,
  ) {
    const asset = await this.conversations.attachment(id, messageId, user, scope);
    response!.setHeader('Content-Type', asset.mimeType);
    response!.setHeader('Cache-Control', 'no-store');
    response!.setHeader('X-Content-Type-Options', 'nosniff');
    response!.send(asset.data);
  }

  /** Sirve la voz de una respuesta de Kanon a miembros autorizados. */
  @Post(':diagramId/messages/:messageId/speech')
  @HttpCode(200)
  async speech(
    @Param('diagramId', ParseUUIDPipe) id: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @CurrentUser() user: User,
    @Body() input: ChatSpeechDto,
    @Query('scope') scope?: string,
    @Res() response?: Response,
  ) {
    const asset = await this.conversations.speech(id, messageId, user, input, scope);
    response!.setHeader('Content-Type', 'audio/mpeg');
    response!.setHeader('Cache-Control', 'no-store');
    response!.setHeader('X-Content-Type-Options', 'nosniff');
    response!.send(asset.data);
  }

  /** Sirve el paquete privado de audio con frases sincronizadas, sin cambiar el historial. */
  @Post(':diagramId/messages/:messageId/speech-playback')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  speechPlayback(
    @Param('diagramId', ParseUUIDPipe) id: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @CurrentUser() user: User,
    @Body() input: ChatSpeechDto,
    @Query('scope') scope?: string,
  ) {
    return this.conversations.speechPlayback(id, messageId, user, input, scope);
  }

  /** Genera una sugerencia breve de Kanon sobre el estado actual del diagrama. */
  @Post(':diagramId/suggestions')
  @HttpCode(200)
  suggest(
    @Param('diagramId', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Body() input: ChatSuggestionRequestDto,
  ) {
    return this.conversations.suggest(id, user, input);
  }

  /** Acepta una sugerencia autónoma sembrándola en el chat personal del usuario. */
  @Post(':diagramId/suggestions/accept')
  @HttpCode(200)
  acceptSuggestion(
    @Param('diagramId', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Body() input: ChatSuggestionAcceptDto,
  ) {
    return this.conversations.acceptSuggestion(id, user, input);
  }

  /** Aplica una propuesta explícita, validando permiso de escritura y revisión base. */
  @Post(':diagramId/proposals/:proposalId/apply')
  apply(
    @Param('diagramId', ParseUUIDPipe) id: string,
    @Param('proposalId', ParseUUIDPipe) proposalId: string,
    @CurrentUser() user: User,
    @Query('scope') scope?: string,
  ) {
    return this.conversations.apply(id, proposalId, user, scope);
  }
}
