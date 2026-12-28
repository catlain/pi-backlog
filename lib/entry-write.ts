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
	// 锁外纯参数校验（R3 最小校验仅两项）
	const validationError = validateEntryFields(params);
	if (validationError) return reject(validationError);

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

/** backlog_edit：改（传了才改；可选字段传空白串=清除该字段行；必填两项锁内合并后复验） */
export function executeEdit(
	params: {
		fileName?: string;
		scope?: string;
		what?: string;
		progress?: string;
		anchors?: string;
		boundary?: string;
	},
	cwd: string,
): BacklogToolResult {
	// 零字段守卫：四字段全不传时 merged=current，会静默写回相同内容并报「已更新」——误导
	if (
		params.what === undefined &&
		params.progress === undefined &&
		params.anchors === undefined &&
		params.boundary === undefined
	) {
		return reject(
			"未传任何可修改字段（what / progress / anchors / boundary 至少传一个）",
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
			const merged = mergeEntry(current, params);
			// 合并后复验两项（edit 不得把条目改成坏条目）
			const mergedError = validateEntryFields({
				what: merged.what,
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
						text: `✅ 已更新（${scopeLabel(scope)}层）：${filePath}`,
					},
				],
				details: { fileName: path.basename(filePath), scope },
			};
		});
	} catch (err: unknown) {
		if (isLockTimeoutError(err)) return lockTimeoutResult(filePath);
		throw err;
	}
}
