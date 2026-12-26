import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";

export const ASSIGNMENT_STATUSES = ["TODO", "IN_PROGRESS", "DONE"] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];
export type CourseMemberRole = "OWNER" | "MEMBER";

export interface CourseMemberDto {
  userId: string;
  email: string;
  name: string;
  avatarInitials: string;
  avatarUrl?: string | null;
  role: CourseMemberRole;
  joinedAt: string;
}

export interface CourseInviteDto {
  id: string;
  courseId: string;
  email: string | null;
  token: string;
  createdAt: string;
}

export interface InvitePreviewDto {
  token: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  invitedEmail: string | null;
}

export interface CreateCourseInput {
  code: string;
  title: string;
  ownerId?: string;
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

export interface RubricItemDto {
  id: string;
  text: string;
  checked: boolean;
}

export interface QuickLinkDto {
  id: string;
  label: string;
  url: string;
}

export interface CreateAssignmentInput {
  title: string;
  description?: string | null;
  weightPct?: number;
  dueAt?: string | null;
  status?: AssignmentStatus;
  rubricItems?: RubricItemDto[];
  quickLinks?: QuickLinkDto[];
}

export interface UpdateAssignmentInput {
  title?: string;
  description?: string | null;
  weightPct?: number;
  dueAt?: string | null;
  status?: AssignmentStatus;
  rubricItems?: RubricItemDto[];
  quickLinks?: QuickLinkDto[];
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
  listCourses(userId?: string): Promise<unknown[]>;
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
  getCourseMembership?(
    courseId: string,
    userId: string
  ): Promise<{ role: CourseMemberRole } | null>;
  getCourseIdForTopic?(topicId: string): Promise<string | null>;
  getCourseIdForAssignment?(assignmentId: string): Promise<string | null>;
  getCourseIdForTask?(taskId: string): Promise<string | null>;
  listCourseMembersAndInvites?(
    courseId: string
  ): Promise<{ members: CourseMemberDto[]; invites: CourseInviteDto[] } | null>;
  addCourseMemberByEmail?(
    courseId: string,
    email: string,
    invitedById: string
  ): Promise<
    | { status: "added"; member: CourseMemberDto }
    | { status: "invited"; invite: CourseInviteDto }
    | null
  >;
  createCourseInviteLink?(
    courseId: string,
    invitedById: string
  ): Promise<CourseInviteDto | null>;
  getInvitePreview?(token: string): Promise<InvitePreviewDto | null>;
  acceptInvite?(
    token: string,
    userId: string
  ): Promise<{ courseId: string; courseCode: string; courseTitle: string } | null>;
  removeCourseMember?(
    courseId: string,
    targetUserId: string
  ): Promise<"removed" | "last_owner" | "not_found">;
  revokeCourseInvite?(courseId: string, inviteId: string): Promise<boolean>;
  seedSampleCourse?(ownerId: string): Promise<unknown>;
  getUserTimetable?(userId: string): Promise<Record<string, unknown> | null>;
  saveUserTimetable?(
    userId: string,
    timetable: Record<string, unknown>
  ): Promise<Record<string, unknown>>;
  listCourseMemberTimetables?(courseId: string): Promise<
    Array<{
      userId: string;
      name: string;
      avatarInitials: string;
      timetable: Record<string, unknown>;
    }> | null
  >;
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
  members: {
    orderBy: { joinedAt: "asc" as const },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          avatarInitials: true,
          avatarUrl: true,
        },
      },
    },
  },
};

function serializeCourse<
  T extends {
    ownerId?: string | null;
    members?: Array<{
      userId: string;
      role: string;
      joinedAt: Date;
      user: {
        id: string;
        email: string;
        name: string;
        avatarInitials: string;
        avatarUrl?: string | null;
      };
    }>;
  }
>(course: T, userId?: string) {
  const members: CourseMemberDto[] = (course.members ?? []).map((m) => ({
    userId: m.userId,
    email: m.user.email,
    name: m.user.name,
    avatarInitials: m.user.avatarInitials,
    avatarUrl: m.user.avatarUrl ?? null,
    role: (m.role === "OWNER" ? "OWNER" : "MEMBER") as CourseMemberRole,
    joinedAt: m.joinedAt.toISOString(),
  }));
  const myMember = userId ? members.find((m) => m.userId === userId) : undefined;
  const role: CourseMemberRole =
    myMember?.role ?? (userId && course.ownerId === userId ? "OWNER" : "MEMBER");
  return {
    ...course,
    role,
    members,
  };
}

export function createPrismaHierarchyRepo(prisma: PrismaClient): HierarchyRepository {
  return {
    async listCourses(userId) {
      const rows = await prisma.course.findMany({
        where: userId
          ? {
              OR: [
                { ownerId: userId },
                { members: { some: { userId } } },
              ],
            }
          : undefined,
        orderBy: { createdAt: "asc" },
        include: COURSE_TREE_INCLUDE,
      });
      return rows.map((row) => serializeCourse(row, userId));
    },

    async createCourse(input) {
      const created = await prisma.course.create({
        data: {
          code: input.code,
          title: input.title,
          ownerId: input.ownerId ?? null,
          ...(input.ownerId
            ? {
                members: {
                  create: {
                    userId: input.ownerId,
                    role: "OWNER",
                  },
                },
              }
            : {}),
        },
        include: COURSE_TREE_INCLUDE,
      });
      return serializeCourse(created, input.ownerId);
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
          ...(input.rubricItems !== undefined ? { rubricItems: input.rubricItems as unknown as object } : {}),
          ...(input.quickLinks !== undefined ? { quickLinks: input.quickLinks as unknown as object } : {}),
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
          ...(input.rubricItems !== undefined ? { rubricItems: input.rubricItems as unknown as object } : {}),
          ...(input.quickLinks !== undefined ? { quickLinks: input.quickLinks as unknown as object } : {}),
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

    async getCourseMembership(courseId, userId) {
      const course = await prisma.course.findUnique({
        where: { id: courseId },
        select: { ownerId: true },
      });
      if (!course) return null;
      const member = await prisma.courseMember.findUnique({
        where: { courseId_userId: { courseId, userId } },
        select: { role: true },
      });
      if (member) {
        return { role: member.role === "OWNER" ? "OWNER" : "MEMBER" };
      }
      if (course.ownerId === userId) {
        return { role: "OWNER" };
      }
      return null;
    },

    async getCourseIdForTopic(topicId) {
      const topic = await prisma.topic.findUnique({
        where: { id: topicId },
        select: { courseId: true },
      });
      return topic?.courseId ?? null;
    },

    async getCourseIdForAssignment(assignmentId) {
      const assignment = await prisma.assignment.findUnique({
        where: { id: assignmentId },
        select: { topic: { select: { courseId: true } } },
      });
      return assignment?.topic?.courseId ?? null;
    },

    async getCourseIdForTask(taskId) {
      const task = await prisma.sprintTask.findUnique({
        where: { id: taskId },
        select: { assignment: { select: { topic: { select: { courseId: true } } } } },
      });
      return task?.assignment?.topic?.courseId ?? null;
    },

    async listCourseMembersAndInvites(courseId) {
      const course = await prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true },
      });
      if (!course) return null;

      const [memberRows, inviteRows] = await Promise.all([
        prisma.courseMember.findMany({
          where: { courseId },
          orderBy: { joinedAt: "asc" },
          include: {
            user: {
              select: {
                id: true,
                email: true,
                name: true,
                avatarInitials: true,
                avatarUrl: true,
              },
            },
          },
        }),
        prisma.courseInvite.findMany({
          where: { courseId, acceptedAt: null },
          orderBy: { createdAt: "desc" },
        }),
      ]);

      return {
        members: memberRows.map((m) => ({
          userId: m.userId,
          email: m.user.email,
          name: m.user.name,
          avatarInitials: m.user.avatarInitials,
          avatarUrl: m.user.avatarUrl ?? null,
          role: m.role === "OWNER" ? "OWNER" : "MEMBER",
          joinedAt: m.joinedAt.toISOString(),
        })),
        invites: inviteRows.map((inv) => ({
          id: inv.id,
          courseId: inv.courseId,
          email: inv.email,
          token: inv.token,
          createdAt: inv.createdAt.toISOString(),
        })),
      };
    },

    async addCourseMemberByEmail(courseId, rawEmail, invitedById) {
      const course = await prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true },
      });
      if (!course) return null;

      const email = rawEmail.trim().toLowerCase();
      const existingUser = await prisma.user.findUnique({ where: { email } });

      if (existingUser) {
        const existingMember = await prisma.courseMember.findUnique({
          where: { courseId_userId: { courseId, userId: existingUser.id } },
        });
        const member =
          existingMember ??
          (await prisma.courseMember.create({
            data: { courseId, userId: existingUser.id, role: "MEMBER" },
          }));

        return {
          status: "added",
          member: {
            userId: existingUser.id,
            email: existingUser.email,
            name: existingUser.name,
            avatarInitials: existingUser.avatarInitials,
            avatarUrl: existingUser.avatarUrl ?? null,
            role: member.role === "OWNER" ? "OWNER" : "MEMBER",
            joinedAt: member.joinedAt.toISOString(),
          },
        };
      }

      const existingInvite = await prisma.courseInvite.findFirst({
        where: { courseId, email, acceptedAt: null },
      });
      const invite =
        existingInvite ??
        (await prisma.courseInvite.create({
          data: {
            courseId,
            email,
            token: crypto.randomBytes(16).toString("hex"),
            invitedById,
          },
        }));

      return {
        status: "invited",
        invite: {
          id: invite.id,
          courseId: invite.courseId,
          email: invite.email,
          token: invite.token,
          createdAt: invite.createdAt.toISOString(),
        },
      };
    },

    async createCourseInviteLink(courseId, invitedById) {
      const course = await prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true },
      });
      if (!course) return null;

      const existing = await prisma.courseInvite.findFirst({
        where: { courseId, email: null, acceptedAt: null },
        orderBy: { createdAt: "desc" },
      });
      const invite =
        existing ??
        (await prisma.courseInvite.create({
          data: {
            courseId,
            email: null,
            token: crypto.randomBytes(16).toString("hex"),
            invitedById,
          },
        }));

      return {
        id: invite.id,
        courseId: invite.courseId,
        email: invite.email,
        token: invite.token,
        createdAt: invite.createdAt.toISOString(),
      };
    },

    async getInvitePreview(token) {
      const invite = await prisma.courseInvite.findUnique({
        where: { token },
        include: {
          course: { select: { id: true, code: true, title: true } },
        },
      });
      if (!invite) return null;
      return {
        token: invite.token,
        courseId: invite.course.id,
        courseCode: invite.course.code,
        courseTitle: invite.course.title,
        invitedEmail: invite.email,
      };
    },

    async acceptInvite(token, userId) {
      const invite = await prisma.courseInvite.findUnique({
        where: { token },
        include: {
          course: { select: { id: true, code: true, title: true } },
        },
      });
      if (!invite) return null;

      await prisma.courseMember.upsert({
        where: { courseId_userId: { courseId: invite.courseId, userId } },
        update: {},
        create: {
          courseId: invite.courseId,
          userId,
          role: "MEMBER",
        },
      });

      if (invite.email && !invite.acceptedAt) {
        await prisma.courseInvite.update({
          where: { id: invite.id },
          data: { acceptedAt: new Date() },
        });
      }

      return {
        courseId: invite.course.id,
        courseCode: invite.course.code,
        courseTitle: invite.course.title,
      };
    },

    async removeCourseMember(courseId, targetUserId) {
      const member = await prisma.courseMember.findUnique({
        where: { courseId_userId: { courseId, userId: targetUserId } },
      });
      if (!member) return "not_found";

      if (member.role === "OWNER") {
        const ownerCount = await prisma.courseMember.count({
          where: { courseId, role: "OWNER" },
        });
        if (ownerCount <= 1) return "last_owner";
      }

      await prisma.courseMember.delete({
        where: { courseId_userId: { courseId, userId: targetUserId } },
      });
      return "removed";
    },

    async revokeCourseInvite(courseId, inviteId) {
      const invite = await prisma.courseInvite.findFirst({
        where: { id: inviteId, courseId },
      });
      if (!invite) return false;
      await prisma.courseInvite.delete({ where: { id: inviteId } });
      return true;
    },

    async seedSampleCourse(ownerId) {
      const created = await prisma.course.create({
        data: {
          code: "CS401",
          title: "Distributed Systems",
          ownerId,
          members: {
            create: {
              userId: ownerId,
              role: "OWNER",
            },
          },
          topics: {
            create: {
              title: "Week 4: Raft Consensus & Leader Election",
              order: 1,
              assignments: {
                create: {
                  title: "Lab 3: Fault-Tolerant Raft Cluster",
                  description:
                    "Implement RequestVote, AppendEntries, and split-brain recovery.",
                  weightPct: 25,
                  status: "IN_PROGRESS",
                  dueAt: new Date(Date.now() + 5 * 86_400_000),
                  sprintTasks: {
                    create: [
                      {
                        title: "Implement RequestVote RPC handler",
                        assignee: "Owner",
                        estimatedHours: 4,
                        priority: "HIGH",
                        completed: true,
                      },
                      {
                        title: "Handle AppendEntries heartbeat & log sync",
                        assignee: "Teammate",
                        estimatedHours: 5,
                        priority: "HIGH",
                        completed: false,
                      },
                      {
                        title: "Add network partition chaos tests",
                        assignee: "Owner",
                        estimatedHours: 3,
                        priority: "MEDIUM",
                        completed: false,
                      },
                    ],
                  },
                },
              },
            },
          },
        },
        include: COURSE_TREE_INCLUDE,
      });
      return serializeCourse(created, ownerId);
    },

    async getUserTimetable(userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { timetable: true },
      });
      if (!user || !user.timetable || typeof user.timetable !== "object" || Array.isArray(user.timetable)) {
        return null;
      }
      return user.timetable as Record<string, unknown>;
    },

    async saveUserTimetable(userId, timetable) {
      const updated = await prisma.user.update({
        where: { id: userId },
        data: { timetable: timetable as unknown as object },
        select: { timetable: true },
      });
      return (updated.timetable as Record<string, unknown>) ?? timetable;
    },

    async listCourseMemberTimetables(courseId) {
      const course = await prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true },
      });
      if (!course) return null;

      const memberRows = await prisma.courseMember.findMany({
        where: { courseId },
        orderBy: { joinedAt: "asc" },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              avatarInitials: true,
              timetable: true,
            },
          },
        },
      });

      return memberRows.map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        avatarInitials: m.user.avatarInitials,
        timetable:
          m.user.timetable &&
          typeof m.user.timetable === "object" &&
          !Array.isArray(m.user.timetable)
            ? (m.user.timetable as Record<string, unknown>)
            : {},
      }));
    },
  };
}
