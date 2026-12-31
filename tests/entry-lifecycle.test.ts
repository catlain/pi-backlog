/**
 * 生命周期测试 — backlog_close（核销保留）/ backlog_delete（物理移除）/ 不可逆语义
 * （change backlog-tool tasks 2.5 — spec「工具面五件与 memory_* 同构」）
 *
 * 注：closed 无 reopen 通道（edit 的 status 仅 open ↔ in_progress 互转，对 closed 条目拒绝——
 * change backlog-in-progress-status D1）；翻转用例见 entry-edit.test.ts。
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { executeAdd, executeEdit } from "../lib/entry-write";
import { executeClose, executeDelete } from "../lib/entry-lifecycle";
import type { BacklogToolResult } from "../lib/types";
import { PROGRESS_OK, seedOpenEntry } from "./helpers/fixtures";

/** 独立项目根（沙箱 tmpdir 下唯一，用例间零共享） */
function makeProjectRoot(): string {
	return path.join(
		os.tmpdir(),
		`pi-backlog-proj-${Math.random().toString(36).slice(2, 10)}`,
	);
}

// 本文件历史用例沿用短名（helper 本体在 fixtures.ts，与 entry-query / entry-query-status 共用）
const seedOpen = seedOpenEntry;

function entryPath(root: string, fileName: string): string {
	return path.join(root, ".pi", "backlog", fileName);
}

describe("backlog_close — 核销保留（R2）", () => {
	it("核销后状态翻 closed、文件保留在盘", () => {
		const root = makeProjectRoot();
		const added = seedOpen(root, "待核销");
		const fileName = added.details.fileName as string;
		const result = executeClose({ fileName }, root);
		expect(result.isError).toBeUndefined();
		expect(result.details).toMatchObject({ fileName, status: "closed" });
		expect(existsSync(entryPath(root, fileName))).toBe(true);
		expect(readFileSync(entryPath(root, fileName), "utf-8")).toContain(
			"- 状态: closed",
		);
	});

	it("重复核销幂等：非报错回执、状态保持 closed", () => {
		const root = makeProjectRoot();
		const added = seedOpen(root, "幂等目标");
		const fileName = added.details.fileName as string;
		executeClose({ fileName }, root);
		const again = executeClose({ fileName }, root);
		expect(again.isError).toBeUndefined();
		expect(again.content[0].text).toContain("已是 closed 态");
		expect(again.details.status).toBe("closed");
	});

	it("核销不存在的目标 → notFound 拒绝（目录在、文件不在的可达路径）", () => {
		const root = makeProjectRoot();
		mkdirSync(path.join(root, ".pi", "backlog"), { recursive: true });
		const result = executeClose({ fileName: "ghost.md" }, root);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("目标不存在");
	});

	it("backlog 目录缺失 → notFound 拒绝（进锁前守卫，不再锁内 mkdir ENOENT 崩溃）", () => {
		const root = makeProjectRoot();
		mkdirSync(root, { recursive: true }); // 只建项目根，.pi/backlog 不存在
		const result = executeClose({ fileName: "ghost.md" }, root);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("目标不存在");
	});
});

describe("backlog_delete — 物理移除（R2）", () => {
	it("删除后文件从盘上消失", () => {
		const root = makeProjectRoot();
		const added = seedOpen(root, "误记条目");
		const fileName = added.details.fileName as string;
		const result = executeDelete({ fileName }, root);
		expect(result.isError).toBeUndefined();
		expect(result.details.deleted).toBe(true);
		expect(existsSync(entryPath(root, fileName))).toBe(false);
	});

	it("删除不存在的目标 → notFound 拒绝（目录在、文件不在的可达路径）", () => {
		const root = makeProjectRoot();
		mkdirSync(path.join(root, ".pi", "backlog"), { recursive: true });
		const result = executeDelete({ fileName: "ghost.md" }, root);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("目标不存在");
	});

	it("backlog 目录缺失 → notFound 拒绝（进锁前守卫，不再锁内 mkdir ENOENT 崩溃）", () => {
		const root = makeProjectRoot();
		mkdirSync(root, { recursive: true }); // 只建项目根，.pi/backlog 不存在
		const result = executeDelete({ fileName: "ghost.md" }, root);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("目标不存在");
	});
});

describe("生命周期不可逆语义", () => {
	it("close 与 delete 相反：核销保留在盘、删除彻底移除", () => {
		const root = makeProjectRoot();
		const closedOne = seedOpen(root, "核销对照");
		const deletedOne = seedOpen(root, "删除对照");
		executeClose({ fileName: closedOne.details.fileName as string }, root);
		executeDelete({ fileName: deletedOne.details.fileName as string }, root);
		expect(existsSync(entryPath(root, closedOne.details.fileName as string))).toBe(
			true,
		);
		expect(existsSync(entryPath(root, deletedOne.details.fileName as string))).toBe(
			false,
		);
	});

	it("closed 条目经 edit 传 status=open → 拒绝（无 reopen 通道），同调字段修改一并不落盘", () => {
		const root = makeProjectRoot();
		const added = seedOpen(root, "无 reopen 验证");
		const fileName = added.details.fileName as string;
		executeClose({ fileName }, root);
		// 尝试用 edit 翻回 open 并顺带改字段：整次修改被拒（fail-closed），非「忽略 status 只改字段」
		const result = executeEdit(
			{ fileName, what: "原描述", anchors: "锚点-原描述", status: "open" },
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("无 reopen 通道");
		const text = readFileSync(entryPath(root, fileName), "utf-8");
		expect(text).toContain("- 状态: closed");
		expect(text).toContain("# 无 reopen 验证"); // 字段修改未落盘
	});
});
