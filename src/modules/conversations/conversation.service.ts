import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DiagramService } from '../diagrams/services/diagram.service';
import { User } from '../auth/entities/user.entity';
import { CollaborationGateway } from '../projects/gateways/collaboration.gateway';
import { ProjectMemberRepository } from '../projects/repositories/project-member.repository';
import { AiServiceClient } from './ai-service.client';
import { ChatProposal, ChatSpeechDto, ChatSubmissionDto } from './conversation.dto';
import { parseProposalAst } from './proposal-ast.adapter';

/** Casos de uso autorizados; FastAPI es dueño del historial y NestJS del documento. */
@Injectable()
export class ConversationService {
  /** Inyecta puertos de documento, identidad, colaboración e IA. */
  constructor(private readonly diagrams: DiagramService, private readonly ai: AiServiceClient,
    private readonly collaboration: CollaborationGateway, private readonly members: ProjectMemberRepository) {}

  /** Verifica pertenencia antes de cualquier consulta o modificación de una conversación. */
  async authorize(diagramId: string, user: User) {
    const diagram = await this.diagrams.findOne(diagramId, user.id);
    if (!diagram.projectId) throw new NotFoundException('Conversation requires a project diagram');
    return diagram;
  }

  /** Consulta capacidades sin enviar secretos ni valores de configuración privados. */
  models() { return this.ai.request('/internal/models'); }

  /** Recupera historial paginado luego de revalidar los permisos actuales. */
  async history(diagramId: string, user: User, before?: number) {
    await this.authorize(diagramId, user);
    return this.ai.request(`/internal/conversations/${diagramId}?limit=100${before ? `&before=${before}` : ''}`);
  }

  /** Publica con identidad del JWT y una instantánea persistida del diagrama. */
  async submit(diagramId: string, user: User, input: ChatSubmissionDto) {
    await this.authorize(diagramId, user);
    await this.collaboration.flushAutoSave(diagramId);
    const diagram = await this.authorize(diagramId, user);
    const role = await this.members.findRole(diagram.projectId, user.id);
    return this.ai.request(`/internal/conversations/${diagramId}/messages`, 'POST', {
      ...input, sender: { userId: user.id, displayName: user.fullName, role: role || 'OWNER' },
      diagram: { type: diagram.type, defaultLineStyle: diagram.defaultLineStyle, nodes: diagram.nodes, connections: diagram.connections },
      diagramRevision: new Date(diagram.updatedAt).toISOString(),
    });
  }

  /** Reintenta el turno original; FastAPI valida adicionalmente que pertenezca al autor. */
  async retry(diagramId: string, messageId: string, user: User) {
    await this.authorize(diagramId, user);
    return this.ai.request(`/internal/conversations/${diagramId}/messages/${messageId}/retry?user_id=${user.id}`, 'POST');
  }

  /** Sirve medios exclusivamente a miembros autorizados, nunca mediante URL pública. */
  async attachment(diagramId: string, messageId: string, user: User) {
    await this.authorize(diagramId, user);
    return this.ai.attachment(`/internal/conversations/${diagramId}/messages/${messageId}/attachment`);
  }

  /** Revalida acceso antes de sintetizar una respuesta de la sala; no modifica mensajes ni el AST. */
  async speech(diagramId: string, messageId: string, user: User, input: ChatSpeechDto) {
    await this.authorize(diagramId, user);
    return this.ai.attachment(`/internal/conversations/${diagramId}/messages/${messageId}/speech`, 'POST', input, 40000);
  }

  /** Valida una propuesta y la aplica con revisión y recibo transaccional de idempotencia. */
  async apply(diagramId: string, proposalId: string, user: User) {
    await this.authorize(diagramId, user);
    const proposal = await this.ai.request<ChatProposal>(`/internal/conversations/${diagramId}/proposals/${proposalId}`);
    const ast = await parseProposalAst(proposal.ast);
    await this.collaboration.flushAutoSave(diagramId);
    if (this.collaboration.hasForeignNodeLocks(diagramId, user.id)) throw new ConflictException('Diagram contains nodes being edited');
    const result = await this.diagrams.saveAst(diagramId, ast, user.id, { expectedRevision: proposal.baseRevision, proposalId });
    this.collaboration.notifyDocumentChanged(diagramId);
    // El recibo SQL permite repetir esta confirmación tras una caída de MongoDB.
    await this.ai.request(`/internal/conversations/${diagramId}/proposals/${proposalId}/applied`, 'POST');
    return result;
  }
}
