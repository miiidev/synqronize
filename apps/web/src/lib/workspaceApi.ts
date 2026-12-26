import type {
  AssignmentNode,
  AssignmentStatus,
  CourseNode,
  TopicNode,
} from "./workspaceState.js";

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  db: string;
}

export interface CoursesResult {
  courses: CourseNode[];
  fromCache: boolean;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch("/api/health");
  return (await res.json()) as HealthResponse;
}

export async function fetchCourses(): Promise<CoursesResult> {
  const res = await fetch("/api/courses");
  if (!res.ok) {
    throw new Error(`Failed to load courses (${res.status})`);
  }
  const courses = (await res.json()) as CourseNode[];
  return {
    courses,
    fromCache: res.headers.get("X-Synqronize-Cache") === "HIT",
  };
}

export function createCourse(input: { code: string; title: string }): Promise<CourseNode> {
  return requestJson<CourseNode>("/api/courses", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateCourse(
  courseId: string,
  input: { code?: string; title?: string }
): Promise<CourseNode> {
  return requestJson<CourseNode>(`/api/courses/${encodeURIComponent(courseId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteCourse(courseId: string): Promise<void> {
  return requestJson<void>(`/api/courses/${encodeURIComponent(courseId)}`, {
    method: "DELETE",
  });
}

export function createTopic(
  courseId: string,
  input: { title: string; order?: number }
): Promise<TopicNode> {
  return requestJson<TopicNode>(
    `/api/courses/${encodeURIComponent(courseId)}/topics`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export function updateTopic(
  topicId: string,
  input: { title?: string; order?: number }
): Promise<TopicNode> {
  return requestJson<TopicNode>(`/api/topics/${encodeURIComponent(topicId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteTopic(topicId: string): Promise<void> {
  return requestJson<void>(`/api/topics/${encodeURIComponent(topicId)}`, {
    method: "DELETE",
  });
}

export function createAssignment(
  topicId: string,
  input: {
    title: string;
    description?: string | null;
    weightPct?: number;
    dueAt?: string | null;
    status?: AssignmentStatus;
  }
): Promise<AssignmentNode> {
  return requestJson<AssignmentNode>(
    `/api/topics/${encodeURIComponent(topicId)}/assignments`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export function updateAssignment(
  assignmentId: string,
  input: {
    title?: string;
    description?: string | null;
    weightPct?: number;
    dueAt?: string | null;
    status?: AssignmentStatus;
  }
): Promise<AssignmentNode> {
  return requestJson<AssignmentNode>(
    `/api/assignments/${encodeURIComponent(assignmentId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    }
  );
}

export function deleteAssignment(assignmentId: string): Promise<void> {
  return requestJson<void>(`/api/assignments/${encodeURIComponent(assignmentId)}`, {
    method: "DELETE",
  });
}
