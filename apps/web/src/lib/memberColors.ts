/**
 * Distinct per-member colors for a project.
 *
 * Members are assigned slots in roster order, so within one project no two
 * teammates ever share a slot. The 8 base hues sit ~45° apart on the color
 * wheel (no close shades). Rosters larger than 8 fall back to golden-angle
 * HSL hues, which stay maximally spread.
 */
export interface MemberColor {
  /** Solid swatch (avatars, dots, progress bars). */
  solid: string;
  /** Soft chip background. */
  bg: string;
  /** High-contrast chip text. */
  fg: string;
  /** Chip border. */
  border: string;
}

export const MEMBER_PALETTE: readonly MemberColor[] = [
  { solid: "#2563EB", bg: "#EFF6FF", fg: "#1D4ED8", border: "#BFDBFE" }, // Cobalt
  { solid: "#0D9488", bg: "#F0FDFA", fg: "#0F766E", border: "#99F6E4" }, // Teal
  { solid: "#D97706", bg: "#FFFBEB", fg: "#B45309", border: "#FDE68A" }, // Amber
  { solid: "#7C3AED", bg: "#F5F3FF", fg: "#6D28D9", border: "#DDD6FE" }, // Violet
  { solid: "#E11D48", bg: "#FFF1F2", fg: "#BE123C", border: "#FECDD3" }, // Crimson
  { solid: "#65A30D", bg: "#F7FEE7", fg: "#4D7C0F", border: "#D9F99D" }, // Olive
  { solid: "#EA580C", bg: "#FFF7ED", fg: "#C2410C", border: "#FED7AA" }, // Terracotta
  { solid: "#C026D3", bg: "#FDF4FF", fg: "#A21CAF", border: "#F5D0FE" }, // Magenta
];

export const UNASSIGNED_COLOR: MemberColor = {
  solid: "#A8A6A0",
  bg: "#F1F0EC",
  fg: "#5C5B57",
  border: "#E8E6E1",
};

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

function overflowColor(index: number): MemberColor {
  // Golden angle keeps successive hues far apart.
  const hue = Math.round((index * 137.508 + 18) % 360);
  return {
    solid: `hsl(${hue} 70% 45%)`,
    bg: `hsl(${hue} 80% 96%)`,
    fg: `hsl(${hue} 75% 30%)`,
    border: `hsl(${hue} 70% 85%)`,
  };
}

/**
 * Builds a stable name -> color map for one project roster.
 * Duplicate / blank names and "Unassigned" are ignored for slot allocation.
 */
export function buildMemberColorMap(roster: readonly string[]): Map<string, MemberColor> {
  const map = new Map<string, MemberColor>();
  let slot = 0;
  for (const raw of roster) {
    const key = normalizeName(raw ?? "");
    if (!key || key === "unassigned" || map.has(key)) continue;
    map.set(key, slot < MEMBER_PALETTE.length ? MEMBER_PALETTE[slot] : overflowColor(slot));
    slot += 1;
  }
  return map;
}

export function getMemberColor(map: Map<string, MemberColor>, name: string): MemberColor {
  const key = normalizeName(name ?? "");
  if (!key || key === "unassigned") return UNASSIGNED_COLOR;
  return map.get(key) ?? UNASSIGNED_COLOR;
}

function svgDataUri(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Inline style for a chip-styled <select class="member-select">: color dot + chevron. */
export function memberSelectStyle(color: MemberColor): string {
  const dot = svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle cx="4" cy="4" r="4" fill="${color.solid}"/></svg>`
  );
  const chevron = svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8" viewBox="0 0 8 8"><path d="M1 2.5l3 3 3-3" fill="none" stroke="${color.fg}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  );
  return `background-color:${color.bg};border:1px solid ${color.border};color:${color.fg};background-image:${dot},${chevron};`;
}
