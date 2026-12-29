/**
 * 写锁编排（pi-memory lib/write-lock.ts 先例同构，差异：backlog 无索引）
 *
 * 差异说明：一条一文件天然免索引（D2），无 MEMORY.md 同构物 → 无索引锁，
 * 每次写只锁一个目标：
 *   - backlog_add：锁 backlog 目录本身（防两会话同秒生成同名文件互相覆盖）
 *   - backlog_edit / close / delete：锁目标条目文件
 * 锁外纯参数校验、锁内盘面校验与落盘；超时 fail-closed isError 回执。
 */

import { withFileLock } from "@pi-atelier/shared-utils/file-lock";
import type { BacklogToolResult } from "./types";

/** 单目标锁（同步；T 同步返回——backlog 写链全程无 await） */
export function withEntryLock<T>(lockTarget: string, fn: () => T): T {
	return withFileLock(lockTarget, fn);
}

/** 锁超时判定（单源化：re-export 自 shared-utils 1.13.0，name 精确 + message 兜底双通道；与 pi-memory lib/write-lock.ts 同构） */
export { isLockTimeoutError } from "@pi-atelier/shared-utils/file-lock";

/** 锁超时 fail-closed 回执（沿 pi-memory lockTimeoutResult 同构） */
export function lockTimeoutResult(targetDesc: string): BacklogToolResult & {
	isError: true;
} {
	return {
		content: [
			{
				type: "text",
				text:
					`⏳ 等待文件锁超时，放弃写入 ${targetDesc}。\n` +
					"其他会话可能正在写入同一目标，请稍后重试（fail-closed：宁可放弃也不覆盖他方写入）。",
			},
		],
		details: {},
		isError: true,
	};
}
