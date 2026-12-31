/**
 * 查询三态过滤测试 — backlog_list 的 available / in_progress 档与进行中标注
 * （change backlog-in-progress-status D3/D4）
 *
 * 实证口径（lib/entry-query.ts matchesStatus / entryFlag）：open 档含 in_progress（未核销全可见）；
 * available = 纯 open；in_progress 条目标注 [进行中 · MM-DD HH:mm]（文件 mtime）；
 * closed / all 档语义不变。单态/双态过滤与层级过滤见 entry-query.test.ts。
 */
import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { executeEdit } from "../lib/entry-write";
import { executeClose } from "../lib/entry-lifecycle";
import { executeList } from "../lib/entry-query";
import { GLOBAL_BACKLOG_DIR } from "../lib/types";
import { makeProjectRoot, seedOpenEntry } from "./helpers/fixtures";

/** 全局 backlog 目录在文件内被用例共享（GLOBAL_BACKLOG_DIR 模块加载时固化），每例前清空 */
beforeEach(() => {
	rmSync(GLOBAL_BACKLOG_DIR, { recursive: true, force: true });
});

/** 种子纯 open + in_progress + closed 各一条 */
function seedThree(root: string) {
	const open = seedOpenEntry(root, "纯 open");
	const prog = seedOpenEntry(root, "在途");
	const closed = seedOpenEntry(root, "已关");
	executeEdit({ fileName: prog.details.fileName as string, status: "in_progress" }, root);
	executeClose({ fileName: closed.details.fileName as string }, root);
	return { open, prog, closed };
}

describe("backlog_list — 三态过滤", () => {
	it("缺省 open 含 in_progress，带 [进行中 · MM-DD HH:mm] 标注；纯 open 无标注", () => {
		const root = makeProjectRoot();
		const { open, prog, closed } = seedThree(root);
		const result = executeList({}, root);
		expect(result.details.total).toBe(2);
		const text = result.content[0].text;
		expect(text).toContain(`${open.details.fileName} — 纯 open`); // 文件名直接接 —，无标注
		expect(text).toMatch(
			new RegExp(`${prog.details.fileName} \\[进行中 · \\d{2}-\\d{2} \\d{2}:\\d{2}\\] — 在途`),
		);
		expect(text).not.toContain(closed.details.fileName as string);
	});

	it('status="available"：只列纯 open，在途的不出现（挑没人跟进的任务）', () => {
		const root = makeProjectRoot();
		const { open, prog } = seedThree(root);
		const result = executeList({ status: "available" }, root);
		expect(result.details.total).toBe(1);
		expect(result.details.status).toBe("available");
		const text = result.content[0].text;
		expect(text).toContain(open.details.fileName as string);
		expect(text).not.toContain(prog.details.fileName as string);
	});

	it('status="in_progress"：只列在途', () => {
		const root = makeProjectRoot();
		const { open, prog } = seedThree(root);
		const result = executeList({ status: "in_progress" }, root);
		expect(result.details.total).toBe(1);
		const text = result.content[0].text;
		expect(text).toContain(prog.details.fileName as string);
		expect(text).not.toContain(open.details.fileName as string);
	});

	it('status="closed" 仍是纯 closed，不含 in_progress', () => {
		const root = makeProjectRoot();
		const { prog, closed } = seedThree(root);
		const result = executeList({ status: "closed" }, root);
		expect(result.details.total).toBe(1);
		const text = result.content[0].text;
		expect(text).toContain(closed.details.fileName as string);
		expect(text).not.toContain(prog.details.fileName as string);
	});

	it('status="all" 三态都列', () => {
		const root = makeProjectRoot();
		seedThree(root);
		const result = executeList({ status: "all" }, root);
		expect(result.details.total).toBe(3);
	});

	it("全在途时 available 空态文案区分「没任务」与「全在途」", () => {
		const root = makeProjectRoot();
		const prog = seedOpenEntry(root, "唯一在途");
		executeEdit({ fileName: prog.details.fileName as string, status: "in_progress" }, root);
		const result = executeList({ status: "available" }, root);
		expect(result.details.total).toBe(0);
		expect(result.content[0].text).toContain("available");
		expect(result.content[0].text).toContain("全已在途");
	});
});
