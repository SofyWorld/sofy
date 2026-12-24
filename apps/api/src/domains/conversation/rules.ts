/** 回话这边的几个数和几组工具名（从 durable/agent/shared.ts 挪来，那边照旧转出去）。 */

/** 当前这段对话前面再带上这么多条上一段的原文，接得上刚才的话。 */
export const CONTINUITY_ITEMS = 12;
/** 一轮回复里最多来回调用几次工具，到了就不再给工具，让模型把话说完。 */
export const MAX_TOOL_ROUNDS = 4;
/** 结果要模型读了再接着说的工具。 */
// 记下在追的事、出计划和整理卡之后，他问的话往往还没答：再给模型一轮把话说完（只说了句"先记下来"就停了）。
export const FOLLOW_UP_TOOLS = new Set(["recall", "track_goal", "plan_goal", "log_practice", "write_document"]);
/** 这些工具的结果是给模型用的资料，拿到以后一定要再说一轮。 */
export const ALWAYS_FOLLOW_UP = new Set(["search_web", "read_page", "read_file", "read_guide", "read_health", "use_skill", "get_location"]);
