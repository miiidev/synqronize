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
}

const COURSE_TREE_INCLUDE = {
  topics: {
    orderBy: { order: "asc" as const },
    include: {
      assignments: {
        orderBy: { createdAt: "asc" as const },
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
      });
    },

    async getAssignment(assignmentId) {
      return prisma.assignment.findUnique({ where: { id: assignmentId } });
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
      });
    },

    async deleteAssignment(assignmentId) {
      const existing = await prisma.assignment.findUnique({ where: { id: assignmentId } });
      if (!existing) return false;

      await prisma.assignment.delete({ where: { id: assignmentId } });
      return true;
    },
  };
}
