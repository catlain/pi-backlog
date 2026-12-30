/**
 * 工具链测试 — 多段字段值的读改写保真（backlog_add / edit / close / list）
 * （2026-12-30 直改 — spec「字段值多段存储与往返保真」）
 *
 * 实证口径：edit / close 都是「读 → 合并 → 整份写回」，读侧若丢续段则写回即永久丢失；
 * 本文件钉死四步链路逐字保真、旧版本裸行条目在 edit / close 两条写路径上的回收，
 * 以及 list 输出对多段「涉及」的单行折叠。存储层口径见 storage-multiline.test.ts。
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { executeAdd, executeEdit } from "../lib/entry-write";
import { executeClose } from "../lib/entry-lifecycle";
import { executeList } from "../lib/entry-query";
import { parseEntry } from "../lib/storage";
import { makeProjectRoot, PROGRESS_OK } from "./helpers/fixtures";

/** 项目层 backlog 目录 */
function backlogDir(root: string): string {
	return path.join(root, ".pi", "backlog");
}

/** 两段「到哪了」：首段够 80 字符，空行后第二段 */
const TWO_PARAS = `${PROGRESS_OK}\n\n第二段：下一步改 X 后复测。`;

describe("backlog_add / edit / close — 多段字段值的读改写保真", () => {
	it("add 多段 → 只改涉及 → close：两段逐字保留，续行以缩进形态落盘", () => {
		const root = makeProjectRoot();
		mkdirSync(root, { recursive: true });
		const added = executeAdd({ what: "多段", anchors: "原锚点", progress: TWO_PARAS }, root);
		const fileName = added.details.fileName as string;
		expect(executeEdit({ fileName, anchors: "新锚点" }, root).isError).toBeUndefined();
		expect(executeClose({ fileName }, root).isError).toBeUndefined();
		const text = readFileSync(path.join(backlogDir(root), fileName), "utf-8");
		expect(text).toContain(`- 到哪了: ${PROGRESS_OK}\n\n  第二段：下一步改 X 后复测。`);
		expect(text).toContain("- 涉及: 新锚点");
		expect(text).toContain("- 状态: closed");
		expect(parseEntry(fileName, text).progress).toBe(TWO_PARAS);
	});

	it("旧版本写出的无缩进续行：edit 与 close 两条写路径都不丢续段（读时回收后缩进写回）", () => {
		const root = makeProjectRoot();
		mkdirSync(backlogDir(root), { recursive: true });
		const fileName = "legacy.md";
		writeFileSync(
			path.join(backlogDir(root), fileName),
			["# 旧条目", "- 状态: open", `- 到哪了: ${PROGRESS_OK}`, "", "原挂账第二段", "- 涉及: 旧锚点"].join(
				"\n",
			),
		);
		expect(executeEdit({ fileName, anchors: "新锚点" }, root).isError).toBeUndefined();
		const afterEdit = readFileSync(path.join(backlogDir(root), fileName), "utf-8");
		expect(afterEdit).toContain(`- 到哪了: ${PROGRESS_OK}\n\n  原挂账第二段`);
		expect(afterEdit).not.toMatch(/^原挂账第二段$/m); // 第 0 列裸行已规整为缩进续行
		expect(afterEdit).toContain("- 涉及: 新锚点");

		// 再以旧形态重种，单测 close 路径（不 merge 任何字段，纯读改写）
		writeFileSync(
			path.join(backlogDir(root), fileName),
			["# 旧条目", "- 状态: open", `- 到哪了: ${PROGRESS_OK}`, "", "原挂账第二段", "- 涉及: 旧锚点"].join(
				"\n",
			),
		);
		expect(executeClose({ fileName }, root).isError).toBeUndefined();
		const afterClose = readFileSync(path.join(backlogDir(root), fileName), "utf-8");
		expect(afterClose).toContain("- 状态: closed");
		expect(afterClose).toContain(`- 到哪了: ${PROGRESS_OK}\n\n  原挂账第二段`);
	});
});

describe("backlog_list — 多段「涉及」折叠为单行", () => {
	it("一条目一行：锚点里的空行分段在输出中折叠为空格（条目文件内容不变）", () => {
		const root = makeProjectRoot();
		const added = executeAdd(
			{ what: "多段锚点", anchors: "a.md L1\n\nb.md L2", progress: PROGRESS_OK },
			root,
		);
		const text = executeList({ scope: "project" }, root).content[0].text;
		const line = text.split("\n").find((l) => l.includes(added.details.fileName as string));
		expect(line).toContain("｜涉及: a.md L1 b.md L2");
		const onDisk = readFileSync(
			path.join(backlogDir(root), added.details.fileName as string),
			"utf-8",
		);
		expect(onDisk).toContain("- 涉及: a.md L1\n\n  b.md L2");
	});
});
