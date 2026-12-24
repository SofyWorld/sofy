/**
 * 线索笔记里哪几条能当写报告的材料
 * 笔记里一半是 Sofy 自己的工作记录（他几点在干嘛、卡更新成什么、
 * 明早几点再看），不是查到的东西。只留查到的：带原文网址的搜索结果，和不提他、不提 Sofy 自己做了什么的发现。
 */
const WORK_LOG = /(?<!其)他|我|卡(?!路里)|推送|不催|再看一眼|再问/;

export function researchNotes(notes: string[]): string[] {
  return notes.filter((note) => /https?:\/\//.test(note) || !WORK_LOG.test(note));
}
