/**
 * 查询测试 — backlog_list（状态过滤 / 层级过滤 / 空态 / 坏文件披露）
 * （change backlog-tool tasks 2.5 — spec「工具面五件与 memory_* 同构」）
 *
 * 实证口径（lib/entry-query.ts）：scope 缺省/非法 → "all"（两级都查并标注层级）；
 * status 缺省 → "open"（closed 考古走显式过滤）。close/delete 行为见 entry-lifecycle.test.ts。
 */
import { mkdirSync, rmSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { executeAdd } from "../lib/entry-write";
import { executeClose } from "../lib/entry-lifecycle";
import { executeList } from "../lib/entry-query";
import { GLOBAL_BACKLOG_DIR, type BacklogToolResult } from "../lib/types";
import { makeProjectRoot, PROGRESS_OK } from "./helpers/fixtures";

/** 全局 backlog 目录在文件内被用例共享（GLOBAL_BACKLOG_DIR 模块加载时固化），每例前清空 */
beforeEach(() => {
	rmSync(GLOBAL_BACKLOG_DIR, { recursive: true, force: true });
});

/** 独立项目根（沙箱 tmpdir 下唯一，用例间零共享） */
/** 种子一条项目级 open 挂账（「到哪了」按新契约必填，≥80 字符） */
function seedOpen(root: string, what: string): BacklogToolResult {
	return executeAdd({ what, anchors: `锚点-${what}`, progress: PROGRESS_OK }, root);
}

describe("backlog_list — 状态过滤（R2）", () => {
	it("默认（缺省参数）只列 open：已核销条目不再出现", () => {
		const root = makeProjectRoot();
		const kept = seedOpen(root, "存活条目");
		const closed = seedOpen(root, "已核销条目");
		executeClose({ fileName: closed.details.fileName as string }, root);
		const result = executeList({}, root);
		expect(result.isError).toBeUndefined();
		expect(result.details.total).toBe(1);
		const text = result.content[0].text;
		expect(text).toContain(kept.details.fileName as string);
		expect(text).not.toContain(closed.details.fileName as string);
	});

	it('status="closed" 显式考古：只列已核销条目', () => {
		const root = makeProjectRoot();
		const closed = seedOpen(root, "考古目标");
		executeClose({ fileName: closed.details.fileName as string }, root);
		seedOpen(root, "还在开的");
		const result = executeList({ status: "closed" }, root);
		expect(result.details.total).toBe(1);
		const text = result.content[0].text;
		expect(text).toContain(closed.details.fileName as string);
		expect(text).toContain("[已关闭]");
		expect(text).not.toContain("还在开的");
	});

	it('status="all" 两态都列', () => {
		const root = makeProjectRoot();
		const kept = seedOpen(root, "甲");
		const closed = seedOpen(root, "乙");
		executeClose({ fileName: closed.details.fileName as string }, root);
		const result = executeList({ status: "all" }, root);
		expect(result.details.total).toBe(2);
		const text = result.content[0].text;
		expect(text).toContain(kept.details.fileName as string);
		expect(text).toContain(closed.details.fileName as string);
	});
});

describe("backlog_list — 层级过滤（R2）", () => {
	it('scope="project" 仅含项目条目，全局条目不混入', () => {
		const root = makeProjectRoot();
		const proj = seedOpen(root, "项目条目");
		const glob = executeAdd(
			{ what: "全局条目", anchors: "g", progress: PROGRESS_OK, scope: "global" },
			root,
		);
		const result = executeList({ scope: "project" }, root);
		expect(result.details.total).toBe(1);
		const text = result.content[0].text;
		expect(text).toContain(proj.details.fileName as string);
		expect(text).not.toContain(glob.details.fileName as string);
	});

	it('scope="global" 仅含全局条目，项目条目不混入', () => {
		const root = makeProjectRoot();
		const proj = seedOpen(root, "项目条目");
		const glob = executeAdd(
			{ what: "全局条目", anchors: "g", progress: PROGRESS_OK, scope: "global" },
			root,
		);
		const result = executeList({ scope: "global" }, root);
		expect(result.details.total).toBe(1);
		const text = result.content[0].text;
		expect(text).toContain(glob.details.fileName as string);
		expect(text).not.toContain(proj.details.fileName as string);
	});

	it("缺省层级（不带 scope）→ 两级都查并标注层级（spec「层级过滤查询」Scenario，沿 memory_index 缺省 all 先例）", () => {
		// 批 2 裁决：spec 原 Scenario 写「不带层级 → 仅项目级」，与实现及 memory_index 先例不符，
		// 已改 spec 对齐实现（两级都查）；本用例断言的即 sync 后的主 spec 文本，无矛盾。
		const root = makeProjectRoot();
		seedOpen(root, "项目条目");
		executeAdd({ what: "全局条目", anchors: "g", progress: PROGRESS_OK, scope: "global" }, root);
		const result = executeList({}, root);
		expect(result.details.scope).toBe("all");
		expect(result.details.total).toBe(2);
	});

	it("空目录查询 → total=0 的友好回执", () => {
		const root = makeProjectRoot();
		const result = executeList({}, root);
		expect(result.isError).toBeUndefined();
		expect(result.details.total).toBe(0);
		expect(result.content[0].text).toContain("无 open 条目");
	});
});

describe("backlog_list — 坏文件跳过披露（R2 正文）", () => {
	it("读取异常的 .md 文件被跳过，正常条目不受影响且回执披露坏文件", () => {
		const root = makeProjectRoot();
		// 正常条目 + .md 后缀子目录（readFileSync 抛 → skipped 披露）
		const seeded = executeAdd(
			{ what: "正常条目", anchors: "alpha", progress: PROGRESS_OK },
			root,
		);
		mkdirSync(path.join(root, ".pi", "backlog", "bad.md"), { recursive: true });
		const result = executeList({}, root);
		expect(result.details.total).toBe(1);
		expect(result.content[0].text).toContain(String(seeded.details.fileName));
		expect(result.content[0].text).toContain("读取失败已跳过");
		expect(result.content[0].text).toContain("bad.md");
	});
	it("零条目且有坏文件 → 空态文案后仍披露坏文件（total=0 分支不再吞披露行）", () => {
		const root = makeProjectRoot();
		mkdirSync(path.join(root, ".pi", "backlog", "bad.md"), { recursive: true });
		const result = executeList({}, root);
		expect(result.details.total).toBe(0);
		const text = result.content[0].text;
		expect(text).toContain("无 open 条目");
		expect(text).toContain("读取失败已跳过");
		expect(text).toContain("bad.md");
	});
	// 注：total=0 且有坏文件的边界用例已补——缺陷修复后披露行随空态文案一并返回。
});
