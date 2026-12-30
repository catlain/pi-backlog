/**
 * 存储层 — 两级目录解析 / 文件名安全与生成 / 目录列举（条目序列化与解析见 entry-format.ts，经本文件 re-export）
 *
 * 先例与差异（change backlog-tool D1/D2/R1）：目录解析与文件名安全沿 pi-memory
 * lib/memory-update.ts 同构；backlog 不受 facet 文件名规则约束（独立存储即独立
 * 规则域），文件名由工具自动生成（时间戳 + 随机后缀，记录点零成本）。
 */

import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { parseEntry } from "./entry-format";
import type { BacklogEntry, BacklogScope, BacklogToolResult } from "./types";
import { AGENT_DIR, GLOBAL_BACKLOG_DIR } from "./types";

// 条目序列化 / 解析已拆至 entry-format.ts；此处 re-export 保持消费方导入面不变
// （entry-write / entry-lifecycle / entry-query / tests 均从 ./storage 导入，沿 write-lock.ts 单源 re-export 先例）
export { parseEntry, serializeEntry } from "./entry-format";

/** 统一拒绝结果构造（沿 pi-memory tool-shared.ts reject 形态） */
export function reject(text: string): BacklogToolResult {
	return { content: [{ type: "text", text }], details: {}, isError: true };
}

/** 工具 execute 回调 cwd 单源（沿 pi-memory tool-shared.ts getCwd）：ExtensionContext.cwd 必填，空串时 process.cwd() 兜底 */
export function getCwd(ctx: ExtensionContext): string {
	return ctx.cwd || process.cwd();
}

/** 层级解析：显式 "global" → 全局，其余（缺省 / 非法）一律项目层 */
export function parseScope(scope?: string): BacklogScope {
	return scope === "global" ? "global" : "project";
}

/** 层级中文名（回执文案用） */
export function scopeLabel(scope: BacklogScope): string {
	return scope === "global" ? "全局" : "项目";
}

/** 两级目录解析：global → ~/.pi/agent/backlog；project → {cwd}/.pi/backlog */
export function resolveBacklogDir(scope: BacklogScope, cwd: string): string {
	return scope === "global"
		? GLOBAL_BACKLOG_DIR
		: path.join(cwd || process.cwd(), ".pi", "backlog");
}

/**
 * 文件名安全校验（pi-memory sanitizeFileName 同构）：剥 .md 再补回（统一后缀），
 * 拒绝路径分隔符与 ".." 穿越；非法返回 null。
 */
export function sanitizeFileName(rawName: string): string | null {
	const trimmed = rawName.trim();
	if (!trimmed || trimmed === ".md") return null;
	const fileName = `${trimmed.replace(/\.md$/, "")}.md`;
	if (fileName.includes("/") || fileName.includes("\\")) return null;
	if (fileName.includes("..")) return null;
	return fileName;
}

/** 最小校验（是什么/涉及/到哪了非空，边界可选）；≥80 粗筛仅在 add 路径（entry-write.ts）。返回 null = 通过 */
export function validateEntryFields(fields: {
	what?: string;
	progress?: string;
	anchors?: string;
}): string | null {
	if (!fields.what || !fields.what.trim()) {
		return "❌ 缺「是什么」——为必填项（一句话描述欠着的事），不能为空或全空白";
	}
	if (!fields.anchors || !fields.anchors.trim()) {
		return (
			"❌ 缺「涉及」锚点——「涉及」为必填项（≥1 个锚点：会话 ID + 定位词 / change / ADR / 文件路径），" +
			"它是回归点取证的唯一入口，缺它条目不可回归"
		);
	}
	if (!fields.progress || !fields.progress.trim()) {
		return (
			"❌ 缺「到哪了」——到哪了为必填项（讨论进展：已有观点 / 倾向 / 卡在哪 / 下一步），" +
			"不能为空或全空白"
		);
	}
	return null;
}

/** 随机后缀（2 位 hex，同秒冲突兜底） */
function randomSuffix(): string {
	return Math.floor(Math.random() * 256)
		.toString(16)
		.padStart(2, "0");
}

/** 时间戳前缀 yyyymmdd-HHMMSS（定长，字典序 = 时间序） */
function timestampPrefix(now = new Date()): string {
	const p = (n: number, w = 2) => String(n).padStart(w, "0");
	return (
		`${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}` +
		`-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
	);
}

/**
 * 生成条目文件名 `{yyyymmdd}-{HHMMSS}-{2hex}.md`（timeSrc 可注入供测试）。
 * exists 会撞时重试（换随机后缀），maxTries 次仍撞则放弃（调用方报错）。
 */
export function generateEntryFileName(
	exists: (name: string) => boolean,
	timeSrc: () => Date = () => new Date(),
	maxTries = 8,
): string | null {
	for (let i = 0; i < maxTries; i++) {
		const name = `${timestampPrefix(timeSrc())}-${randomSuffix()}.md`;
		if (!exists(name)) return name;
	}
	return null;
}

// serializeEntry / parseEntry → entry-format.ts（文件头 re-export）

/** 目录列举：一层 .md 条目文件，文件名倒序（最新在前）；目录缺失按空 */
export function listEntryFiles(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name) => name.endsWith(".md"))
		.sort()
		.reverse();
}

/** 读入目录下全部条目（宽容解析，读取异常的单文件跳过并披露） */
export function readEntries(dir: string): {
	entries: BacklogEntry[];
	skipped: string[];
} {
	const entries: BacklogEntry[] = [];
	const skipped: string[] = [];
	for (const fileName of listEntryFiles(dir)) {
		try {
			entries.push(parseEntry(fileName, readFileSync(path.join(dir, fileName), "utf-8")));
		} catch {
			skipped.push(fileName);
		}
	}
	return { entries, skipped };
}

/** 递归建目录（backlog_add 幂等自建，R1——不因目录不存在拒绝） */
export function ensureDir(dir: string): void {
	mkdirSync(dir, { recursive: true });
}

/** AGENT_DIR 供外部（测试隔离自检等）引用 */
export { AGENT_DIR };
