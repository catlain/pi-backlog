/**
 * 查询 — backlog_list（默认 open；status open/available/in_progress/closed/all + 层级过滤）
 *
 * 读路径不加锁（与 memory_index 先例同理——锁防的是写竞态，读自愈：
 * bash 删移条目由 list 读时逐文件宽容处理，坏文件跳过并披露）。
 *
 * 状态过滤档（change backlog-in-progress-status D3/D4）：open 含 in_progress（未核销全可见）；
 * available = 纯 open（挑任务）；in_progress 条目标注文件 mtime 作活性信号（僵尸在途的最低成本缓解）。
 */

import { statSync } from "node:fs";
import * as path from "node:path";
import { readEntries, resolveBacklogDir, scopeLabel } from "./storage";
import type { BacklogEntry, BacklogScope, BacklogToolResult, ListScope, ListStatus } from "./types";

/** 状态过滤档 → 条目谓词（open 含 in_progress：未核销全可见；available = 纯 open） */
function matchesStatus(entry: BacklogEntry, status: ListStatus): boolean {
	switch (status) {
		case "all":
			return true;
		case "open":
			return entry.status !== "closed";
		case "available":
			return entry.status === "open";
		case "in_progress":
			return entry.status === "in_progress";
		case "closed":
			return entry.status === "closed";
	}
}

/** 条目标注：closed → [已关闭]；in_progress → [进行中 · MM-DD HH:mm]（mtime ≈ 最后活动时间；stat 失败回无时间形态） */
function entryFlag(entry: BacklogEntry, dir: string): string {
	if (entry.status === "closed") return " [已关闭]";
	if (entry.status !== "in_progress") return "";
	try {
		const m = statSync(path.join(dir, entry.fileName)).mtime;
		const p = (n: number) => String(n).padStart(2, "0");
		return ` [进行中 · ${p(m.getMonth() + 1)}-${p(m.getDate())} ${p(m.getHours())}:${p(m.getMinutes())}]`;
	} catch {
		return " [进行中]";
	}
}

/** 零条目文案（available 档补一句语义：区分「没任务」与「全在途」） */
const EMPTY_STATUS_DESC: Record<ListStatus, string> = {
	open: "无 open 条目",
	available: "无 available 条目（open 且未进行中——要么没有 open 条目，要么全已在途）",
	in_progress: "无 in_progress 条目",
	closed: "无 closed 条目",
	all: "无条目",
};

/** backlog_list：查（默认 open；closed 考古走 status=closed 显式过滤；available / in_progress 见 matchesStatus） */
export function executeList(
	params: { scope?: string; status?: string } = {},
	cwd: string,
): BacklogToolResult {
	const scope = (params.scope === "global" || params.scope === "project"
		? params.scope
		: "all") as ListScope;
	const status = (["open", "available", "in_progress", "closed", "all"].includes(params.status ?? "")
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
		const filtered = entries.filter((e) => matchesStatus(e, status));
		total += filtered.length;
		if (filtered.length > 0) {
			lines.push(`## ${scopeLabel(dirScope)}层（${dir}）`);
			for (const e of filtered) {
				// 多段「涉及」折叠为单行：list 一条目一行，条目文件内容不变
				lines.push(
					`- ${e.fileName}${entryFlag(e, dir)} — ${e.what}｜涉及: ${e.anchors.replace(/\s*\n+\s*/g, " ")}`,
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
		const statusDesc = EMPTY_STATUS_DESC[status];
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
