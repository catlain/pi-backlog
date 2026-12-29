/**
 * 写锁超时路径单元测试 — isLockTimeoutError 判定经 helper + lockTimeoutResult 三要素回执
 * （change file-lock-timeout-contract tasks 4.3 — 迁移前该路径零测试覆盖）
 *
 * 迁移背景：本地判定已删（tasks 4.2），lib/write-lock.ts re-export 自
 * @pi-atelier/shared-utils/file-lock（1.13.0，双通道：name 精确 + message 兜底）。
 * 本文件钉死两通道语义与 fail-closed 回执形态；与 pi-memory write-lock-timeout.test.ts 同构。
 */
import { describe, expect, it } from "vitest";
import { isLockTimeoutError, lockTimeoutResult } from "../lib/write-lock";

describe("isLockTimeoutError — 经 shared-utils helper 双通道判定（R4）", () => {
	it('结构化 name 通道：name="FileLockTimeoutError" 的实例判 true', () => {
		const err = new Error("任意消息");
		err.name = "FileLockTimeoutError";
		expect(isLockTimeoutError(err)).toBe(true);
	});

	it("message 兜底通道：含「无法获取文件锁」的旧副本错误判 true", () => {
		const err = new Error("无法获取文件锁: /some/lock/dir（尝试 50 次后超时）");
		expect(isLockTimeoutError(err)).toBe(true);
	});

	it("两通道皆不中的普通错误判 false", () => {
		expect(isLockTimeoutError(new Error("ENOENT: no such file"))).toBe(false);
	});

	it("非 Error 值判 false", () => {
		expect(isLockTimeoutError("无法获取文件锁")).toBe(false);
		expect(isLockTimeoutError(undefined)).toBe(false);
		expect(isLockTimeoutError(null)).toBe(false);
	});
});

describe("lockTimeoutResult — fail-closed 三要素回执（R4）", () => {
	it("isError=true + content 文本三段齐 + details 空对象", () => {
		const r = lockTimeoutResult("backlog/b/某条目.md");
		expect(r.isError).toBe(true);
		expect(r.details).toEqual({});
		expect(r.content).toHaveLength(1);
		expect(r.content[0].type).toBe("text");
		const text = r.content[0].text;
		expect(text).toContain("⏳ 等待文件锁超时");
		expect(text).toContain("放弃写入 backlog/b/某条目.md");
		expect(text).toContain("fail-closed：宁可放弃也不覆盖他方写入");
	});
});
