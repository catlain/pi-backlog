// =====================================================================
// pi-backlog — 跨会话挂账与分叉路线载体（change backlog-tool 批 2）
// =====================================================================
// 工具面五件：backlog_add / backlog_list / backlog_edit / backlog_close /
// backlog_delete —— 两级存储（全局 ~/.pi/agent/backlog/ + 项目 {cwd}/.pi/backlog/）、
// 一条一文件、写锁编排沿 pi-memory 先例。
// 无注入面（D5/R4）：不注册 before_agent_start handler、不写 systemPrompt
// sections 段——召回 = 开工前主动 backlog_list，不走 judge 路由。

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerBacklogTools } from "./lib/register-tools";

export default function backlogToolsExtension(pi: ExtensionAPI) {
	registerBacklogTools(pi);
}
