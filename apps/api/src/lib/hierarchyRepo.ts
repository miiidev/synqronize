import type { PrismaClient } from "@prisma/client";

export interface CreateCourseInput {
  code: string;
  title: string;
}

export interface CreateTopicInput {
  title: string;
  order?: number;
}

export interface CreateAssignmentInput {
  title: string;
  description?: string;
  weightPct?: number;
  dueAt?: string;
}

export interface HierarchyRepository {
  listCourses(): Promise<unknown[]>;
  createCourse(input: CreateCourseInput): Promise<unknown>;
  createTopic(courseId: string, input: CreateTopicInput): Promise<unknown | null>;
  createAssignment(topicId: string, input: CreateAssignmentInput): Promise<unknown | null>;
}

export function createPrismaHierarchyRepo(prisma: PrismaClient): HierarchyRepository {
  return {
    async listCourses() {
      return prisma.course.findMany({
        orderBy: { createdAt: "asc" },
        include: {
          topics: {
            orderBy: { order: "asc" },
            include: {
              assignments: {
                orderBy: { createdAt: "asc" },
              },
            },
          },
        },
      });
    },

    async createCourse(input) {
      return prisma.course.create({
        data: {
          code: input.code,
          title: input.title,
        },
        include: { topics: true },
      });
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
        include: { assignments: true },
      });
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
          topicId,
        },
      });
    },
  };
}
