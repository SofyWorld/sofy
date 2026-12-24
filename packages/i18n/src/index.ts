/**
 * 多语言流程：翻译、检查、读写字表。命令行见 cli.ts，规范见 README.md。
 * 后端和网页只引 @sofy/i18n/format（显示消息）和 @sofy/i18n/lang（判断语言），这两个不依赖 Node。
 */
export * from "./languages.ts";
export * from "./lang.ts";
export * from "./placeholders.ts";
export * from "./checks.ts";
export * from "./glossary.ts";
export * from "./engine.ts";
export * from "./format.ts";
export * from "./messages.ts";
export * from "./xcstrings.ts";
export { loadCatalogs, type CatalogEntry, type CatalogFile } from "./catalogs.ts";
