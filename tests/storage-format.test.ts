/**
 * 存储层单元测试 — 文件名生成 / 序列化解析往返 / 目录列举与读取
 * （change backlog-tool tasks 2.5 — spec「两级存储与条目文件布局」「条目格式与最小校验」）
 *
 * 实证口径（lib/storage.ts）：generateEntryFileName(exists, timeSrc?, maxTries=8)
 * 生成 {yyyymmdd-HHMMSS}-{2hex}.md（本地时间戳 + 随机 hex 后缀，撞名换后缀重试）；
 * parseEntry 宽容解析从不返回 null（字段缺省留空、标题缺省退回文件名）；
 * readEntries 只把「读取异常」的文件名计入 skipped（解析不炸）。
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
	generateEntryFileName,
	listEntryFiles,
	parseEntry,
	readEntries,
	serializeEntry,
} from "../lib/storage";
import type { BacklogEntry } from "../lib/types";

/** 独立项目根（沙箱 tmpdir 下唯一，用例间零共享） */
function makeProjectRoot(): string {
	return path.join(
		os.tmpdir(),
		`pi-backlog-proj-${Math.random().toString(36).slice(2, 10)}`,
	);
}

const FIXED_NOW = new Date("2026-01-02T03:04:05");

describe("generateEntryFileName — 一条一文件名的唯一性", () => {
	it("生成 {yyyymmdd-HHMMSS}-{2hex}.md（timeSrc 可注入）", () => {
		const name = generateEntryFileName(() => false, () => FIXED_NOW);
		expect(name).toMatch(/^\d{8}-\d{6}-[0-9a-f]{2}\.md$/);
		expect(name).toContain("20260102-030405");
	});

	it("exists 命中时换随机后缀重试，最终产出未占用名", () => {
		const seen = new Set<string>();
		const name = generateEntryFileName((n) => seen.has(n), () => FIXED_NOW);
		expect(name).not.toBeNull();
		expect(seen.has(name!)).toBe(false);
	});

	it("maxTries 次仍全占用 → null（调用方报错）", () => {
		// 全占用：任何名字都被判定存在 → 8 次重试后放弃
		expect(generateEntryFileName(() => true, () => FIXED_NOW)).toBeNull();
	});

	it("maxTries 可自定义（部分占用：前 N 次冲突第 N+1 次成功）", () => {
		let calls = 0;
		const name = generateEntryFileName(
			() => ++calls <= 2,
			() => FIXED_NOW,
			8,
		);
		expect(name).not.toBeNull();
		expect(calls).toBe(3);
	});
});

describe("serializeEntry / parseEntry — 条目格式往返（R3）", () => {
	const full: BacklogEntry = {
		fileName: "20260102-030405-aa.md",
		status: "open",
		what: "分叉路线甲待复测",
		anchors: "session 01a2 的关键词、change backlog-tool",
		progress: "已探到一半",
		boundary: "不动 gamma",
	};

	it("全字段往返一致（序列化 → 解析 → 字段逐一相等）", () => {
		const parsed = parseEntry(full.fileName, serializeEntry(full));
		expect(parsed).toEqual(full);
	});

	it("最小字段（可选缺省）往返一致", () => {
		const minimal: BacklogEntry = {
			fileName: "x.md",
			status: "open",
			what: "最小条目",
			anchors: "only",
		};
		expect(parseEntry(minimal.fileName, serializeEntry(minimal))).toEqual(
			minimal,
		);
	});

	it("可选字段缺省时不落空占位行（R3）", () => {
		const text = serializeEntry({
			fileName: "x.md",
			status: "open",
			what: "最小条目",
			anchors: "only",
		});
		expect(text).not.toContain("到哪了:");
		expect(text).not.toContain("边界:");
		expect(text).toContain("- 状态: open");
		expect(text).toContain("- 涉及: only");
	});

	it("解析宽容：非法状态值退回 open", () => {
		const text = [
			"# 标题",
			"- 状态: weird",
			"- 涉及: a",
		].join("\n");
		expect(parseEntry("t.md", text).status).toBe("open");
	});

	it("解析宽容：缺标题（是什么）→ what 退回文件名（去 .md），不产出 null", () => {
		const text = ["- 状态: open", "- 涉及: a"].join("\n");
		const parsed = parseEntry("t.md", text);
		expect(parsed).not.toBeNull();
		expect(parsed.what).toBe("t");
	});
});

describe("listEntryFiles — 条目列举", () => {
	it("目录缺失返回空数组", () => {
		expect(listEntryFiles(makeProjectRoot())).toEqual([]);
	});

	it("仅列 .md 文件且按文件名倒序（最新在前）", () => {
		const root = makeProjectRoot();
		mkdirSync(root, { recursive: true });
		writeFileSync(path.join(root, "20260102-030405-aa.md"), "");
		writeFileSync(path.join(root, "20260102-030405-bb.md"), "");
		writeFileSync(path.join(root, "notes.txt"), "");
		expect(listEntryFiles(root)).toEqual([
			"20260102-030405-bb.md",
			"20260102-030405-aa.md",
		]);
	});
});

describe("readEntries — 读取聚合与坏文件披露", () => {
	it("正常目录：全部条目解析、skipped 为空", () => {
		const root = makeProjectRoot();
		mkdirSync(root, { recursive: true });
		writeFileSync(
			path.join(root, "a.md"),
			serializeEntry({
				fileName: "a.md",
				status: "open",
				what: "甲",
				anchors: "x",
			}),
		);
		const { entries, skipped } = readEntries(root);
		expect(entries).toHaveLength(1);
		expect(entries[0].what).toBe("甲");
		expect(skipped).toEqual([]);
	});

	it("读取异常的单文件（.md 子目录）计入 skipped 并披露文件名", () => {
		const root = makeProjectRoot();
		mkdirSync(root, { recursive: true });
		// 直写坏形态：.md 后缀的子目录 → readFileSync 抛 → 跳过并披露
		mkdirSync(path.join(root, "bad.md"), { recursive: true });
		const { entries, skipped } = readEntries(root);
		expect(entries).toEqual([]);
		expect(skipped).toEqual(["bad.md"]);
		expect(existsSync(path.join(root, "bad.md"))).toBe(true);
	});
});
