import { ApiError } from "@sofy/client/api";
import { t } from "./i18n.ts";

/** 出错时给人看的那句：没连上说网络，后端写了话就用后端的（已经按界面语言说），都没有就说没成功。 */
export function failureText(error: unknown, fallback?: string): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return t("common.networkDown");
    if (error.message) return error.message;
  }
  return fallback ?? t("common.failed");
}
