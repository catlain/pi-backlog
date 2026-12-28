/**
 * 写操作测试 — backlog_add（增）（change backlog-tool tasks 2.5 + backlog-entry-context-completeness §3.2/§3.3）
 *
 * 回执形态（实证 lib/entry-write.ts）：BacklogToolResult =
 * { content: [{type:"text",text}], details: Record<string,unknown>, isError? }。
 * 新契约：「到哪了」必填（三项非空）+ add 路径 80 字符粗筛（79 拒 / 80 过）；
 * 锚点含 backlog-pool-- 前缀（退役池载体）拒绝。edit 语义见 entry-edit.test.ts。
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { executeAdd } from "../lib/entry-write";
import { GLOBAL_BACKLOG_DIR } from "../lib/types";
import { PROGRESS_OK } from "./helpers/fixtures";

/** 独立项目根（沙箱 tmpdir 下唯一，用例间零共享） */
function makeProjectRoot(): string {
	return path.join(
		os.tmpdir(),
		`pi-backlog-proj-${Math.random().toString(36).slice(2, 10)}`,
	);
}

/** 项目 backlog 目录助手 */
function projectBacklogDir(root: string): string {
	return path.join(root, ".pi", "backlog");
}

describe("backlog_add — 两级落盘（R1）", () => {
	it("缺省 scope 落项目目录 {cwd}/.pi/backlog/，全局目录不受影响", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{ what: "甲", anchors: "a1", progress: PROGRESS_OK },
			root,
		);
		expect(result.isError).toBeUndefined();
		expect(result.details).toMatchObject({
			scope: "project",
			status: "open",
		});
		const fileName = result.details.fileName as string;
		expect(existsSync(path.join(projectBacklogDir(root), fileName))).toBe(
			true,
		);
		expect(existsSync(GLOBAL_BACKLOG_DIR)).toBe(false);
	});

	it('显式 scope="global" 落全局目录（沙箱内）', () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{ what: "跨项目乙", anchors: "a2", progress: PROGRESS_OK, scope: "global" },
			root,
		);
		expect(result.isError).toBeUndefined();
		expect(result.details.scope).toBe("global");
		const fileName = result.details.fileName as string;
		expect(existsSync(path.join(GLOBAL_BACKLOG_DIR, fileName))).toBe(true);
		expect(existsSync(projectBacklogDir(root))).toBe(false);
	});
});

describe("backlog_add — 一条一文件 / 目录自建（R1）", () => {
	it("连续两条挂账 → 恰两个不同名 .md 文件", () => {
		const root = makeProjectRoot();
		const r1 = executeAdd(
			{ what: "甲", anchors: "a1", progress: PROGRESS_OK },
			root,
		);
		const r2 = executeAdd(
			{ what: "乙", anchors: "a2", progress: PROGRESS_OK },
			root,
		);
		const files = readdirSync(projectBacklogDir(root));
		expect(files).toHaveLength(2);
		expect(files).toContain(r1.details.fileName);
		expect(files).toContain(r2.details.fileName);
		expect(r1.details.fileName).not.toBe(r2.details.fileName);
	});

	it("项目根不存在时 add 成功且目录被自建", () => {
		const root = makeProjectRoot();
		expect(existsSync(root)).toBe(false);
		const result = executeAdd(
			{ what: "首条", anchors: "a1", progress: PROGRESS_OK },
			root,
		);
		expect(result.isError).toBeUndefined();
		expect(existsSync(projectBacklogDir(root))).toBe(true);
	});
});

describe("backlog_add — 最小校验（R3）", () => {
	it("最小合法条目（what+anchors+到哪了）成功，盘上内容含必填三行", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{ what: "一句话欠账", anchors: "锚点甲", progress: PROGRESS_OK },
			root,
		);
		expect(result.isError).toBeUndefined();
		const text = readFileSync(
			path.join(projectBacklogDir(root), result.details.fileName as string),
			"utf-8",
		);
		expect(text).toContain("# 一句话欠账");
		expect(text).toContain("- 状态: open");
		expect(text).toContain("- 涉及: 锚点甲");
		expect(text).toContain(`- 到哪了: ${PROGRESS_OK}`);
	});

	it("缺是什么（空串）拒绝且无文件落盘", () => {
		const root = makeProjectRoot();
		const result = executeAdd({ what: "", anchors: "a" }, root);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("是什么");
		expect(existsSync(projectBacklogDir(root))).toBe(false);
	});

	it("缺是什么（全空白）拒绝", () => {
		const root = makeProjectRoot();
		const result = executeAdd({ what: "   ", anchors: "a" }, root);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("是什么");
	});

	it("缺涉及（空白串）拒绝", () => {
		const root = makeProjectRoot();
		const result = executeAdd({ what: "甲", anchors: "  " }, root);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("涉及");
		expect(existsSync(projectBacklogDir(root))).toBe(false);
	});
});

describe("backlog_add — 可选字段缺省（R3）", () => {
	// 「到哪了」已改必填（backlog-entry-context-completeness），缺省面只剩 boundary——
	// 断言转为：boundary 缺省时文件不落「边界:」空占位行（R3 序列化纪律不变）。
	it("不传 boundary（到哪了按必填传入）→ 文件不落空占位行", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{ what: "甲", anchors: "a", progress: PROGRESS_OK },
			root,
		);
		const text = readFileSync(
			path.join(projectBacklogDir(root), result.details.fileName as string),
			"utf-8",
		);
		expect(text).toContain("- 到哪了:");
		expect(text).not.toContain("边界:");
	});

	it("传了 progress/boundary → 对应行落盘", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{
				what: "甲",
				anchors: "a",
				progress: PROGRESS_OK,
				boundary: "不动丙",
			},
			root,
		);
		const text = readFileSync(
			path.join(projectBacklogDir(root), result.details.fileName as string),
			"utf-8",
		);
		expect(text).toContain(`- 到哪了: ${PROGRESS_OK}`);
		expect(text).toContain("- 边界: 不动丙");
	});
});

describe("载体唯一性与记录轻量性（R5 映射）", () => {
	it("全新空项目根、无任何流程前置 → add 直接成功（零阻塞）", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{ what: "轻量挂账", anchors: "a", progress: PROGRESS_OK },
			root,
		);
		expect(result.isError).toBeUndefined();
		expect(existsSync(projectBacklogDir(root))).toBe(true);
	});

	it("backlog_add 不触达记忆池（项目级与全局级均无 .pi/memory 写入）", () => {
		const root = makeProjectRoot();
		executeAdd(
			{ what: "甲", anchors: "a", progress: PROGRESS_OK },
			root,
		);
		executeAdd(
			{ what: "跨项目乙", anchors: "a", progress: PROGRESS_OK, scope: "global" },
			root,
		);
		expect(existsSync(path.join(root, ".pi", "memory"))).toBe(false);
		expect(existsSync(path.join(GLOBAL_BACKLOG_DIR, "..", "memory"))).toBe(
			false,
		);
	});
});
