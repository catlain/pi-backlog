/**
 * 条目状态翻转 — backlog_edit 的 status 参数判定与回执文案
 * （change backlog-in-progress-status D2）
 *
 * 三态 open | in_progress | closed 中仅 open ↔ in_progress 可经 edit 互转；
 * closed 无 reopen 通道（既有决策维持：重开 = backlog_add 新建 + 旧条目保持 closed 作考古）。
 * 与四字段合并（entry-common.ts mergeEntry）不同质：涉非法值 / closed 守卫 / 幂等不写盘，
 * 故独立成模块，executeEdit 在锁内 merge 前调用。
 */

import * as path from "node:path";
import { reject, scopeLabel } from "./storage";
import type { BacklogScope, BacklogToolResult, EntryStatus } from "./types";

/** 判定所需的最小参数面（executeEdit 的 params 结构兼容） */
export interface StatusEditableParams {
	status?: string;
	what?: unknown;
	progress?: unknown;
	anchors?: unknown;
	boundary?: unknown;
}

/** 翻转判定结果：proceed = 继续合并落盘（next 为目标态）；result = 直接回执（拒绝 / 幂等） */
export type StatusTransition =
	| { kind: "proceed"; next: EntryStatus }
	| { kind: "result"; result: BacklogToolResult };

/**
 * 判定 status 翻转：未传 status → 保持当前态；非法值 / closed 条目 → 拒绝（本次修改不落盘）；
 * 同态且仅传 status → 幂等回执不写盘（mtime 不动）；同态还带字段 → 保持、走合并落盘；异态 → 翻转。
 */
export function resolveStatusTransition(
	current: EntryStatus,
	params: StatusEditableParams,
	target: { filePath: string; scope: BacklogScope },
): StatusTransition {
	if (params.status === undefined) return { kind: "proceed", next: current };
	const requested = params.status;
	// 直判收窄为 "open" | "in_progress"（closed 不在其中）
	if (requested !== "open" && requested !== "in_progress") {
		return {
			kind: "result",
			result: reject(
				`❌ 非法 status「${requested}」：edit 仅接受 open / in_progress 互转（closed 走 backlog_close）\n（本次修改未落盘）`,
			),
		};
	}
	if (current === "closed") {
		return {
			kind: "result",
			result: reject(
				"❌ closed 条目不可经 edit 改状态（无 reopen 通道）\n" +
					"要重开：backlog_add 同内容新建（「到哪了」补改判记录），本条保持 closed 作考古\n（本次修改未落盘）",
			),
		};
	}
	if (current === requested) {
		const onlyStatus =
			params.what === undefined &&
			params.progress === undefined &&
			params.anchors === undefined &&
			params.boundary === undefined;
		if (onlyStatus) {
			return {
				kind: "result",
				result: {
					content: [
						{
							type: "text",
							text: `ℹ️ 该条目已是 ${requested} 态（翻转幂等，未写盘）：${target.filePath}`,
						},
					],
					details: {
						fileName: path.basename(target.filePath),
						scope: target.scope,
						status: requested,
					},
				},
			};
		}
		return { kind: "proceed", next: current };
	}
	return { kind: "proceed", next: requested };
}

/** edit 回执文案：翻转带状态语义（进行中→其他会话不跟；退回→可认领）；未翻转沿既有「已更新」 */
export function updatedText(
	prev: EntryStatus,
	next: EntryStatus,
	scope: BacklogScope,
	filePath: string,
): string {
	const where = `（${scopeLabel(scope)}层）：${filePath}`;
	if (prev === "open" && next === "in_progress") {
		return (
			`✅ 已标为进行中（in_progress）${where}\n` +
			"其他会话 backlog_list 见 [进行中] 即不再跟进；处置完毕 backlog_close 核销。"
		);
	}
	if (prev === "in_progress" && next === "open") {
		return `✅ 已退回 open（可被认领）${where}`;
	}
	const kept = next === "in_progress" ? "（状态保持 in_progress）" : "";
	return `✅ 已更新${kept}${where}`;
}
