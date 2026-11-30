# Agent Note: Chat-only renderer product surface

Status: implemented

English | [中文](2026-11-30-chat-only-product-surface.zh.md)

## Problem

The fork exposed a broad application launcher and multiple utility pages even though the intended product is a chat tool. The launcher, sidebar shortcuts, settings menu, and detached window surface made workspaces, paintings, translation, mini apps, knowledge bases, files, coding tools, notes, browser, scheduled tasks, quick assistant, selection assistant, screenshot, voice, notifications, channels, and system dependency pages part of the reachable renderer product surface.

## Decision

The renderer opens directly to assistant chat. The visible application surface keeps chat, model and provider settings, skills, built-in tool settings, profile, general, appearance, data, archive, usage, device connections, and shortcuts. The removed pages, routes, launcher, utility settings, mini-app UI, selection windows, and their renderer-only tests are deleted. Help and S3 documentation open as external websites. MCP settings, marketplace pages, and Composer MCP tools are deleted. Chat-shared file processing, model translation settings, MCP backend services, skills data, archive data, and internal Agent data contracts remain available to their existing consumers.

## Alternatives considered

- Hide the unwanted tiles and settings entries: rejected because their routes, page modules, and renderer-only dependencies would remain reachable through deep links and would continue to enlarge the renderer graph.
- Delete all Agent, file, translation, and MCP code: rejected because chat search, skills, attachments, model settings, archive handling, and built-in tools still consume those shared layers.
- Remove database tables and historical schemas for deleted surfaces: rejected because shipped user data and file-reference relationships still require forward-compatible read and migration ownership.

## Consequences

The main window starts at /app/chat and the launcher route is gone. The sidebar resolves only visible chat applications while internal Agent conversation contracts remain available to shared resource code. Mini-app and selection renderer hosts no longer build. The standalone pages and settings listed above no longer have renderer routes. Cross-process services and historical data schemas for shared consumers remain in the dependency graph until their consumers are independently removed.

## Verification

- Regression — pnpm typecheck: node, web, E2E, package, and native type projects pass after the route and renderer deletions.
- Build — pnpm build: Electron main, preload, renderer, utility, and package build completes successfully after removing selection, screenshot, and mini-app renderer entries.
- Format — pnpm exec oxfmt --check . and git diff --check: the final source changes pass formatting checks.
