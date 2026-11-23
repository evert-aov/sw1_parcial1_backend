import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectTask, ProjectTaskStatus } from '../entities/project-task.entity';
import { ProjectReview, ProjectReviewOutcome } from '../entities/project-review.entity';

export interface ProjectManagementSummary {
  projectId: string;
  metrics: {
    totalTasks: number;
    completedTasks: number;
    inProgressTasks: number;
    completionPercent: number;
    totalEstimatedHours: number;
    overdueTasks: number;
    totalReviews: number;
    approvedReviews: number;
  };
  tasks: ProjectTask[];
  reviews: ProjectReview[];
}

/**
 * Servicio de Gestión de Proyectos CASE (§12.4.3):
 * tareas, estimaciones, fechas planificadas vs. reales y actas de revisión.
 */
@Injectable()
export class ProjectManagementService {
  constructor(
    @InjectRepository(ProjectTask)
    private readonly taskRepo: Repository<ProjectTask>,
    @InjectRepository(ProjectReview)
    private readonly reviewRepo: Repository<ProjectReview>,
  ) {}

  async getProjectManagementSummary(projectId: string): Promise<ProjectManagementSummary> {
    const [tasks, reviews] = await Promise.all([
      this.taskRepo.find({ where: { projectId }, order: { createdAt: 'DESC' } }),
      this.reviewRepo.find({ where: { projectId }, order: { createdAt: 'DESC' } }),
    ]);

    const today = new Date().toISOString().slice(0, 10);
    const completedTasks = tasks.filter((t) => t.status === 'done').length;
    const inProgressTasks = tasks.filter((t) => t.status === 'in_progress' || t.status === 'review').length;
    const totalEstimatedHours = tasks.reduce((s, t) => s + (Number(t.estimatedHours) || 0), 0);
    const overdueTasks = tasks.filter(
      (t) => t.status !== 'done' && t.plannedEnd && t.plannedEnd < today,
    ).length;

    return {
      projectId,
      metrics: {
        totalTasks: tasks.length,
        completedTasks,
        inProgressTasks,
        completionPercent: tasks.length > 0 ? Math.round((completedTasks / tasks.length) * 100) : 0,
        totalEstimatedHours: Math.round(totalEstimatedHours * 10) / 10,
        overdueTasks,
        totalReviews: reviews.length,
        approvedReviews: reviews.filter((r) => r.outcome === 'approved').length,
      },
      tasks,
      reviews,
    };
  }

  async createTask(
    projectId: string,
    payload: {
      title: string;
      description?: string;
      diagramId?: string;
      assigneeName?: string;
      status?: ProjectTaskStatus;
      estimatedHours?: number;
      plannedStart?: string;
      plannedEnd?: string;
    },
  ): Promise<ProjectTask> {
    const entity = this.taskRepo.create({
      projectId,
      diagramId: payload.diagramId || null,
      title: payload.title.trim(),
      description: payload.description?.trim() || null,
      assigneeName: payload.assigneeName?.trim() || null,
      status: payload.status || 'todo',
      estimatedHours: payload.estimatedHours ?? 4,
      plannedStart: payload.plannedStart || null,
      plannedEnd: payload.plannedEnd || null,
      actualStart: payload.status === 'in_progress' ? new Date().toISOString().slice(0, 10) : null,
      actualEnd: payload.status === 'done' ? new Date().toISOString().slice(0, 10) : null,
    });
    return this.taskRepo.save(entity);
  }

  async updateTask(
    projectId: string,
    taskId: string,
    payload: {
      title?: string;
      description?: string | null;
      assigneeName?: string | null;
      status?: ProjectTaskStatus;
      estimatedHours?: number;
      plannedStart?: string | null;
      plannedEnd?: string | null;
      actualStart?: string | null;
      actualEnd?: string | null;
    },
  ): Promise<ProjectTask> {
    const task = await this.taskRepo.findOne({ where: { id: taskId, projectId } });
    if (!task) throw new NotFoundException('Tarea no encontrada');

    if (payload.title !== undefined) task.title = payload.title.trim();
    if (payload.description !== undefined) task.description = payload.description?.trim() || null;
    if (payload.assigneeName !== undefined) task.assigneeName = payload.assigneeName?.trim() || null;
    if (payload.estimatedHours !== undefined) task.estimatedHours = payload.estimatedHours;
    if (payload.plannedStart !== undefined) task.plannedStart = payload.plannedStart;
    if (payload.plannedEnd !== undefined) task.plannedEnd = payload.plannedEnd;
    if (payload.actualStart !== undefined) task.actualStart = payload.actualStart;
    if (payload.actualEnd !== undefined) task.actualEnd = payload.actualEnd;

    if (payload.status !== undefined) {
      task.status = payload.status;
      const today = new Date().toISOString().slice(0, 10);
      if (payload.status === 'in_progress' && !task.actualStart) task.actualStart = today;
      if (payload.status === 'done' && !task.actualEnd) task.actualEnd = today;
    }

    return this.taskRepo.save(task);
  }

  async deleteTask(projectId: string, taskId: string): Promise<void> {
    const res = await this.taskRepo.delete({ id: taskId, projectId });
    if (!res.affected) throw new NotFoundException('Tarea no encontrada');
  }

  async createReview(
    projectId: string,
    payload: {
      title: string;
      reviewerName: string;
      reviewDate?: string;
      outcome: ProjectReviewOutcome;
      findings?: string;
      diagramId?: string;
    },
  ): Promise<ProjectReview> {
    const entity = this.reviewRepo.create({
      projectId,
      diagramId: payload.diagramId || null,
      title: payload.title.trim(),
      reviewerName: payload.reviewerName.trim(),
      reviewDate: payload.reviewDate || new Date().toISOString().slice(0, 10),
      outcome: payload.outcome,
      findings: payload.findings?.trim() || null,
    });
    return this.reviewRepo.save(entity);
  }

  async deleteReview(projectId: string, reviewId: string): Promise<void> {
    const res = await this.reviewRepo.delete({ id: reviewId, projectId });
    if (!res.affected) throw new NotFoundException('Revisión no encontrada');
  }
}
