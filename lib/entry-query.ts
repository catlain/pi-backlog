/**
 * 查询 — backlog_list（默认 open；status open/closed/all + 层级过滤）
 *
 * 读路径不加锁（与 memory_index 先例同理——锁防的是写竞态，读自愈：
 * bash 删移条目由 list 读时逐文件宽容处理，坏文件跳过并披露）。
 */

import {
	parseEntry,
	readEntries,
	resolveBacklogDir,
	scopeLabel,
} from "./storage";
import type { BacklogScope, BacklogToolResult, ListScope, ListStatus } from "./types";

/** backlog_list：查（默认 open；closed 考古走 status=closed 显式过滤） */
export function executeList(
	params: { scope?: string; status?: string } = {},
	cwd: string,
): BacklogToolResult {
	const scope = (params.scope === "global" || params.scope === "project"
		? params.scope
		: "all") as ListScope;
	const status = (["open", "closed", "all"].includes(params.status ?? "")
		? params.status
		: "open") as ListStatus;

	const dirs: Array<{ scope: BacklogScope; dir: string }> =
		scope === "all"
			? [
					{ scope: "project", dir: resolveBacklogDir("project", cwd) },
					{ scope: "global", dir: resolveBacklogDir("global", cwd) },
				]
			: [{ scope, dir: resolveBacklogDir(scope, cwd) }];

	const lines: string[] = [];
	let total = 0;
	for (const { scope: dirScope, dir } of dirs) {
		const { entries, skipped } = readEntries(dir);
		const filtered = entries.filter((e) => status === "all" || e.status === status);
		total += filtered.length;
		if (filtered.length > 0) {
			lines.push(`## ${scopeLabel(dirScope)}层（${dir}）`);
			for (const e of filtered) {
				const flag = e.status === "closed" ? " [已关闭]" : "";
				// 多段「涉及」折叠为单行：list 一条目一行，条目文件内容不变
				lines.push(
					`- ${e.fileName}${flag} — ${e.what}｜涉及: ${e.anchors.replace(/\s*\n+\s*/g, " ")}`,
				);
			}
			if (skipped.length > 0) {
				lines.push(`  ⚠️ ${skipped.length} 个文件读取失败已跳过：${skipped.join("、")}`);
			}
			lines.push("");
		} else if (skipped.length > 0) {
			lines.push(
				`## ${scopeLabel(dirScope)}层（${dir}）\n` +
					`  ⚠️ ${skipped.length} 个文件读取失败已跳过：${skipped.join("、")}\n`,
			);
		}
	}

	if (total === 0) {
		const statusDesc = status === "open" ? "无 open 条目" : `无 status=${status} 条目`;
		const scopeDesc =
			scope === "all" ? "（全局与项目层均已检查）" : `（${scopeLabel(scope as BacklogScope)}层）`;
		// 零条目时仍披露读时自愈跳过的坏文件（原先在此分支被丢弃）
		const disclosure = lines.join("\n").trim();
		return {
			content: [
				{
					type: "text",
					text:
						`backlog ${statusDesc}${scopeDesc}。挂账用 backlog_add。` +
						(disclosure ? `\n\n${disclosure}` : ""),
				},
			],
			details: { total: 0, scope, status },
		};
	}
	return {
		content: [{ type: "text", text: `共 ${total} 条：\n\n${lines.join("\n").trim()}` }],
		details: { total, scope, status },
	};
}
