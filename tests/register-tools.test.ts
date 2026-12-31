/**
 * 注册面测试 — registerBacklogTools
 * （change backlog-tool tasks 2.5 — spec「工具面五件与 memory_* 同构」「与 memory 的边界」）
 *
 * 断言面：
 * - R2 工具面：恰好注册五件（backlog_add/list/edit/close/delete），label/description/promptSnippet
 *   非空、parameters schema 在位；desc 单份权威纪律（不传 guidelines 字段）。
 * - R4「不注入系统提示」：pi.on 零调用（无任何事件 handler 注册）——tasks 2.4 的
 *   「扩展注册后 handler 清单为空」机器断言。
 * - execute 薄壳委托：透传 (params, ctx.cwd) 到 lib 执行层，真实落盘冒烟——五件 execute 全覆盖
 *   （register-tools.ts 六函数全命中；mock / 取壳 / 建种公共件见 ./helpers/tools）。
 */
import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import registerBacklogTools from "../index";
import { PROGRESS_OK } from "./helpers/fixtures";
import {
	getToolExecute,
	getToolRegistration,
	makeMockPi,
	makeProjectRoot,
	seedEntryViaShell,
} from "./helpers/tools";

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

	it("backlog_edit schema 含 status 枚举 open / in_progress；backlog_list 含五档；描述载时机指引（change backlog-in-progress-status D6）", () => {
		const pi = makeMockPi();
		registerBacklogTools(pi);
		const editStatus = getToolRegistration(pi, "backlog_edit").parameters.properties.status;
		expect(editStatus.anyOf?.map((v) => v.const).sort()).toEqual(["in_progress", "open"]);
		expect(editStatus.description).toContain("进编码前");
		expect(editStatus.description).toContain("reopen");
		const list = getToolRegistration(pi, "backlog_list");
		expect(list.parameters.properties.status.anyOf?.map((v) => v.const).sort()).toEqual([
			"all",
			"available",
			"closed",
			"in_progress",
			"open",
		]);
		expect(list.description).toContain("[进行中");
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
		const projectRoot = makeProjectRoot();
		const result = (await getToolExecute(pi, "backlog_add")(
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
		const { projectRoot } = await seedEntryViaShell();
		const pi = makeMockPi();
		registerBacklogTools(pi);
		const result = (await getToolExecute(pi, "backlog_list")(
			"id",
			{},
			vi.fn(),
			{},
			{ cwd: projectRoot },
		)) as { details: { total: number }; isError?: boolean };
		expect(result.isError).toBeUndefined();
		expect(result.details.total).toBe(1);
	});

	it("backlog_edit execute 透传 (params, ctx.cwd) → 字段修改落盘", async () => {
		const { projectRoot, fileName } = await seedEntryViaShell();
		const pi = makeMockPi();
		registerBacklogTools(pi);
		const result = (await getToolExecute(pi, "backlog_edit")(
			"id",
			{ fileName, what: "乙" },
			vi.fn(),
			{},
			{ cwd: projectRoot },
		)) as { details: { fileName: string; scope: string }; isError?: boolean };
		expect(result.isError).toBeUndefined();
		expect(result.details.scope).toBe("project");
		// serializeEntry 把 what 写在首行标题——落盘原文可核
		expect(
			readFileSync(path.join(projectRoot, ".pi", "backlog", fileName), "utf-8"),
		).toContain("乙");
	});

	it("backlog_close execute 透传 → 状态翻 closed、文件保留在盘、默认 list 不再出现", async () => {
		const { projectRoot, fileName } = await seedEntryViaShell();
		const pi = makeMockPi();
		registerBacklogTools(pi);
		const result = (await getToolExecute(pi, "backlog_close")(
			"id",
			{ fileName },
			vi.fn(),
			{},
			{ cwd: projectRoot },
		)) as { details: { status: string; scope: string }; isError?: boolean };
		expect(result.isError).toBeUndefined();
		expect(result.details.status).toBe("closed");
		expect(existsSync(path.join(projectRoot, ".pi", "backlog", fileName))).toBe(true);
		const listed = (await getToolExecute(pi, "backlog_list")(
			"id",
			{},
			vi.fn(),
			{},
			{ cwd: projectRoot },
		)) as { details: { total: number } };
		expect(listed.details.total).toBe(0);
	});

	it("backlog_delete execute 透传 → 文件从盘上移除", async () => {
		const { projectRoot, fileName } = await seedEntryViaShell();
		const pi = makeMockPi();
		registerBacklogTools(pi);
		const result = (await getToolExecute(pi, "backlog_delete")(
			"id",
			{ fileName },
			vi.fn(),
			{},
			{ cwd: projectRoot },
		)) as { details: { deleted: boolean }; isError?: boolean };
		expect(result.isError).toBeUndefined();
		expect(result.details.deleted).toBe(true);
		expect(existsSync(path.join(projectRoot, ".pi", "backlog", fileName))).toBe(false);
	});
});
