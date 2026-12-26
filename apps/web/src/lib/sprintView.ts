export interface MemberWorkloadBar {
  name: string;
  hours: number;
  pct: number;
}

export function parseTeamMembersInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function computeWorkloadPercentages(
  memberLoads: Record<string, number>
): MemberWorkloadBar[] {
  const entries = Object.entries(memberLoads);
  const total = entries.reduce((sum, [, hrs]) => sum + Math.max(0, hrs), 0);

  return entries.map(([name, hours]) => ({
    name,
    hours,
    pct: total > 0 ? Math.round((hours / total) * 100) : 0,
  }));
}
