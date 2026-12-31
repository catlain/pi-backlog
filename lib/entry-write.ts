/**
 * 写操作 — backlog_add（增）/ backlog_edit（改）
 *
 * 编排：add 锁外纯参数校验 → 锁内落盘（pi-memory 先例同构）；edit 零字段
 * 守卫 + 锁内合并后复验（权威检查，支持部分更新）；超时 fail-closed
 * isError 回执。add 锁目录（防同秒同名互相覆盖）、edit 锁目标条目文件。
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { locateTarget, mergeEntry, notFound } from "./entry-common";
import { resolveStatusTransition, updatedText } from "./entry-status";
import {
	ensureDir,
	generateEntryFileName,
	parseEntry,
	parseScope,
	reject,
	resolveBacklogDir,
	scopeLabel,
	serializeEntry,
	validateEntryFields,
} from "./storage";
import type { BacklogEntry, BacklogToolResult } from "./types";
import { isLockTimeoutError, lockTimeoutResult, withEntryLock } from "./write-lock";

/** 退役池载体黑名单（C-1）：子串判据——路径形态与裸文件名锚点同命中 */
const RETIRED_POOL_MARKER = "backlog-pool--";

/** backlog_add：增（目录幂等自建 R1；文件名自动生成，回执返回文件名与层级） */
export function executeAdd(
	params: {
		what?: string;
		progress?: string;
		anchors?: string;
		boundary?: string;
		scope?: string;
	},
	cwd: string,
): BacklogToolResult {
	// 锁外纯参数校验（R3 三项 + C-1 池载体黑名单 + 80 字符粗筛；粗筛仅 add 路径）
	const validationError = validateEntryFields(params);
	if (validationError) return reject(validationError);
	if (params.anchors!.includes(RETIRED_POOL_MARKER)) {
		return reject(
			"❌ 锚点须指向证据本身（文件 / 文档 / commit / 会话记录），不指向池文件的转述",
		);
	}
	const progressLen = (params.progress ?? "").length;
	if (progressLen < 80) {
		return reject(
			`❌ 「到哪了」不足 80 字符（粗筛下限，挡零上下文条目；当前 ${progressLen} 字符）`,
		);
	}

	const scope = parseScope(params.scope);
	const dir = resolveBacklogDir(scope, cwd);
	ensureDir(dir);
	try {
		// 目录级互斥：防两会话同秒生成同名文件互相覆盖（锁键 = 目录本身）
		return withEntryLock(dir, () => {
			const fileName = generateEntryFileName((name) => existsSync(path.join(dir, name)));
			if (!fileName) {
				return reject("❌ 生成条目文件名失败（重试后仍冲突），请稍后重试");
			}
			const entry: BacklogEntry = {
				fileName,
				what: params.what!.trim(),
				status: "open",
				progress: params.progress?.trim() || undefined,
				anchors: params.anchors!.trim(),
				boundary: params.boundary?.trim() || undefined,
			};
			writeFileSync(path.join(dir, fileName), serializeEntry(entry), "utf-8");
			return {
				content: [
					{
						type: "text",
						text:
							`✅ 已挂账（${scopeLabel(scope)}层）：${path.join(dir, fileName)}\n` +
							`文件名：${fileName}（即条目身份，backlog_edit / backlog_close / ` +
							"backlog_delete 用它定位；backlog_list 默认列出 open 条目）",
					},
				],
				details: { fileName, scope, status: "open" },
			};
		});
	} catch (err: unknown) {
		if (isLockTimeoutError(err)) return lockTimeoutResult(`${dir} 下的新条目`);
		throw err;
	}
}

/** backlog_edit：改（传了才改；边界空白串=清除、到哪了空白串被复验拒绝；必填三项锁内合并后复验；status 仅 open ↔ in_progress 互转，判定见 entry-status.ts） */
export function executeEdit(
	params: {
		fileName?: string;
		scope?: string;
		what?: string;
		progress?: string;
		anchors?: string;
		boundary?: string;
		status?: string;
	},
	cwd: string,
): BacklogToolResult {
	// 零字段守卫：四字段全不传时 merged=current，会静默写回相同内容并报「已更新」——误导
	if (
		params.what === undefined &&
		params.progress === undefined &&
		params.anchors === undefined &&
		params.boundary === undefined &&
		params.status === undefined
	) {
		return reject(
			"未传任何可修改字段（what / progress / anchors / boundary / status 至少传一个）",
		);
	}
	// 锁外仅做文件名安全定位；字段校验收敛到锁内合并后复验（支持部分更新）
	const located = locateTarget(params.fileName, params.scope, cwd);
	if ("content" in located) return located;

	const { filePath, scope } = located;
	// 目录缺失先回 notFound（withFileLock 的 mkdir 非递归会先抛 ENOENT）
	if (!existsSync(path.dirname(filePath))) return notFound(filePath, scope);
	try {
		return withEntryLock(filePath, () => {
			if (!existsSync(filePath)) return notFound(filePath, scope);
			const current = parseEntry(path.basename(filePath), readFileSync(filePath, "utf-8"));
			// status 翻转判定在 merge 前（entry-status.ts）：拒绝 / 幂等直接回执，否则带目标态继续合并
			const transition = resolveStatusTransition(current.status, params, { filePath, scope });
			if (transition.kind === "result") return transition.result;
			const merged = mergeEntry(current, params);
			merged.status = transition.next;
			// 合并后复验三项（edit 不得把条目改成坏条目）
			const mergedError = validateEntryFields({
				what: merged.what,
				progress: merged.progress,
				anchors: merged.anchors,
			});
			if (mergedError) {
				return reject(`${mergedError}\n（本次修改未落盘）`);
			}
			writeFileSync(filePath, serializeEntry(merged), "utf-8");
			return {
				content: [
					{
						type: "text",
						text: updatedText(current.status, transition.next, scope, filePath),
					},
				],
				details: { fileName: path.basename(filePath), scope, status: transition.next },
			};
		});
	} catch (err: unknown) {
		if (isLockTimeoutError(err)) return lockTimeoutResult(filePath);
		throw err;
	}
}
