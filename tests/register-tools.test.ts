/**
 * 注册面测试 — registerBacklogTools
 * （change backlog-tool tasks 2.5 — spec「工具面五件与 memory_* 同构」「与 memory 的边界」）
 *
 * 断言面：
 * - R2 工具面：恰好注册五件（backlog_add/list/edit/close/delete），label/description/promptSnippet
 *   非空、parameters schema 在位；desc 单份权威纪律（不传 guidelines 字段）。
 * - R4「不注入系统提示」：pi.on 零调用（无任何事件 handler 注册）——tasks 2.4 的
 *   「扩展注册后 handler 清单为空」机器断言。
 * - execute 薄壳委托：透传 (params, ctx.cwd) 到 lib 执行层，真实落盘冒烟。
 */
import { existsSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import registerBacklogTools from "../index";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { PROGRESS_OK } from "./helpers/fixtures";

/** 最小 mock ExtensionAPI（本扩展只用 registerTool / on 两个面） */
function makeMockPi(): ExtensionAPI & {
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

const EXPECTED_TOOLS = [
	"backlog_add",
	"backlog_list",
	"backlog_edit",
	"backlog_close",
	"backlog_delete",
];

describe("工具面五件注册（R2）", () => {
	it("恰好注册五个工具，名字精确匹配", () => {
		const pi = makeMockPi();
		registerBacklogTools(pi);
		expect(pi.registerTool).toHaveBeenCalledTimes(5);
		const names = pi.registerTool.mock.calls.map(
			(call) => (call[0] as { name: string }).name,
		);
		expect(names.sort()).toEqual([...EXPECTED_TOOLS].sort());
	});

	it("每个工具的 label/description/promptSnippet 非空且 schema 在位", () => {
		const pi = makeMockPi();
		registerBacklogTools(pi);
		for (const call of pi.registerTool.mock.calls) {
			const reg = call[0] as {
				name: string;
				label: string;
				description: string;
				promptSnippet: string;
				parameters: unknown;
			};
			expect(reg.label, `${reg.name} label`).toBeTruthy();
			expect(reg.description, `${reg.name} description`).toBeTruthy();
			expect(reg.promptSnippet, `${reg.name} promptSnippet`).toBeTruthy();
			expect(reg.parameters, `${reg.name} parameters`).toBeDefined();
		}
	});

	it("desc 单份权威：注册参数不带 guidelines 字段（防 guidelines 漂移）", () => {
		const pi = makeMockPi();
		registerBacklogTools(pi);
		for (const call of pi.registerTool.mock.calls) {
			expect(call[0]).not.toHaveProperty("guidelines");
		}
	});
});

describe("无注入面（R4 / tasks 2.4）", () => {
	it("注册后 pi.on 零调用——无任何事件 handler（含 before_agent_start）", () => {
		const pi = makeMockPi();
		registerBacklogTools(pi);
		expect(pi.on).not.toHaveBeenCalled();
	});
});

describe("execute 薄壳委托冒烟", () => {
	it("backlog_add execute 透传 (params, ctx.cwd) → 真实落盘", async () => {
		const pi = makeMockPi();
		registerBacklogTools(pi);
		const reg = pi.registerTool.mock.calls
			.map((call) => call[0] as Record<string, unknown>)
			.find((reg) => reg.name === "backlog_add") as {
			name: string;
			execute: (...args: unknown[]) => Promise<unknown>;
		};
		const projectRoot = path.join(
			os.tmpdir(),
			`pi-backlog-shell-${Math.random().toString(36).slice(2, 10)}`,
		);
		// 薄壳形态（实证 register-tools.ts）：execute(_id, params, _onUpdate, _ctx, ctx)
		const result = (await reg.execute(
			"tool-call-id",
			{ what: "薄壳冒烟", anchors: "a", progress: PROGRESS_OK },
			vi.fn(),
			{},
			{ cwd: projectRoot },
		)) as { details: { fileName: string; scope: string }; isError?: boolean };
		expect(result.isError).toBeUndefined();
		expect(result.details.scope).toBe("project");
		expect(
			existsSync(path.join(projectRoot, ".pi", "backlog", result.details.fileName)),
		).toBe(true);
	});

	it("backlog_list execute 透传 → 查询成功", async () => {
		const pi = makeMockPi();
		registerBacklogTools(pi);
		const add = pi.registerTool.mock.calls
			.map((call) => call[0] as Record<string, unknown>)
			.find((reg) => reg.name === "backlog_add") as {
			execute: (...args: unknown[]) => Promise<unknown>;
		};
		const list = pi.registerTool.mock.calls
			.map((call) => call[0] as Record<string, unknown>)
			.find((reg) => reg.name === "backlog_list") as {
			execute: (...args: unknown[]) => Promise<unknown>;
		};
		const projectRoot = path.join(
			os.tmpdir(),
			`pi-backlog-shell-${Math.random().toString(36).slice(2, 10)}`,
		);
		const ctx = { cwd: projectRoot };
		await add.execute(
			"id",
			{ what: "甲", anchors: "a", progress: PROGRESS_OK },
			vi.fn(),
			{},
			ctx,
		);
		const result = (await list.execute(
			"id",
			{},
			vi.fn(),
			{},
			ctx,
		)) as { details: { total: number }; isError?: boolean };
		expect(result.isError).toBeUndefined();
		expect(result.details.total).toBe(1);
	});
});
