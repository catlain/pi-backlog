/**
 * backlog-entry-context-completeness 验收共享件（§3.2/§3.3/§3.4 三组用例共用）。
 * 仅被 entry-context-completeness.test.ts 消费；不放 lib（纯测试造数）。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { executeAdd } from "../../lib/entry-write";
import { serializeEntry } from "../../lib/storage";
import { PROGRESS_OK } from "./fixtures";

/** 恰 80 字符（粗筛下限边界值）/ 79 字符（拒绝边界）；81 字符普通合法值在 fixtures */
export const PROGRESS_79 = "到".repeat(79);
export const PROGRESS_80 = "到".repeat(80);
export { PROGRESS_OK } from "./fixtures";
/** C-1 拒绝回执的关键句（delta spec THEN 逐字） */
export const C1_TEXT =
	"锚点须指向证据本身（文件 / 文档 / commit / 会话记录），不指向池文件的转述";

export function makeProjectRoot(): string {
	return path.join(
		os.tmpdir(),
		`pi-backlog-ctx-${Math.random().toString(36).slice(2, 10)}`,
	);
}
export function backlogDir(root: string): string {
	return path.join(root, ".pi", "backlog");
}
export function entryFile(root: string, fileName: string): string {
	return path.join(backlogDir(root), fileName);
}
/** 种子一条合法 open 条目（81 字符「到哪了」），回传 add 结果 */
export function seed(root: string, what = "种子条目") {
	return executeAdd(
		{ what, anchors: "seed-anchor", progress: PROGRESS_OK },
		root,
	);
}
/** 绕过 add 直写一条「到哪了」<80 的存量条目（模拟旧数据），回传文件名 */
export function seedLegacyShortProgress(root: string): string {
	mkdirSync(backlogDir(root), { recursive: true });
	const fileName = "20260101-000000-legacy.md";
	const text = serializeEntry({
		fileName,
		what: "存量短进展条目",
		status: "open",
		progress: "早期记录，未满 80 字",
		anchors: "legacy-anchor",
	});
	writeFileSync(entryFile(root, fileName), text, "utf-8");
	return fileName;
}
