import { createConfig } from "../vitest.config.base";

export default createConfig({
	alias: {
		"@earendil-works/pi-coding-agent": true,
	},
	test: {
		// 写全局文件（~/.pi/agent/backlog/ 等）——测试涉及全局存储，禁并发
		fileParallelism: false,
		// 全局测试隔离：每测试文件运行前把 HOME/USERPROFILE 重定向到唯一 tmpdir 沙箱
		//（tests/setup/global-isolation.ts，含 fail-closed 守卫与 afterAll 清理）。
		// setupFiles 为新增键——createConfig 对 test 覆盖浅合并，base 的 include /
		// environment / testTimeout / coverage 原样保留。
		setupFiles: ["./tests/setup/global-isolation.ts"],
	},
});
