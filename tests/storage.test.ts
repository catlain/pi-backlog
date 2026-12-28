/**
 * 存储层单元测试 — 路径解析 / 层级参数 / 文件名安全 / 最小校验 / 目录自建
 * （change backlog-tool tasks 2.5 — spec「两级存储与条目文件布局」「条目格式与最小校验」）
 *
 * 隔离：vitest.config setupFiles（tests/setup/global-isolation.ts）已在模块图加载前
 * 把 HOME/USERPROFILE 重定向到唯一沙箱 — AGENT_DIR 固化为沙箱内路径，全局层零触真。
 * 项目级经 cwd 参数传入，各用例自建独立项目根。
 * 序列化 / 解析 / 文件名生成 / 目录列举见 storage-format.test.ts。
 */
import { existsSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
	AGENT_DIR,
	ensureDir,
	parseScope,
	resolveBacklogDir,
	sanitizeFileName,
	validateEntryFields,
} from "../lib/storage";
import { makeProjectRoot, PROGRESS_OK } from "./helpers/fixtures";

describe("两级存储 — resolveBacklogDir 路径解析（R1）", () => {
	it('scope="project" 落项目目录 {cwd}/.pi/backlog/', () => {
		const root = makeProjectRoot();
		expect(resolveBacklogDir("project", root)).toBe(
			path.resolve(root, ".pi", "backlog"),
		);
	});

	it('scope="global" 落全局目录 {homedir}/.pi/agent/backlog/（沙箱内）', () => {
		const dir = resolveBacklogDir("global", makeProjectRoot());
		expect(dir).toBe(path.join(AGENT_DIR, "backlog"));
		// 隔离防线：AGENT_DIR 已被 setup 重定向进沙箱，绝不触真实 home
		expect(dir.startsWith(path.resolve(os.tmpdir()))).toBe(true);
	});
});

describe("parseScope — add/edit/close/delete 的单目标层级参数", () => {
	it('显式 "global" → global', () => {
		expect(parseScope("global")).toBe("global");
	});

	it("缺省 → project（项目挂账是默认语义）", () => {
		expect(parseScope()).toBe("project");
		expect(parseScope(undefined)).toBe("project");
	});

	it("非法值回退 project（不抛错）", () => {
		expect(parseScope("nope")).toBe("project");
	});
});

describe("sanitizeFileName — 文件名安全", () => {
	it("合法名自动补 .md", () => {
		expect(sanitizeFileName("20260101_alpha")).toBe("20260101_alpha.md");
	});

	it("已带 .md 保留", () => {
		expect(sanitizeFileName("x.md")).toBe("x.md");
	});

	it("含路径分隔符拒绝", () => {
		expect(sanitizeFileName("a/b.md")).toBeNull();
		expect(sanitizeFileName("a\\b.md")).toBeNull();
	});

	it('上级引用（..）拒绝', () => {
		expect(sanitizeFileName("..")).toBeNull();
		expect(sanitizeFileName("a/../b.md")).toBeNull();
	});

	it("空白拒绝", () => {
		expect(sanitizeFileName("")).toBeNull();
		expect(sanitizeFileName("   ")).toBeNull();
	});
});

describe("validateEntryFields — 最小校验（R3：三项齐备，「到哪了」必填）", () => {
	it("缺是什么（空串）拒绝", () => {
		expect(
			validateEntryFields({ what: "", anchors: "a", progress: PROGRESS_OK }),
		).toContain("是什么");
	});

	it("缺是什么（全空白）拒绝", () => {
		expect(
			validateEntryFields({ what: "   ", anchors: "a", progress: PROGRESS_OK }),
		).toContain("是什么");
	});

	it("缺涉及（空串）拒绝", () => {
		expect(
			validateEntryFields({ what: "w", anchors: "", progress: PROGRESS_OK }),
		).toContain("涉及");
	});

	it("缺涉及（全空白）拒绝", () => {
		expect(
			validateEntryFields({ what: "w", anchors: "  ", progress: PROGRESS_OK }),
		).toContain("涉及");
	});

	it("缺到哪了（空白串）拒绝", () => {
		expect(validateEntryFields({ what: "w", anchors: "a", progress: "  " })).toContain(
			"到哪了",
		);
	});

	it("三项齐备返回 null（通过）", () => {
		expect(
			validateEntryFields({ what: "w", anchors: "a", progress: PROGRESS_OK }),
		).toBeNull();
	});
});

describe("ensureDir — 目录自建（R1：不因目录不存在拒绝）", () => {
	it("多级不存在时递归创建且幂等", () => {
		const deep = path.join(makeProjectRoot(), ".pi", "backlog");
		expect(existsSync(deep)).toBe(false);
		ensureDir(deep);
		ensureDir(deep); // 二次调用不抛
		expect(existsSync(deep)).toBe(true);
	});
});
