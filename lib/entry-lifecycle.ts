/**
 * 生命周期操作 — backlog_close（核销）/ backlog_delete（物理移除）
 *
 * close = 核销：状态翻 closed、文件保留在盘（默认 list 不再出现、
 * status=closed 显式可见，R2/D3）——与记忆 rename 的整理语义不同构。
 * delete = 物理移除。两件均锁目标条目文件。
 */

import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { locateTarget, notFound } from "./entry-common";
import { parseEntry, scopeLabel, serializeEntry } from "./storage";
import type { BacklogToolResult } from "./types";
import { isLockTimeoutError, lockTimeoutResult, withEntryLock } from "./write-lock";

/** backlog_close：关闭=核销（状态翻 closed，文件保留在盘可考古） */
export function executeClose(
	params: { fileName?: string; scope?: string },
	cwd: string,
): BacklogToolResult {
	const located = locateTarget(params.fileName, params.scope, cwd);
	if ("content" in located) return located;
	const { filePath, scope } = located;
	// 目录缺失先回 notFound（withFileLock 的 mkdir 非递归会先抛 ENOENT）
	if (!existsSync(path.dirname(filePath))) return notFound(filePath, scope);
	try {
		return withEntryLock(filePath, () => {
			if (!existsSync(filePath)) return notFound(filePath, scope);
			const current = parseEntry(path.basename(filePath), readFileSync(filePath, "utf-8"));
			if (current.status === "closed") {
				return {
					content: [
						{
							type: "text",
							text: `ℹ️ 该条目已是 closed 态（核销幂等）：${filePath}（文件保留在盘，可考古）`,
						},
					],
					details: { fileName: path.basename(filePath), scope, status: "closed" },
				};
			}
			writeFileSync(filePath, serializeEntry({ ...current, status: "closed" }), "utf-8");
			return {
				content: [
					{
						type: "text",
						text:
							`✅ 已核销（closed）：${filePath}\n` +
							"条目文件保留在盘（默认 list 不再出现，backlog_list status=closed 显式可见）。",
					},
				],
				details: { fileName: path.basename(filePath), scope, status: "closed" },
			};
		});
	} catch (err: unknown) {
		if (isLockTimeoutError(err)) return lockTimeoutResult(filePath);
		throw err;
	}
}

/** backlog_delete：删=物理移除（与 close 的核销语义相反，desc 已区分） */
export function executeDelete(
	params: { fileName?: string; scope?: string },
	cwd: string,
): BacklogToolResult {
	const located = locateTarget(params.fileName, params.scope, cwd);
	if ("content" in located) return located;
	const { filePath, scope } = located;
	// 目录缺失先回 notFound（withFileLock 的 mkdir 非递归会先抛 ENOENT）
	if (!existsSync(path.dirname(filePath))) return notFound(filePath, scope);
	try {
		return withEntryLock(filePath, () => {
			if (!existsSync(filePath)) return notFound(filePath, scope);
			unlinkSync(filePath);
			return {
				content: [
					{
						type: "text",
						text: `🗑️ 已物理移除（${scopeLabel(scope)}层）：${filePath}`,
					},
				],
				details: { fileName: path.basename(filePath), scope, deleted: true },
			};
		});
	} catch (err: unknown) {
		if (isLockTimeoutError(err)) return lockTimeoutResult(filePath);
		throw err;
	}
}
