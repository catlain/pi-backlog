/**
 * 存储层单元测试 — 字段值多段存储与往返保真
 * （2026-12-30 直改 — spec「字段值多段存储与往返保真」）
 *
 * 缺陷现场：serializeEntry 曾把多行值原样写入（续行落在第 0 列），parseEntry 只认字段首行——
 * 读不到第二段、下一次写回把续段永久丢弃。本文件钉死：续行缩进落盘 / 往返幂等 /
 * 存量无缩进续行读时回收 / 字段间空行不串值 / CRLF 容错。
 * 工具链层面的保真见 entry-multiline.test.ts。
 */
import { describe, expect, it } from "vitest";
import { parseEntry, serializeEntry } from "../lib/storage";
import type { BacklogEntry } from "../lib/types";

describe("serializeEntry / parseEntry — 字段值多段存储与往返保真", () => {
	/** 两段「到哪了」：空行分段；第二段含 4 空格缩进的代码行、行尾空白、末尾空白 */
	const TWO_PARAS =
		"倾向方案 A；已复现 Z 场景失败。\n\n下一步：\n    改 X 后复测   \n回滚看 build log。  ";
	const base: BacklogEntry = {
		fileName: "20260102-030405-cc.md",
		status: "open",
		what: "多段条目",
		anchors: "a.md L1",
		progress: TWO_PARAS,
	};
	/** TWO_PARAS 的规范化形态（首尾空白与行尾空白剥除）——往返保真的比较基准 */
	const NORMALIZED = "倾向方案 A；已复现 Z 场景失败。\n\n下一步：\n    改 X 后复测\n回滚看 build log。";

	it("续行以 2 空格缩进落盘：空行落空行、原缩进保留其后、行尾空白剥除", () => {
		expect(serializeEntry(base)).toContain(
			[
				"- 到哪了: 倾向方案 A；已复现 Z 场景失败。",
				"",
				"  下一步：",
				"      改 X 后复测",
				"  回滚看 build log。",
				"- 涉及: a.md L1",
			].join("\n"),
		);
	});

	it("多段值往返保真：序列化 → 解析逐字相同（仅首尾空白归一）", () => {
		const parsed = parseEntry(base.fileName, serializeEntry(base));
		expect(parsed.progress).toBe(NORMALIZED);
		expect(parsed.anchors).toBe(base.anchors);
		expect(parsed.what).toBe(base.what);
	});

	it("幂等：解析再序列化与首次序列化逐字相同（读改写任意次不漂移）", () => {
		const once = serializeEntry(base);
		expect(serializeEntry(parseEntry(base.fileName, once))).toBe(once);
	});

	it("涉及 / 边界同样支持多段往返", () => {
		const entry: BacklogEntry = {
			...base,
			progress: NORMALIZED,
			anchors: "a.md L1\n\nb.md L2",
			boundary: "不动 gamma\n不动 delta",
		};
		expect(parseEntry(entry.fileName, serializeEntry(entry))).toEqual(entry);
	});

	it("存量无缩进续行读时回收：裸行与空行归入所属字段，不丢弃、不要求先行重写", () => {
		// 旧版本写出的形态（2026-12-30 前的缺陷现场：续行落在第 0 列）
		const legacy = [
			"# 标题",
			"- 状态: closed",
			"- 到哪了: 已核销：直接修复。",
			"",
			"原挂账（smell 批 Warning 级）：index.ts:33 死变量。",
			"- 涉及: index.ts L36",
			"- 边界: 不动其他岛",
			"",
			"第二段边界",
		].join("\n");
		const parsed = parseEntry("legacy.md", legacy);
		expect(parsed.status).toBe("closed");
		expect(parsed.progress).toBe(
			"已核销：直接修复。\n\n原挂账（smell 批 Warning 级）：index.ts:33 死变量。",
		);
		expect(parsed.anchors).toBe("index.ts L36");
		expect(parsed.boundary).toBe("不动其他岛\n\n第二段边界");
	});

	it("第 0 列的未知键行不设边界：归入当前字段（宁错归、不丢数据）", () => {
		const legacy = ["# t", "- 到哪了: 正文", "- 备注: 直写补的行"].join("\n");
		expect(parseEntry("t.md", legacy).progress).toBe("正文\n- 备注: 直写补的行");
	});

	it("字段间空行不串值：空行不计入相邻字段的值，字段值首尾无空白行", () => {
		const text = [
			"# 标题",
			"",
			"- 状态: open",
			"",
			"- 到哪了: 第一段",
			"",
			"",
			"- 涉及: a",
			"",
			"- 边界: b",
			"",
			"",
		].join("\n");
		const parsed = parseEntry("t.md", text);
		expect(parsed.what).toBe("标题");
		expect(parsed.progress).toBe("第一段");
		expect(parsed.anchors).toBe("a");
		expect(parsed.boundary).toBe("b");
	});

	it("缩进后的 `- xxx: ` 行是当前字段的续行，不切分字段", () => {
		const entry: BacklogEntry = {
			...base,
			progress: "要点：\n- 状态: 这是内容不是字段",
		};
		const parsed = parseEntry(entry.fileName, serializeEntry(entry));
		expect(parsed.progress).toBe("要点：\n- 状态: 这是内容不是字段");
		expect(parsed.status).toBe("open");
	});

	it("CRLF 行尾容错：与 LF 版本解析结果逐字相同", () => {
		const lf = serializeEntry(base);
		expect(parseEntry(base.fileName, lf.replace(/\n/g, "\r\n"))).toEqual(
			parseEntry(base.fileName, lf),
		);
	});
});
