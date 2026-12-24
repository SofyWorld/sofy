/** lunar-javascript 没带类型，这里只写 days.ts 用到的几样。 */
declare module "lunar-javascript" {
  export class Lunar {
    static fromYmd(year: number, month: number, day: number): Lunar;
    getMonthInChinese(): string;
    getDayInChinese(): string;
    /** 当天是节气就是节气名，不是就是空字符串。 */
    getJieQi(): string;
    getFestivals(): string[];
    getSolar(): Solar;
  }
  export class Solar {
    static fromYmd(year: number, month: number, day: number): Solar;
    getLunar(): Lunar;
    toYmd(): string;
  }
}
