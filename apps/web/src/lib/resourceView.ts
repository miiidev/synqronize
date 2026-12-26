export type ResourceKind = "CODE" | "DIAGRAM" | "LINK";
export type ResourceFilterKind = "ALL" | ResourceKind;

export interface ResourceItemDto {
  id: string;
  assignmentId: string;
  kind: ResourceKind;
  title: string;
  content: string | null;
  url: string | null;
  language: string | null;
  createdAt: string;
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function filterResources(
  items: ResourceItemDto[],
  kindFilter: ResourceFilterKind,
  query: string
): ResourceItemDto[] {
  const needle = query.trim().toLowerCase();
  return items.filter((item) => {
    if (kindFilter !== "ALL" && item.kind !== kindFilter) return false;
    if (!needle) return true;
    return (
      item.title.toLowerCase().includes(needle) ||
      (item.content ?? "").toLowerCase().includes(needle) ||
      (item.url ?? "").toLowerCase().includes(needle)
    );
  });
}
