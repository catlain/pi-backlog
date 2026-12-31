/**
 * 状态翻转测试 — backlog_edit 的 status 参数（change backlog-in-progress-status D1/D2）
 *
 * 实证口径（lib/entry-status.ts resolveStatusTransition）：仅 open ↔ in_progress 互转；
 * 非法值 / closed 条目 → 拒绝且本次修改不落盘（fail-closed）；同态仅传 status → 幂等回执不写盘；
 * 同态还带字段 → status 保持、字段照常落盘；翻转与四字段合并正交。
 * closed 无 reopen 通道（重开 = backlog_add 新建 + 旧条目保持 closed）。
 */
import { statSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { executeEdit } from "../lib/entry-write";
import { executeClose } from "../lib/entry-lifecycle";
import { makeProjectRoot, PROGRESS_OK, readEntryText, seedEditEntry } from "./helpers/fixtures";

describe("backlog_edit — status 翻转", () => {
	it("open → in_progress：状态行落盘、回执带进行中语义、details.status 回传、四字段不变", () => {
		const root = makeProjectRoot();
		const added = seedEditEntry(root);
		const result = executeEdit(
			{ fileName: added.details.fileName as string, status: "in_progress" },
			root,
		);
		expect(result.isError).toBeUndefined();
		expect(result.content[0].text).toContain("已标为进行中");
		expect(result.content[0].text).toContain("不再跟进");
		expect(result.details.status).toBe("in_progress");
		const text = readEntryText(root, added);
		expect(text).toContain("- 状态: in_progress");
		expect(text).toContain("# 原描述");
		expect(text).toContain(`- 到哪了: ${PROGRESS_OK}`);
	});

	it("in_progress → open 退回：状态行落盘、回执「可被认领」", () => {
		const root = makeProjectRoot();
		const added = seedEditEntry(root);
		const fileName = added.details.fileName as string;
		executeEdit({ fileName, status: "in_progress" }, root);
		const result = executeEdit({ fileName, status: "open" }, root);
		expect(result.isError).toBeUndefined();
		expect(result.content[0].text).toContain("已退回 open");
		expect(result.details.status).toBe("open");
		expect(readEntryText(root, added)).toContain("- 状态: open");
	});

	it("零字段守卫已扩：四字段 + status 全不传才拒，文案含 status", () => {
		const root = makeProjectRoot();
		const added = seedEditEntry(root);
		const result = executeEdit({ fileName: added.details.fileName as string }, root);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("status 至少传一个");
	});

	it("翻转幂等：已是目标态仅传 status → 非 isError、不写盘（mtime / 内容不变）", () => {
		const root = makeProjectRoot();
		const added = seedEditEntry(root);
		const fileName = added.details.fileName as string;
		const filePath = path.join(root, ".pi", "backlog", fileName);
		executeEdit({ fileName, status: "in_progress" }, root);
		const mtimeBefore = statSync(filePath).mtimeMs;
		const textBefore = readFileSync(filePath, "utf-8");
		const result = executeEdit({ fileName, status: "in_progress" }, root);
		expect(result.isError).toBeUndefined();
		expect(result.content[0].text).toContain("翻转幂等");
		expect(result.content[0].text).toContain("未写盘");
		expect(statSync(filePath).mtimeMs).toBe(mtimeBefore);
		expect(readFileSync(filePath, "utf-8")).toBe(textBefore);
	});

	it("同态还带字段：status 保持、字段照常落盘，回执「状态保持 in_progress」", () => {
		const root = makeProjectRoot();
		const added = seedEditEntry(root);
		const fileName = added.details.fileName as string;
		executeEdit({ fileName, status: "in_progress" }, root);
		const result = executeEdit(
			{ fileName, status: "in_progress", progress: "补写进展" },
			root,
		);
		expect(result.isError).toBeUndefined();
		expect(result.content[0].text).toContain("状态保持 in_progress");
		const text = readEntryText(root, added);
		expect(text).toContain("- 状态: in_progress");
		expect(text).toContain("- 到哪了: 补写进展");
	});

	it("status + progress 同调用：翻转与补写一次落盘（承接场景）", () => {
		const root = makeProjectRoot();
		const added = seedEditEntry(root);
		const result = executeEdit(
			{
				fileName: added.details.fileName as string,
				status: "in_progress",
				progress: "由 change X 承接",
			},
			root,
		);
		expect(result.isError).toBeUndefined();
		expect(result.content[0].text).toContain("已标为进行中");
		const text = readEntryText(root, added);
		expect(text).toContain("- 状态: in_progress");
		expect(text).toContain("- 到哪了: 由 change X 承接");
	});

	it("非法 status 值（closed）→ 拒绝且盘上不变", () => {
		const root = makeProjectRoot();
		const added = seedEditEntry(root);
		const result = executeEdit(
			{ fileName: added.details.fileName as string, status: "closed" },
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("非法 status");
		expect(readEntryText(root, added)).toContain("- 状态: open");
	});

	it("closed 条目传 status=in_progress → 拒绝、指向 backlog_add 新建路径", () => {
		const root = makeProjectRoot();
		const added = seedEditEntry(root);
		const fileName = added.details.fileName as string;
		executeClose({ fileName }, root);
		const result = executeEdit({ fileName, status: "in_progress" }, root);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("无 reopen 通道");
		expect(result.content[0].text).toContain("backlog_add");
		expect(readEntryText(root, added)).toContain("- 状态: closed");
	});

	it("翻转与四字段合并正交：多段条目翻转后，仅状态行变、其余逐字相同", () => {
		const root = makeProjectRoot();
		const multi = seedEditEntry(root, {
			what: "多段",
			anchors: "a\n\nb",
			// 首段凑够 80 字符粗筛（仅 add 路径），第二段验证翻转不动续行结构
			progress: `${PROGRESS_OK}\n\n  缩进第二段`,
			boundary: "边界",
		});
		const textBefore = readEntryText(root, multi);
		const result = executeEdit(
			{ fileName: multi.details.fileName as string, status: "in_progress" },
			root,
		);
		expect(result.isError).toBeUndefined();
		const textAfter = readEntryText(root, multi);
		expect(textAfter).toContain("- 状态: in_progress");
		expect(textAfter.replace("- 状态: in_progress", "- 状态: open")).toBe(textBefore);
	});
});
