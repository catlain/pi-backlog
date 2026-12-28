/**
 * 上下文完备性验收 — change backlog-entry-context-completeness §3.2/§3.3/§3.4。
 * 断言面取 delta spec THEN 字面：§3.2 到哪了必填 + 80 字符粗筛（add 挂筛、edit 复验
 * 不含长度）；§3.3 退役池载体黑名单 C-1（回执文案逐字，非池路径与纯会话 ID 放行）；
 * §3.4 长度校验只挂 add 写路径（<80 存量条目 list 可读可列、edit 改其他字段成功）。
 * 既有文件（entry-add/entry-edit/entry-query）为 §3.1 契约适配；本文件只承载新增验收用例。
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { executeAdd, executeEdit } from "../lib/entry-write";
import { executeList } from "../lib/entry-query";
import {
	C1_TEXT,
	PROGRESS_79,
	PROGRESS_80,
	PROGRESS_OK,
	backlogDir,
	entryFile,
	makeProjectRoot,
	seed,
	seedLegacyShortProgress,
} from "./helpers/context-completeness";

describe("§3.2 到哪了必填与 80 字符粗筛 — add 路径", () => {
	it("不传「到哪了」→ 拒绝且回执含「到哪了」，无文件落盘", () => {
		const root = makeProjectRoot();
		const result = executeAdd({ what: "甲", anchors: "a" }, root);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("到哪了");
		expect(existsSync(backlogDir(root))).toBe(false);
	});

	it("「到哪了」79 字符 → 粗筛拒绝，回执含「不足 80 字符」", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{ what: "甲", anchors: "a", progress: PROGRESS_79 },
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("不足 80 字符");
		expect(existsSync(backlogDir(root))).toBe(false);
	});

	it("「到哪了」恰 80 字符（下限边界）→ 落盘成功", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{ what: "甲", anchors: "a", progress: PROGRESS_80 },
			root,
		);
		expect(result.isError).toBeUndefined();
		const text = readFileSync(entryFile(root, result.details.fileName as string), "utf-8");
		expect(text).toContain(`- 到哪了: ${PROGRESS_80}`);
	});
});

describe("§3.2 到哪了必填与 80 字符粗筛 — edit 路径（复验不含长度粗筛）", () => {
	it("edit 传空白串「到哪了」→ 拒「到哪了为必填项」+「本次修改未落盘」，盘上保持原值", () => {
		const root = makeProjectRoot();
		const fileName = seed(root).details.fileName as string;
		const before = readFileSync(entryFile(root, fileName), "utf-8");
		const result = executeEdit({ fileName, progress: "   " }, root);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("到哪了为必填项");
		expect(result.content[0].text).toContain("本次修改未落盘");
		expect(readFileSync(entryFile(root, fileName), "utf-8")).toBe(before);
	});

	it("edit 传非空「到哪了」→ 覆盖成功，盘上更新为新值", () => {
		const root = makeProjectRoot();
		const fileName = seed(root).details.fileName as string;
		// 33 字符——低于 add 路径的 80 字符粗筛，但 edit 路径不卡长度（Q-B 裁决：
		// 存量短条目可分步补写），用此值同时钉住「edit 合并复验不含长度」这一契约
		const next = "已推进到实现阶段，测试全绿，收尾中";
		const result = executeEdit({ fileName, progress: next }, root);
		expect(result.isError).toBeUndefined();
		expect(readFileSync(entryFile(root, fileName), "utf-8")).toContain(`- 到哪了: ${next}`);
	});
});

describe("§3.3 退役池载体黑名单（C-1）", () => {
	it("锚点指向池文件（.pi/memory/backlog-pool--*.md）→ 拒绝且回执含 C-1 文案", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{
				what: "甲",
				anchors: ".pi/memory/backlog-pool--20261201-090000.md #49",
				progress: PROGRESS_OK,
			},
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain(C1_TEXT);
		expect(existsSync(backlogDir(root))).toBe(false);
	});

	it("锚点仅裸池文件名（backlog-pool-- 前缀，无 .pi/memory 前缀）→ 同拒（子串判据）", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{ what: "甲", anchors: "backlog-pool--20261201-090000.md", progress: PROGRESS_OK },
			root,
		);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain(C1_TEXT);
	});

	it("锚点指向 .pi/memory/ 下非池文件 → 放行成功", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{ what: "甲", anchors: ".pi/memory/proj-decisions--arch.md #12", progress: PROGRESS_OK },
			root,
		);
		expect(result.isError).toBeUndefined();
		expect(existsSync(entryFile(root, result.details.fileName as string))).toBe(true);
	});

	it("锚点指向 .pi/backlog/ 自身路径 → 放行成功", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{ what: "甲", anchors: ".pi/backlog/20261201-090000-ab.md", progress: PROGRESS_OK },
			root,
		);
		expect(result.isError).toBeUndefined();
	});

	it("锚点纯会话 ID → 放行成功（C-2 口径：文件锚点不机读，会话 ID 属合法输入）", () => {
		const root = makeProjectRoot();
		const result = executeAdd(
			{
				what: "甲",
				anchors: "01a2bcb3-5764-72a0-ada0-b434bcf8f257 讨论到锚点判据",
				progress: PROGRESS_OK,
			},
			root,
		);
		expect(result.isError).toBeUndefined();
	});
});

describe("§3.4 长度校验只挂 add 写路径（存量数据不受影响）", () => {
	it("存量条目「到哪了」<80 字符 → list 可读可列（读路径无粗筛）", () => {
		const root = makeProjectRoot();
		const fileName = seedLegacyShortProgress(root);
		const result = executeList({}, root);
		expect(result.isError).toBeUndefined();
		expect(result.details.total).toBe(1);
		expect(result.content[0].text).toContain(fileName);
	});

	it("存量条目（<80 进展）edit 改其他字段 → 成功（edit 复验不含长度粗筛）", () => {
		const root = makeProjectRoot();
		const fileName = seedLegacyShortProgress(root);
		const result = executeEdit({ fileName, boundary: "不动丙" }, root);
		expect(result.isError).toBeUndefined();
		const text = readFileSync(entryFile(root, fileName), "utf-8");
		expect(text).toContain("- 边界: 不动丙");
		expect(text).toContain("- 到哪了: 早期记录，未满 80 字"); // 原短进展未被触碰
	});
});
