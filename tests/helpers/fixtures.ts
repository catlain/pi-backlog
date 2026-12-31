/**
 * 测试通用造数：change backlog-entry-context-completeness 后「到哪了」必填且 ≥80 字符，
 * 各测试文件的种子统一用此常量（81 字符，避开下限边界值的语义——边界值归
 * entry-context-completeness.test.ts 的 §3.2 专测）。
 */
import { mkdirSync, readFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { executeAdd } from "../../lib/entry-write";
import type { BacklogToolResult } from "../../lib/types";

export const PROGRESS_OK = "到".repeat(81);

/** 独立项目根（沙箱 tmpdir 下唯一，用例间零共享） */
export function makeProjectRoot(): string {
	return path.join(
		os.tmpdir(),
		`pi-backlog-proj-${Math.random().toString(36).slice(2, 10)}`,
	);
}

/** 种子一条四字段齐全的项目级挂账（entry-edit / entry-status 测试共用），返回回执（details.fileName 为身份名） */
export function seedEditEntry(
	root: string,
	fields: { what?: string; anchors?: string; progress?: string; boundary?: string } = {},
): BacklogToolResult {
	mkdirSync(root, { recursive: true });
	return executeAdd(
		{
			what: fields.what ?? "原描述",
			anchors: fields.anchors ?? "原锚点",
			progress: fields.progress ?? PROGRESS_OK,
			boundary: fields.boundary ?? "原边界",
		},
		root,
	);
}

/** 读种子条目盘上文本 */
export function readEntryText(root: string, added: BacklogToolResult): string {
	return readFileSync(
		path.join(root, ".pi", "backlog", added.details.fileName as string),
		"utf-8",
	);
}

/** 种子一条项目级 open 挂账（是什么可定制，涉及 = 「锚点-」+ 是什么，到哪了 = PROGRESS_OK）——query / lifecycle 测试共用 */
export function seedOpenEntry(root: string, what: string): BacklogToolResult {
	return executeAdd({ what, anchors: `锚点-${what}`, progress: PROGRESS_OK }, root);
}
