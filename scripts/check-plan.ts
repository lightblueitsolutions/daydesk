/** Checks that the build plan places every story once and every screen at least once (06-build-plan.md section 7). */

type Docs = { architecture: string; screens: string; plan: string };

const section = (text: string, start: RegExp, end: RegExp) => {
  const from = text.search(start);
  if (from < 0) throw new Error(`No heading matches ${start}`);
  const rest = text.slice(text.indexOf("\n", from));
  const to = rest.search(end);
  return to < 0 ? rest : rest.slice(0, to);
};

const firstCells = (text: string, pattern: RegExp) =>
  text.split("\n").flatMap((line) => line.match(/^\|\s*([^|]+?)\s*\|/)?.[1]?.match(pattern)?.[0] ?? []);

/** Turns "S01, S25/S26, J1" into its codes. */
const codes = (text: string, pattern: RegExp) => [...new Set(text.match(pattern) ?? [])];

export function checkPlan({ architecture, screens, plan }: Docs) {
  const stories = firstCells(section(architecture, /^## 24\. /m, /^## /m), /^[A-J]\d+$/);
  const allScreens = [
    ...firstCells(section(screens, /^### 7\.1 /m, /^#{2,3} /m), /^S\d+$/),
    ...firstCells(section(screens, /^## 15\. /m, /^## /m), /^X\d+$/),
  ];

  const milestones = plan
    .split(/^#### (?=M)/m)
    .slice(1)
    .map((text) => ({
      name: text.match(/^M[\d.]+/)?.[0] ?? "",
      stories: codes(text.match(/^- \*\*Stories.*$/m)?.[0] ?? "", /\b[A-J]\d+\b/g),
      screens: codes(text.match(/^- \*\*Screens.*$/m)?.[0] ?? "", /\b[SX]\d{1,2}\b/g),
    }));
  const placed = (kind: "stories" | "screens", code: string) =>
    milestones.filter((milestone) => milestone[kind].includes(code)).map((milestone) => milestone.name);

  const problems = [
    ...stories.flatMap((story) => {
      const where = placed("stories", story);
      if (where.length === 0) return [`Story ${story} is in no milestone`];
      return where.length > 1 ? [`Story ${story} is in ${where.join(" and ")}`] : [];
    }),
    ...allScreens.flatMap((screen) =>
      placed("screens", screen).length === 0 ? [`Screen ${screen} is in no milestone`] : [],
    ),
  ];
  return { stories, screens: allScreens, problems };
}
