/**
 * 条目格式 — 条目 markdown 文本的序列化与解析
 * （spec「条目格式与最小校验」「字段值多段存储与往返保真」）
 *
 * 一条一文件的行结构：首行 `# 是什么`（压平单行），其后 `- 状态: open|in_progress|closed` 与四字段行；
 * 到哪了 / 涉及 / 边界的值可多段——续行缩进 2 空格落盘，解析以第 0 列字段行与标题行为边界
 * 吸收续行（存量无缩进续行读时回收）。edit / close 都是读改写，保真靠往返幂等保证。
 * 目录解析 / 文件名 / 列举读取见 storage.ts（本模块经其 re-export 对外）。
 */
import type { BacklogEntry } from "./types";

/** 字段行：第 0 列的 `- 字段: 值`——四字段之外不设边界（未知键行归入当前字段：宁错归、不丢数据） */
const FIELD_LINE = /^-\s*(状态|到哪了|涉及|边界):\s*(.*)$/;
/** 标题行：第 0 列的 `# 是什么`（多段值里的标题经缩进后不匹配） */
const HEADING_LINE = /^#\s+(.+)$/;
/** 可多段的字段键（到哪了 / 涉及 / 边界；状态与标题恒单行） */
type MultiLineKey = "到哪了" | "涉及" | "边界";

/**
 * 可多段字段值序列化：首行随 `- 字段: `，续行缩进 2 空格（原缩进保留其后、空行落空行）；
 * 行尾空白剥除、首尾空白归一。往返幂等：parseEntry(serializeEntry(e)) 再序列化逐字不变。
 */
function serializeFieldValue(label: MultiLineKey, value: string): string[] {
	return value
		.trim()
		.split("\n")
		.map((line, index) => {
			const body = line.trimEnd();
			if (index === 0) return `- ${label}: ${body}`;
			return body === "" ? "" : `  ${body}`;
		});
}

/** 条目序列化：标题行 = 是什么（压平单行）；状态/涉及必有；可选字段缺省不落空占位段（R3） */
export function serializeEntry(entry: BacklogEntry): string {
	const lines: string[] = [`# ${entry.what.replace(/\s*\n+\s*/g, " ").trim()}`];
	lines.push(`- 状态: ${entry.status}`);
	if (entry.progress?.trim()) lines.push(...serializeFieldValue("到哪了", entry.progress));
	lines.push(...serializeFieldValue("涉及", entry.anchors));
	if (entry.boundary?.trim()) lines.push(...serializeFieldValue("边界", entry.boundary));
	return `${lines.join("\n")}\n`;
}

/**
 * 条目解析（宽容：直写坏文件不炸——字段缺省留空、标题缺省退回文件名；
 * 单文件读取异常由调用方跳过并披露——bash 删移条目由 list 读时自愈）。
 *
 * 字段边界 = 第 0 列的标题行 / 四字段行，其间所有行（含空行）归当前字段：
 * 续行先剥恰好 2 个前导空格（serializeFieldValue 的缩进，原缩进保留），存量无缩进续行原样
 * 吸收（读时回收）；字段值尾部空白行剥除。CRLF 行尾视同 LF。
 */
export function parseEntry(fileName: string, raw: string): BacklogEntry {
	const entry: BacklogEntry = {
		fileName,
		what: fileName.replace(/\.md$/, ""),
		status: "open",
		anchors: "",
	};
	let current: { key: MultiLineKey; lines: string[] } | null = null;
	/** 结算当前字段：续行拼回多段值，空值不落字段 */
	const flush = (): void => {
		if (!current) return;
		const value = current.lines.join("\n").replace(/^\n+/, "").replace(/\s+$/, "");
		if (value) {
			if (current.key === "到哪了") entry.progress = value;
			else if (current.key === "涉及") entry.anchors = value;
			else entry.boundary = value;
		}
		current = null;
	};
	for (const line of raw.split("\n")) {
		const text = line.replace(/\r$/, "");
		const heading = text.match(HEADING_LINE);
		if (heading) {
			flush();
			entry.what = heading[1].trim();
			continue;
		}
		const field = text.match(FIELD_LINE);
		if (field) {
			flush();
			const value = field[2].trim();
			if (field[1] === "状态") {
				// 三态直判（TS 自动收窄）；其余值宽容回落 open——与批 2c 读时自愈同构
				if (value === "open" || value === "in_progress" || value === "closed") {
					entry.status = value;
				}
			} else {
				current = { key: field[1] as MultiLineKey, lines: [value] };
			}
			continue;
		}
		if (current) {
			current.lines.push(/^\s*$/.test(text) ? "" : text.replace(/^ {2}/, ""));
		}
	}
	flush();
	return entry;
}
