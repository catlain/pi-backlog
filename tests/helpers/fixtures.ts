/**
 * 测试通用造数：change backlog-entry-context-completeness 后「到哪了」必填且 ≥80 字符，
 * 各测试文件的种子统一用此常量（81 字符，避开下限边界值的语义——边界值归
 * entry-context-completeness.test.ts 的 §3.2 专测）。
 */
import * as os from "node:os";
import * as path from "node:path";

export const PROGRESS_OK = "到".repeat(81);

/** 独立项目根（沙箱 tmpdir 下唯一，用例间零共享） */
export function makeProjectRoot(): string {
	return path.join(
		os.tmpdir(),
		`pi-backlog-proj-${Math.random().toString(36).slice(2, 10)}`,
	);
}
