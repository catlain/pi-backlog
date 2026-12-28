/**
 * 写操作测试 — backlog_edit（改）
 * （change backlog-tool tasks 2.5 — spec「条目格式与最小校验」「工具面五件与 memory_* 同构」）
 *
 * edit 语义（实证 lib/entry-write.ts + lib/entry-common.ts）：
 * - 传了才改：只传部分字段合法，未传字段逐字保留；what/anchors 必填两项
 *   在锁内合并后复验（改后不得是坏条目）；
 * - 四字段全不传 → 零字段守卫拒绝（静默写回相同内容报「已更新」是误导）；
 * - 可选字段（到哪了/边界）undefined=不改、空白串=清除该字段行；
 * - 文件名安全与 notFound 在定位/锁内分层拦截。
 */
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { executeAdd, executeEdit } from "../lib/entry-write";
import type { BacklogToolResult } from "../lib/types";

/** 独立项目根（沙箱 tmpdir 下唯一，用例间零共享） */
function makeProjectRoot(): string {
	return path.join(
		os.tmpdir(),
		`pi-backlog-proj-${Math.random().toString(36).slice(2, 10)}`,
	);
}

/** 种子一条挂账，返回回执（含 details.fileName 身份名） */
function seed(root: string): BacklogToolResult {
	mkdirSync(root, { recursive: true });
	return executeAdd(
		{ what: "原描述", anchors: "原锚点", boundary: "原边界" },
		root,
	);
}

/** 读种子条目盘上内容 */
function seededText(root: string, added: BacklogToolResult): string {
	return readFileSync(
		path.join(root, ".pi", "backlog", added.details.fileName as string),
		"utf-8",
	);
}

describe("backlog_edit — 字段合并与必随校验", () => {
	it("改 what+anchors → 盘上更新为新值", () => {
		const root = makeProjectRoot();
		const added = seed(root);
		const result = executeEdit(
			{
				fileName: added.details.fileName as string,
				what: "新描述",
				anchors: "新锚点",
			},
			root,
		);
		expect(result.isError).toBeUndefined();
		expect(result.details.fileName).toBe(added.details.fileName);
		const text = seededText(root, added);
		expect(text).toContain("# 新描述");
		expect(text).toContain("- 涉及: 新锚点");
		expect(text).toContain("- 边界: 原边界"); // 未传的可选字段保持
	});

	it("只传 progress（不传 what/anchors）→ 成功，what/anchors 与改前逐字相同", () => {
		const root = makeProjectRoot();
		const added = seed(root);
		const before = seededText(root, added);
		const result = executeEdit(
			{ fileName: added.details.fileName as string, progress: "只改进展" },
			root,
		);
		expect(result.isError).toBeUndefined();
		expect(result.details.fileName).toBe(added.details.fileName);
		const after = seededText(root, added);
		expect(after).toContain("# 原描述");
		expect(after).toContain("- 涉及: 原锚点");
		expect(after).not.toBe(before); // progress 确已更新
		expect(after.replace("- 到哪了: 只改进展\n", "")).toBe(before); // 其余行逐字相同
	});

	it("可选字段传空白串=清除该字段行", () => {
		const root = makeProjectRoot();
		const added = seed(root);
		const result = executeEdit(
			{
				fileName: added.details.fileName as string,
				what: "原描述",
				anchors: "原锚点",
				boundary: "",
			},
			root,
		);
		expect(result.isError).toBeUndefined();
		const text = seededText(root, added);
		expect(text).not.toContain("边界:");
	});

	it("清必填项（anchors 空白串）→ 拒绝且盘上保持原值", () => {
		const root = makeProjectRoot();
		const added = seed(root);
		const result = executeEdit(
			{
				fileName: added.details.fileName as string,
				what: "原描述",
				anchors: "   ",
			},
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("涉及");
		expect(seededText(root, added)).toContain("- 涉及: 原锚点");
	});

	it("目标不存在 → notFound 拒绝（目录在、文件不在的可达路径）", () => {
		const root = makeProjectRoot();
		mkdirSync(path.join(root, ".pi", "backlog"), { recursive: true });
		const result = executeEdit(
			{ fileName: "ghost.md", what: "x", anchors: "y" },
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("目标不存在");
	});

	it("backlog 目录缺失 → notFound 拒绝（进锁前守卫，不再锁内 mkdir ENOENT 崩溃）", () => {
		const root = makeProjectRoot();
		mkdirSync(root, { recursive: true }); // 只建项目根，.pi/backlog 不存在
		const result = executeEdit(
			{ fileName: "ghost.md", what: "x", anchors: "y" },
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("目标不存在");
	});

	it("非法文件名（.. 穿越）→ 定位即拒", () => {
		const root = makeProjectRoot();
		mkdirSync(root, { recursive: true });
		const result = executeEdit(
			{ fileName: "../evil.md", what: "x", anchors: "y" },
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("非法文件名");
		expect(existsSync(path.join(root, "evil.md"))).toBe(false);
	});

	it("只传 what → 成功，progress/anchors 不变", () => {
		const root = makeProjectRoot();
		const added = seed(root);
		const result = executeEdit(
			{ fileName: added.details.fileName as string, what: "新描述" },
			root,
		);
		expect(result.isError).toBeUndefined();
		const text = seededText(root, added);
		expect(text).toContain("# 新描述");
		expect(text).toContain("- 涉及: 原锚点");
		expect(text).toContain("- 边界: 原边界");
		expect(text).not.toContain("到哪了:"); // 种子无 progress，未传则不得新增
	});

	it("传 what 空白串 → 锁内复验拒绝「是什么」且盘上保持原值", () => {
		const root = makeProjectRoot();
		const added = seed(root);
		const result = executeEdit(
			{ fileName: added.details.fileName as string, what: "" },
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("是什么");
		expect(result.content[0].text).toContain("本次修改未落盘");
		expect(seededText(root, added)).toContain("# 原描述");
	});

	it("只传 anchors 空白串 → 锁内复验拒绝「涉及」且盘上保持原值", () => {
		const root = makeProjectRoot();
		const added = seed(root);
		const result = executeEdit(
			{ fileName: added.details.fileName as string, anchors: "" },
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("涉及");
		expect(seededText(root, added)).toContain("- 涉及: 原锚点");
	});

	it("四字段全不传 → 零字段守卫拒绝且 mtime/内容不变", () => {
		const root = makeProjectRoot();
		const added = seed(root);
		const filePath = path.join(root, ".pi", "backlog", added.details.fileName as string);
		const mtimeBefore = statSync(filePath).mtimeMs;
		const textBefore = readFileSync(filePath, "utf-8");
		const result = executeEdit(
			{ fileName: added.details.fileName as string },
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("至少传一个");
		expect(statSync(filePath).mtimeMs).toBe(mtimeBefore);
		expect(readFileSync(filePath, "utf-8")).toBe(textBefore);
	});
});
