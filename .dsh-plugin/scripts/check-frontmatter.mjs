import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const skillsDir = join(root, "skills");
const issues = [];
const rows = [];

for (const entry of readdirSync(skillsDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const file = join(skillsDir, entry.name, "SKILL.md");
  if (!existsSync(file)) {
    issues.push(`${entry.name}: no SKILL.md`);
    continue;
  }
  const raw = readFileSync(file, "utf8");
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (!match) {
    issues.push(`${entry.name}: no frontmatter`);
    continue;
  }
  const fm = match[1];
  const keys = [...fm.matchAll(/^([A-Za-z0-9_-]+):/gm)].map((m) => m[1]);
  const nameLine = /^name:\s*(.+)$/m.exec(fm);
  const descLine = /^description:\s*(.*)$/m.exec(fm);
  if (!nameLine) issues.push(`${entry.name}: missing name`);
  else {
    const value = nameLine[1].trim().replace(/^["']/, "").replace(/["']$/, "");
    if (value !== entry.name) issues.push(`${entry.name}: name mismatch -> ${value}`);
  }
  if (!descLine) issues.push(`${entry.name}: missing description`);
  const extra = keys.filter((k) => !["name", "description"].includes(k));
  rows.push(`${entry.name.padEnd(38)} ${extra.length ? extra.join(",") : "-"}`);
}

console.log(rows.join("\n"));
console.log("--- issues");
console.log(issues.length ? issues.join("\n") : "(none)");
