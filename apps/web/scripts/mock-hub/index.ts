import { longMock } from "./long.ts";
import { memoryMock } from "./memory.ts";
import { nowMock } from "./now.ts";
import { thingsMock } from "./things.ts";
import { toolsMock } from "./tools.ts";
import type { HubMock } from "./types.ts";

export type { HubMock } from "./types.ts";

/** 主控台四页的模拟数据，mock-server 按这个顺序问。 */
export const HUB_MOCKS: readonly HubMock[] = [thingsMock, nowMock, longMock, toolsMock, memoryMock];
