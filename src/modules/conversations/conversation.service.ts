import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DiagramService } from '../diagrams/services/diagram.service';
import { User } from '../auth/entities/user.entity';
import { CollaborationGateway } from '../projects/gateways/collaboration.gateway';
import { ProjectMemberRepository } from '../projects/repositories/project-member.repository';
import { AiServiceClient } from './ai-service.client';
import {
  ChatProposal,
  ChatScope,
  ChatSpeechDto,
  ChatSubmissionDto,
  ChatSuggestionAcceptDto,
  ChatSuggestionRequestDto,
} from './conversation.dto';
import { normalizeChatScope, resolveConversationRoomId } from './conversation-room.util';
import { parseProposalAst } from './proposal-ast.adapter';

/** Casos de uso autorizados; FastAPI es dueño del historial y NestJS del documento. */
@Injectable()
export class ConversationService {
  /** Inyecta puertos de documento, identidad, colaboración e IA. */
  constructor(
    private readonly diagrams: DiagramService,
    private readonly ai: AiServiceClient,
    private readonly collaboration: CollaborationGateway,
    private readonly members: ProjectMemberRepository,
  ) {}

  /** Verifica pertenencia antes de cualquier consulta o modificación de una conversación. */
  async authorize(diagramId: string, user: User) {
    const diagram = await this.diagrams.findOne(diagramId, user.id);
    if (!diagram.projectId) throw new NotFoundException('Conversation requires a project diagram');
    return diagram;
  }

  /** Consulta capacidades sin enviar secretos ni valores de configuración privados. */
  models() {
    return this.ai.request('/internal/models');
  }

  /** Recupera historial paginado del ámbito grupal o personal tras revalidar permisos. */
  async history(diagramId: string, user: User, before?: number, rawScope?: string) {
    await this.diagrams.authorizeRead(diagramId, user.id);
    const roomId = resolveConversationRoomId(diagramId, user.id, normalizeChatScope(rawScope));
    return this.ai.request(
      `/internal/conversations/${roomId}?limit=100${before ? `&before=${before}` : ''}`,
    );
  }

  /** Publica con identidad del JWT y una instantánea persistida del diagrama en el ámbito indicado. */
  async submit(diagramId: string, user: User, input: ChatSubmissionDto) {
    const scope: ChatScope = normalizeChatScope(input.scope);
    const channel = input.channel === 'call' ? 'call' : 'chat';
    await this.diagrams.authorizeRead(diagramId, user.id);
    await this.collaboration.flushAutoSave(diagramId);
    const diagram = await this.authorize(diagramId, user);
    const role = await this.members.findRole(diagram.projectId, user.id);
    const roomId = resolveConversationRoomId(diagramId, user.id, scope);
    return this.ai.request(`/internal/conversations/${roomId}/messages`, 'POST', {
      ...input,
      scope,
      channel,
      enforceMention: scope === 'group',
      askAssistant: scope === 'personal' ? true : (input.askAssistant ?? true),
      sender: { userId: user.id, displayName: user.fullName, role: role || 'OWNER' },
      diagram: {
        type: diagram.type,
        defaultLineStyle: diagram.defaultLineStyle,
        nodes: diagram.nodes,
        connections: diagram.connections,
      },
      diagramRevision: new Date(diagram.updatedAt).toISOString(),
    });
  }

  /** Reintenta el turno original en la sala correspondiente; FastAPI valida que pertenezca al autor. */
  async retry(diagramId: string, messageId: string, user: User, rawScope?: string) {
    await this.diagrams.authorizeRead(diagramId, user.id);
    const roomId = resolveConversationRoomId(diagramId, user.id, normalizeChatScope(rawScope));
    return this.ai.request(
      `/internal/conversations/${roomId}/messages/${messageId}/retry?user_id=${user.id}`,
      'POST',
    );
  }

  /** Sirve medios exclusivamente a miembros autorizados, nunca mediante URL pública. */
  async attachment(diagramId: string, messageId: string, user: User, rawScope?: string) {
    await this.diagrams.authorizeRead(diagramId, user.id);
    const roomId = resolveConversationRoomId(diagramId, user.id, normalizeChatScope(rawScope));
    return this.ai.attachment(`/internal/conversations/${roomId}/messages/${messageId}/attachment`);
  }

  /** Revalida acceso antes de sintetizar una respuesta de Kanon; no modifica mensajes ni el AST. */
  async speech(
    diagramId: string,
    messageId: string,
    user: User,
    input: ChatSpeechDto,
    rawScope?: string,
  ) {
    await this.diagrams.authorizeRead(diagramId, user.id);
    const roomId = resolveConversationRoomId(diagramId, user.id, normalizeChatScope(rawScope));
    return this.ai.attachment(
      `/internal/conversations/${roomId}/messages/${messageId}/speech`,
      'POST',
      input,
      40000,
    );
  }

  /** Entrega audio y alineación temporal de Kanon tras comprobar el ámbito y acceso. */
  async speechPlayback(diagramId: string, messageId: string, user: User, input: ChatSpeechDto, rawScope?: string) {
    await this.diagrams.authorizeRead(diagramId, user.id);
    const roomId = resolveConversationRoomId(diagramId, user.id, normalizeChatScope(rawScope));
    return this.ai.request(`/internal/conversations/${roomId}/messages/${messageId}/speech-playback`,
      'POST', input, 40000);
  }

  /** Evalúa de forma ligera el diagrama actual para sugerencias proactivas sin escribir en el chat. */
  async suggest(diagramId: string, user: User, input: ChatSuggestionRequestDto) {
    await this.diagrams.authorizeRead(diagramId, user.id);
    await this.collaboration.flushAutoSave(diagramId);
    const diagram = await this.authorize(diagramId, user);
    const role = await this.members.findRole(diagram.projectId, user.id);
    const projectMembers = await this.members.findByProjectId(diagram.projectId);
    const hasMultipleCollaborators = (projectMembers?.length || 0) > 1;
    const provider = input.provider || 'ollama';
    const findings = (input.findings || []).map((f) => ({
      code: f.code || f.ruleId || 'structural_finding',
      message: f.detail ? `${f.title || f.code || f.ruleId}: ${f.detail}` : f.title || f.code || f.ruleId || 'finding',
    }));
    const result = await this.ai.request<{
      shouldSuggest?: boolean;
      title?: string;
      summary?: string;
      starterPrompt?: string;
    }>(`/internal/conversations/${diagramId}/suggestions`, 'POST', {
      sender: {
        userId: user.id,
        displayName: user.fullName || user.email || 'Usuario',
        role: role || 'editor',
      },
      provider,
      language: input.language || 'es',
      hasMultipleCollaborators,
      findings,
      diagram: {
        type: diagram.type,
        defaultLineStyle: diagram.defaultLineStyle,
        nodes: diagram.nodes,
        connections: diagram.connections,
      },
    });

    if (result && result.shouldSuggest && result.summary) {
      return {
        suggestion: {
          id: input.clientSuggestionId || crypto.randomUUID(),
          diagramId,
          title: result.title || 'Sugerencia de Kanon',
          summary: result.summary,
          severity: 'info',
          createdAt: new Date().toISOString(),
        },
      };
    }
    return { suggestion: null };
  }

  /** Siembra una sugerencia aceptada de forma idempotente en el chat personal o grupal del usuario. */
  async acceptSuggestion(diagramId: string, user: User, input: ChatSuggestionAcceptDto) {
    await this.diagrams.authorizeRead(diagramId, user.id);
    const diagram = await this.authorize(diagramId, user);
    const role = await this.members.findRole(diagram.projectId, user.id);
    const targetScope: ChatScope = input.scope === 'group' ? 'group' : 'personal';
    const roomId = resolveConversationRoomId(diagramId, user.id, targetScope);
    return this.ai.request(
      `/internal/conversations/${roomId}/suggestions/accept`,
      'POST',
      {
        clientSuggestionId: input.clientSuggestionId,
        sender: {
          userId: user.id,
          displayName: user.fullName || (user as any).name || user.email || 'Developer',
          role: role || 'COLLABORATOR',
        },
        title: input.title,
        summary: input.summary,
        language: input.language,
        scope: targetScope,
      },
    );
  }

  /** Valida una propuesta grupal o personal y la aplica con revisión y recibo transaccional. */
  async apply(diagramId: string, proposalId: string, user: User, rawScope?: string) {
    await this.diagrams.authorizeRead(diagramId, user.id);
    const roomId = resolveConversationRoomId(diagramId, user.id, normalizeChatScope(rawScope));
    const proposal = await this.ai.request<ChatProposal>(
      `/internal/conversations/${roomId}/proposals/${proposalId}`,
    );
    const ast = await parseProposalAst(proposal.ast);
    await this.collaboration.flushAutoSave(diagramId);
    if (this.collaboration.hasForeignNodeLocks(diagramId, user.id)) {
      throw new ConflictException('Diagram contains nodes being edited');
    }
    const result = await this.diagrams.saveAst(diagramId, ast, user.id, {
      expectedRevision: proposal.baseRevision,
      proposalId,
    });
    this.collaboration.notifyDocumentChanged(diagramId);
    // El recibo SQL permite repetir esta confirmación tras una caída de MongoDB.
    await this.ai.request(
      `/internal/conversations/${roomId}/proposals/${proposalId}/applied`,
      'POST',
    );
    return result;
  }
}
