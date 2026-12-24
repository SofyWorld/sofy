export type * from "./protocol.generated.js";

/**
 * 协议版本：客户端在 hello 的 client.protocol 里报。老版本的 iPhone、Mac App 不报，算 1。
 * 2：网页版、安卓、Windows 版，会报设备、在不在看（presence），收 notify。
 * 加了老客户端看不懂的东西就加一，后端按客户端报的版本决定发不发。
 */
export const PROTOCOL_VERSION = 2;

/**
 * 数据说明（Sofy 把他的话交给谁、交什么、存在哪）这一版的日期。他点「同意并继续」时连同它记到 /me/consent，
 * 后端存的版本和这里不一样就再问一次。说明改了就换日期，所有人重新确认一次。
 * 和 iPhone 的 ConsentPage.version 保持一样：在哪台上同意过都算。
 * 补上照片、文件也交给模型，DeepSeek 在国内处理。
 */
export const CONSENT_VERSION = "2026-10-28";
