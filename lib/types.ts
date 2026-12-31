/**
 * Backlog Tools — 公共类型与常量
 *
 * 两级存储（层级语义与记忆 L1/L2 同构，change backlog-tool D1/R1）：
 *   全局   ~/.pi/agent/backlog/*.md      ← 跨项目事项（scope=global）
 *   项目   {cwd}/.pi/backlog/*.md        ← 项目内事项（scope=project，缺省）
 *
 * 一条一文件、一层结构、文件名即身份（D2）——无索引、无子目录、无详情文档。
 */

import { homedir } from "node:os";
import * as path from "node:path";

/** agent 根（全局层定位基准；测试经 HOME/USERPROFILE 沙箱重定向） */
export const AGENT_DIR = path.join(homedir(), ".pi/agent");

/** 全局 backlog 目录 */
export const GLOBAL_BACKLOG_DIR = path.join(AGENT_DIR, "backlog");

/** 写工具的层级参数：global / project（缺省 project，与记忆 L2 缺省同构） */
export type BacklogScope = "global" | "project";

/** backlog_list 的层级参数：含 all（全局 + 项目都列） */
export type ListScope = BacklogScope | "all";

/** 条目状态：open（未承接，可认领）/ in_progress（已承接、方案已定在途）/ closed（核销后保留在盘） */
export type EntryStatus = "open" | "in_progress" | "closed";

/**
 * backlog_list 的状态过滤档：默认 open（含 in_progress——未核销全可见，进行中带标注）；
 * available = 纯 open（open 且未进行中，挑任务用）；closed 考古走显式过滤
 */
export type ListStatus = "open" | "available" | "in_progress" | "closed" | "all";

/** 条目字段（R3/D2 四字段 + 状态；可选字段缺省不落空占位段）。到哪了 / 涉及 / 边界的值可多段（空行分段）：落盘时续行缩进 2 空格，解析以第 0 列字段行与标题行为边界吸收续行（见 storage.ts） */
export interface BacklogEntry {
	/** 文件名（身份，含 .md 后缀） */
	fileName: string;
	/** 是什么（一句话，标题行，必填非空） */
	what: string;
	/** 状态（EntryStatus）：close 核销后 closed 保留在盘；edit 的 status 参数仅 open ↔ in_progress 互转 */
	status: EntryStatus;
	/** 到哪了（讨论进展：已有观点、倾向、卡在哪、下一步）。类型可选：存量条目可缺、edit 可不传；backlog_add 落盘前必填且 ≥80 字符（见 executeAdd） */
	progress?: string;
	/** 涉及（锚点 ≥1：会话 ID + 定位词 / change / ADR / 文件路径，必填） */
	anchors: string;
	/** 边界（不做项，可选） */
	boundary?: string;
}

/** 工具结果形状（沿 pi-memory MemoryToolResult；失败形态可带 isError: true） */
export interface BacklogToolResult {
	content: Array<{ type: "text"; text: string }>;
	details: Record<string, unknown>;
	isError?: boolean;
}
