import { readFileSync } from "node:fs";
import type { FeedBody, GoalView, ServerMessage } from "@sofy/protocol";
import { sampleData, type FormSpec } from "@sofy/client/things/samples";
import type { HubMock } from "./types.ts";

/**
 * 今天、长期的样张（照 iPhone 的三段）：今天摆几张后端排好样子的卡（compose.layout 里的样子信封）
 * 长期是几件在追的事，分在不同话题里。改、做完、删都在这份里记着。
 */

const DAY = 86_400_000;
const specs = JSON.parse(readFileSync(new URL("../../../../packages/client/src/things/form-specs.json", import.meta.url), "utf8")) as FormSpec[];

/** 摆在今天的几种样子：id、卡名、底色、左上角的字、左下角那句。 */
const TODAY: readonly { id: string; title: string; background: string; heading: string; label: string; key: string; object?: string }[] = [
  { id: "1.1.1", title: "今天走了多少", background: "black", heading: "6,842 步", label: "比昨天多走了一站地", key: "today-steps", object: "sneaker" },
  { id: "2.2.1", title: "今天三件事", background: "white", heading: "今天三件事", label: "早上排好的", key: "today-points" },
  { id: "1.1.2", title: "背单词", background: "blue", heading: "24 个单词", label: "还差 6 个", key: "today-words", object: "book" },
  { id: "2.3.2", title: "今天的日程", background: "white", heading: "下午两件事", label: "三点前出门", key: "today-timeline" },
  { id: "2.1.4", title: "一句话", background: "blue", heading: "今天这句", label: "从你昨天读的书里", key: "today-quote" },
  { id: "6.2.7", title: "天气", background: "black", heading: "上海 14°", label: "傍晚有小雨，带伞", key: "today-weather", object: "umbrella" },
  { id: "1.2.1", title: "这周花了多少", background: "white", heading: "¥1,420", label: "比上周少 180", key: "today-spend" },
  { id: "2.5.4", title: "今天一题", background: "red", heading: "选哪个", label: "点一个看看", key: "today-quiz" },
];

function formCard(form: (typeof TODAY)[number], at: number): FeedBody {
  const spec = specs.find((candidate) => candidate.id === form.id);
  return {
    type: "card",
    key: form.key,
    title: form.title,
    shelf: "now",
    at: new Date(at).toISOString(),
    ...(form.object ? { object: { name: form.object } } : {}),
    compose: {
      at: new Date(at).toISOString(),
      layout: { form: form.id, background: form.background, title: { style: "big", text: form.heading }, label: form.label, data: spec ? sampleData(spec) : {} },
    },
  } as FeedBody;
}

let goals: GoalView[] | null = null;

function initialGoals(now: number): GoalView[] {
  const day = (offset: number) => new Date(now + offset * DAY).toISOString().slice(0, 10);
  return [
    { id: "ielts", title: "雅思考到 7 分", deadline: day(30), rhythm: "每天 20 分钟", nextStep: "做一套听力", topic: "study", status: "active" },
    { id: "run", title: "跑完半马", deadline: day(74), rhythm: "每周三次", nextStep: "周六 10 公里", topic: "health", status: "active" },
    { id: "sleep", title: "十二点前睡", rhythm: "每天", topic: "health", status: "active" },
    { id: "camera", title: "存钱买相机", deadline: day(120), nextStep: "这个月存 2,000", topic: "money", status: "active" },
    { id: "guitar", title: "学会弹《晴天》", rhythm: "每周两次", topic: "interest", status: "active" },
    { id: "books", title: "读完三本书", topic: "interest", status: "done" },
  ];
}

function goalsMessage(now: number): ServerMessage {
  goals ??= initialGoals(now);
  return { type: "goals", goals };
}

export const thingsMock: HubMock = {
  feedCards(now) {
    return TODAY.map((form, index) => ({ at: now - (TODAY.length - index) * 60_000, body: formCard(form, now - (TODAY.length - index) * 60_000) }));
  },
  handle(message, now) {
    switch (message.type) {
      case "list_goals":
        return [goalsMessage(now)];
      case "edit_goal": {
        goals ??= initialGoals(now);
        const { id, action, type: _type, ...change } = message;
        if (action === "remove") goals = goals.filter((goal) => goal.id !== id);
        else if (action === "done") goals = goals.map((goal) => (goal.id === id ? { ...goal, status: "done" } : goal));
        else goals = goals.map((goal) => (goal.id === id ? { ...goal, ...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== "")) } : goal));
        return [goalsMessage(now)];
      }
      default:
        return undefined;
    }
  },
};
