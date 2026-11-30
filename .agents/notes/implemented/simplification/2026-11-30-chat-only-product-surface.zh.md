# Agent Note: 纯聊天 Renderer 产品界面

Status: implemented

[English](2026-11-30-chat-only-product-surface.md) | 中文

## Problem

这个 fork 原本暴露了应用启动台和许多工具页面，但目标产品只需要聊天。启动台、侧栏快捷项、设置菜单和 detached window 让工作区、绘画、翻译、小程序、知识库、文件、编码工具、笔记、浏览器、定时任务、快捷助手、划词助手、截图、语音、通知、频道和系统依赖页面都进入了 Renderer 产品界面。

## Decision

Renderer 直接进入助手聊天。可见界面保留聊天、模型与服务商设置、技能、内置工具、个人信息、通用、外观、数据、归档、用量、设备互联和快捷键。已删除页面、路由、启动台、工具设置、小程序界面、划词窗口及其仅供 Renderer 使用的测试。帮助文档和 S3 文档改为打开外部网页。MCP 设置、市场页面和 Composer MCP 工具已删除。聊天共用的文件处理、模型翻译设置、MCP 后端服务、技能数据、归档数据和内部 Agent 数据契约继续服务现有调用方。

## Alternatives considered

- 只隐藏不需要的图标和设置入口：不采用，因为对应路由、页面模块和 Renderer 依赖仍然存在，深链接仍可访问，Renderer 依赖图也不会缩小。
- 删除所有 Agent、文件、翻译和 MCP 代码：不采用，因为聊天搜索、技能、附件、模型设置、归档和内置工具仍依赖这些共享层。
- 删除已发布数据库表和历史 schema：不采用，因为现有用户数据和文件引用关系仍需要前向兼容读取和迁移归属。

## Consequences

主窗口从 /app/chat 启动，启动台路由已删除。侧栏只解析可见聊天应用，内部 Agent 对话契约仍供共享资源代码使用。小程序和划词助手的 Renderer 宿主不再参与构建。上述独立页面和设置不再拥有 Renderer 路由。供共享调用方使用的跨进程服务和历史数据 schema 仍保留在依赖图中，直到其调用方被单独移除。

## Verification

- Regression — pnpm typecheck：node、web、E2E、package 和 native 类型项目在路由与 Renderer 删除后通过。
- Build — pnpm build：删除划词、截图和小程序 Renderer 构建入口后，Electron main、preload、renderer、utility 和 package 构建通过。
- Format — pnpm exec oxfmt --check . 与 git diff --check：最终源码变更通过格式检查。
