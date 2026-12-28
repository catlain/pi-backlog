/**
 * 条目操作公共件 — 目标定位 / 不存在报错 / 字段合并
 *
 * 锁外纯参数校验、锁内盘面校验与落盘的分工沿 pi-memory 先例；
 * 文件名安全（拒分隔符与 ".." 穿越）在锁外定位时即拦截。
 */

import * as path from "node:path";
import {
	parseScope,
	reject,
	resolveBacklogDir,
	sanitizeFileName,
	scopeLabel,
} from "./storage";
import type { BacklogEntry, BacklogScope, BacklogToolResult } from "./types";

/** 定位目标条目（文件名安全 + 层级；返回路径或拒绝结果） */
export function locateTarget(
	fileName: string | undefined,
	scope: string | undefined,
	cwd: string,
): { filePath: string; dir: string; scope: BacklogScope } | BacklogToolResult {
	if (!fileName || !fileName.trim()) {
		return reject("❌ 缺少 fileName 参数（backlog_list 可查现有条目）");
	}
	const safe = sanitizeFileName(fileName);
	if (!safe) {
		return reject(
			`❌ 非法文件名「${fileName}」：不得包含路径分隔符（/ \\）或 ".." 穿越`,
		);
	}
	const effectiveScope = parseScope(scope);
	const dir = resolveBacklogDir(effectiveScope, cwd);
	return { filePath: path.join(dir, safe), dir, scope: effectiveScope };
}

/** 目标不存在的统一报错（提示另一层级与 backlog_list） */
export function notFound(filePath: string, scope: BacklogScope): BacklogToolResult {
	const otherScope: BacklogScope = scope === "global" ? "project" : "global";
	return reject(
		`❌ 目标不存在：${filePath}\n` +
			`（${scopeLabel(scope)}层无此条目。文件名可用 backlog_list 查看；` +
			`若条目在另一层级，用 scope=${otherScope} 重试）`,
	);
}

/** edit 的可选字段语义：undefined=不改；空白串=清除该字段行（progress 清除后由合并后复验拒绝——必填不可清） */
export function mergeEntry(
	current: BacklogEntry,
	patch: {
		what?: string;
		progress?: string;
		anchors?: string;
		boundary?: string;
	},
): BacklogEntry {
	const next: BacklogEntry = { ...current };
	if (patch.what !== undefined) next.what = patch.what.trim();
	if (patch.anchors !== undefined) next.anchors = patch.anchors.trim();
	if (patch.progress !== undefined) {
		if (patch.progress.trim()) next.progress = patch.progress.trim();
		else delete next.progress;
	}
	if (patch.boundary !== undefined) {
		if (patch.boundary.trim()) next.boundary = patch.boundary.trim();
		else delete next.boundary;
	}
	return next;
}
