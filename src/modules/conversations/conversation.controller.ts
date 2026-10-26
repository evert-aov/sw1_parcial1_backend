import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { User } from '../auth/entities/user.entity';
import { ConversationService } from './conversation.service';
import { ChatSpeechDto, ChatSubmissionDto } from './conversation.dto';

/** API pública autenticada del chat grupal, independiente del transporte de inferencia. */
@Controller('conversations')
@UseGuards(JwtAuthGuard)
export class ConversationController {
  /** Recibe el caso de uso autorizado. */
  constructor(private readonly conversations: ConversationService) {}

  /** Lista proveedores registrados y disponibilidad sin hacer inferencias. */
  @Get('models')
  models() { return this.conversations.models(); }

  /** Entrega una página ordenada del historial compartido. */
  @Get(':diagramId/messages')
  history(@Param('diagramId', ParseUUIDPipe) id: string, @CurrentUser() user: User,
    @Query('before', new ParseIntPipe({ optional: true })) before?: number) {
    return this.conversations.history(id, user, before);
  }

  /** Acepta texto o un adjunto con una clave de idempotencia del cliente. */
  @Post(':diagramId/messages')
  submit(@Param('diagramId', ParseUUIDPipe) id: string, @CurrentUser() user: User, @Body() input: ChatSubmissionDto) {
    return this.conversations.submit(id, user, input);
  }

  /** Reencola un mensaje fallido conservando su identidad. */
  @Post(':diagramId/messages/:messageId/retry')
  retry(@Param('diagramId', ParseUUIDPipe) id: string, @Param('messageId', ParseUUIDPipe) messageId: string, @CurrentUser() user: User) {
    return this.conversations.retry(id, messageId, user);
  }

  /** Devuelve bytes privados con caché desactivada. */
  @Get(':diagramId/messages/:messageId/attachment')
  async attachment(@Param('diagramId', ParseUUIDPipe) id: string, @Param('messageId', ParseUUIDPipe) messageId: string,
    @CurrentUser() user: User, @Res() response: Response) {
    const asset = await this.conversations.attachment(id, messageId, user);
    response.setHeader('Content-Type', asset.mimeType);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.send(asset.data);
  }

  /** Sirve la voz de una respuesta a miembros autorizados con reproducción opcional por usuario. */
  @Post(':diagramId/messages/:messageId/speech')
  @HttpCode(200)
  async speech(@Param('diagramId', ParseUUIDPipe) id: string, @Param('messageId', ParseUUIDPipe) messageId: string,
    @CurrentUser() user: User, @Body() input: ChatSpeechDto, @Res() response: Response) {
    const asset = await this.conversations.speech(id, messageId, user, input);
    response.setHeader('Content-Type', 'audio/mpeg');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.send(asset.data);
  }

  /** Aplica una propuesta explícita, validando permiso de escritura y revisión base. */
  @Post(':diagramId/proposals/:proposalId/apply')
  apply(@Param('diagramId', ParseUUIDPipe) id: string, @Param('proposalId', ParseUUIDPipe) proposalId: string, @CurrentUser() user: User) {
    return this.conversations.apply(id, proposalId, user);
  }
}
