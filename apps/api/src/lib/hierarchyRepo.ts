import type { PrismaClient } from "@prisma/client";

export const ASSIGNMENT_STATUSES = ["TODO", "IN_PROGRESS", "DONE"] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export interface CreateCourseInput {
  code: string;
  title: string;
}

export interface UpdateCourseInput {
  code?: string;
  title?: string;
}

export interface CreateTopicInput {
  title: string;
  order?: number;
}

export interface UpdateTopicInput {
  title?: string;
  order?: number;
}

export interface CreateAssignmentInput {
  title: string;
  description?: string | null;
  weightPct?: number;
  dueAt?: string | null;
  status?: AssignmentStatus;
}

export interface UpdateAssignmentInput {
  title?: string;
  description?: string | null;
  weightPct?: number;
  dueAt?: string | null;
  status?: AssignmentStatus;
}

export interface CreateSprintTaskInput {
  title: string;
  assignee?: string;
  estimatedHours?: number;
  priority?: string;
  completed?: boolean;
}

export interface UpdateSprintTaskInput {
  title?: string;
  assignee?: string;
  estimatedHours?: number;
  priority?: string;
  completed?: boolean;
}

export interface HierarchyRepository {
  listCourses(): Promise<unknown[]>;
  createCourse(input: CreateCourseInput): Promise<unknown>;
  updateCourse(courseId: string, input: UpdateCourseInput): Promise<unknown | null>;
  deleteCourse(courseId: string): Promise<boolean>;
  createTopic(courseId: string, input: CreateTopicInput): Promise<unknown | null>;
  updateTopic(topicId: string, input: UpdateTopicInput): Promise<unknown | null>;
  deleteTopic(topicId: string): Promise<boolean>;
  createAssignment(topicId: string, input: CreateAssignmentInput): Promise<unknown | null>;
  getAssignment(assignmentId: string): Promise<unknown | null>;
  updateAssignment(
    assignmentId: string,
    input: UpdateAssignmentInput
  ): Promise<unknown | null>;
  deleteAssignment(assignmentId: string): Promise<boolean>;
  createSprintTasks(
    assignmentId: string,
    tasks: CreateSprintTaskInput[]
  ): Promise<unknown[] | null>;
  updateSprintTask(
    taskId: string,
    input: UpdateSprintTaskInput
  ): Promise<unknown | null>;
  deleteSprintTask(taskId: string): Promise<boolean>;
}

const ASSIGNMENT_INCLUDE = {
  sprintTasks: {
    orderBy: { createdAt: "asc" as const },
  },
};

const COURSE_TREE_INCLUDE = {
  topics: {
    orderBy: { order: "asc" as const },
    include: {
      assignments: {
        orderBy: { createdAt: "asc" as const },
        include: ASSIGNMENT_INCLUDE,
      },
    },
  },
};

export function createPrismaHierarchyRepo(prisma: PrismaClient): HierarchyRepository {
  return {
    async listCourses() {
      return prisma.course.findMany({
        orderBy: { createdAt: "asc" },
        include: COURSE_TREE_INCLUDE,
      });
    },

    async createCourse(input) {
      return prisma.course.create({
        data: {
          code: input.code,
          title: input.title,
        },
        include: COURSE_TREE_INCLUDE,
      });
    },

    async updateCourse(courseId, input) {
      const existing = await prisma.course.findUnique({ where: { id: courseId } });
      if (!existing) return null;

      return prisma.course.update({
        where: { id: courseId },
        data: {
          ...(input.code !== undefined ? { code: input.code } : {}),
          ...(input.title !== undefined ? { title: input.title } : {}),
        },
        include: COURSE_TREE_INCLUDE,
      });
    },

    async deleteCourse(courseId) {
      const existing = await prisma.course.findUnique({ where: { id: courseId } });
      if (!existing) return false;

      await prisma.course.delete({ where: { id: courseId } });
      return true;
    },

    async createTopic(courseId, input) {
      const course = await prisma.course.findUnique({ where: { id: courseId } });
      if (!course) return null;

      return prisma.topic.create({
        data: {
          title: input.title,
          order: input.order ?? 0,
          courseId,
        },
        include: {
          assignments: {
            orderBy: { createdAt: "asc" },
            include: ASSIGNMENT_INCLUDE,
          },
        },
      });
    },

    async updateTopic(topicId, input) {
      const existing = await prisma.topic.findUnique({ where: { id: topicId } });
      if (!existing) return null;

      return prisma.topic.update({
        where: { id: topicId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.order !== undefined ? { order: input.order } : {}),
        },
        include: {
          assignments: {
            orderBy: { createdAt: "asc" },
            include: ASSIGNMENT_INCLUDE,
          },
        },
      });
    },

    async deleteTopic(topicId) {
      const existing = await prisma.topic.findUnique({ where: { id: topicId } });
      if (!existing) return false;

      await prisma.topic.delete({ where: { id: topicId } });
      return true;
    },

    async createAssignment(topicId, input) {
      const topic = await prisma.topic.findUnique({ where: { id: topicId } });
      if (!topic) return null;

      return prisma.assignment.create({
        data: {
          title: input.title,
          description: input.description ?? null,
          weightPct: input.weightPct ?? 0,
          dueAt: input.dueAt ? new Date(input.dueAt) : null,
          status: input.status ?? "TODO",
          topicId,
        },
        include: ASSIGNMENT_INCLUDE,
      });
    },

    async getAssignment(assignmentId) {
      return prisma.assignment.findUnique({
        where: { id: assignmentId },
        include: ASSIGNMENT_INCLUDE,
      });
    },

    async updateAssignment(assignmentId, input) {
      const existing = await prisma.assignment.findUnique({ where: { id: assignmentId } });
      if (!existing) return null;

      return prisma.assignment.update({
        where: { id: assignmentId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.weightPct !== undefined ? { weightPct: input.weightPct } : {}),
          ...(input.dueAt !== undefined
            ? { dueAt: input.dueAt === null ? null : new Date(input.dueAt) }
            : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
        },
        include: ASSIGNMENT_INCLUDE,
      });
    },

    async deleteAssignment(assignmentId) {
      const existing = await prisma.assignment.findUnique({ where: { id: assignmentId } });
      if (!existing) return false;

      await prisma.assignment.delete({ where: { id: assignmentId } });
      return true;
    },

    async createSprintTasks(assignmentId, tasks) {
      const assignment = await prisma.assignment.findUnique({ where: { id: assignmentId } });
      if (!assignment) return null;

      const created: unknown[] = [];
      for (const task of tasks) {
        const row = await prisma.sprintTask.create({
          data: {
            assignmentId,
            title: task.title,
            assignee: task.assignee ?? "Unassigned",
            estimatedHours: task.estimatedHours ?? 2,
            priority: task.priority ?? "MEDIUM",
            completed: task.completed ?? false,
          },
        });
        created.push(row);
      }
      return created;
    },

    async updateSprintTask(taskId, input) {
      const existing = await prisma.sprintTask.findUnique({ where: { id: taskId } });
      if (!existing) return null;

      return prisma.sprintTask.update({
        where: { id: taskId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.assignee !== undefined ? { assignee: input.assignee } : {}),
          ...(input.estimatedHours !== undefined
            ? { estimatedHours: input.estimatedHours }
            : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.completed !== undefined ? { completed: input.completed } : {}),
        },
      });
    },

    async deleteSprintTask(taskId) {
      const existing = await prisma.sprintTask.findUnique({ where: { id: taskId } });
      if (!existing) return false;

      await prisma.sprintTask.delete({ where: { id: taskId } });
      return true;
    },
  };
}
