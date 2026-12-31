/**
 * 注册面测试公共件 — mock ExtensionAPI / 取工具 execute 薄壳 / 临时项目根 / 经壳建种
 * （自 register-tools.test.ts 抽出：单文件 ≤200 行纪律；后续工具面用例直接复用）
 */
import * as os from "node:os";
import * as path from "node:path";
import { vi } from "vitest";
import registerBacklogTools from "../../index";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { PROGRESS_OK } from "./fixtures";

/** 最小 mock ExtensionAPI（本扩展只用 registerTool / on 两个面） */
export function makeMockPi(): ExtensionAPI & {
	registerTool: ReturnType<typeof vi.fn>;
	on: ReturnType<typeof vi.fn>;
} {
	const registerTool = vi.fn();
	const on = vi.fn();
	return { registerTool, on } as unknown as ExtensionAPI & {
		registerTool: ReturnType<typeof vi.fn>;
		on: ReturnType<typeof vi.fn>;
	};
}

/** 互不相干的临时项目根（一条一文件真实落盘用） */
export function makeProjectRoot(): string {
	return path.join(
		os.tmpdir(),
		`pi-backlog-shell-${Math.random().toString(36).slice(2, 10)}`,
	);
}

/** 从注册面取指定工具的 execute（薄壳形态 execute(_id, params, _onUpdate, _ctx, ctx)） */
export function getToolExecute(
	pi: ReturnType<typeof makeMockPi>,
	name: string,
): (...args: unknown[]) => Promise<unknown> {
	const reg = getToolRegistrationRaw(pi, name) as unknown as {
		execute: (...args: unknown[]) => Promise<unknown>;
	};
	return reg.execute;
}

/** 注册参数的最小断言面（description / parameters.properties 的枚举与描述） */
export interface ToolRegistration {
	name: string;
	description: string;
	parameters: {
		properties: Record<
			string,
			{ anyOf?: Array<{ const: string }>; description?: string }
		>;
	};
}

/** 按工具名取注册参数原始对象（找不到返回 undefined，调用方自定断言口径） */
function getToolRegistrationRaw(
	pi: ReturnType<typeof makeMockPi>,
	name: string,
): ToolRegistration | undefined {
	return pi.registerTool.mock.calls
		.map((call) => call[0] as ToolRegistration)
		.find((reg) => reg.name === name);
}

/** 按工具名取注册参数（schema / description 断言用；缺名直接断言失败） */
export function getToolRegistration(
	pi: ReturnType<typeof makeMockPi>,
	name: string,
): ToolRegistration {
	const reg = getToolRegistrationRaw(pi, name);
	if (!reg) throw new Error(`未注册工具：${name}`);
	return reg;
}

/** 经注册面 backlog_add 建一条条目（what=甲），返回 (projectRoot, fileName)——供 list / edit / close / delete 冒烟接力 */
export async function seedEntryViaShell(): Promise<{
	projectRoot: string;
	fileName: string;
}> {
	const pi = makeMockPi();
	registerBacklogTools(pi);
	const projectRoot = makeProjectRoot();
	const added = (await getToolExecute(pi, "backlog_add")(
		"id",
		{ what: "甲", anchors: "a", progress: PROGRESS_OK },
		vi.fn(),
		{},
		{ cwd: projectRoot },
	)) as { details: { fileName: string } };
	return { projectRoot, fileName: added.details.fileName };
}
