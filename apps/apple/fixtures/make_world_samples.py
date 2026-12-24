"""世界样本集：按世界上的信息流（15 个来源）写的卡，给 -collageLab 一张张摆出来看卡面。

不用任何真实用户的数据，不调模型。每条写的是后端写卡时大概会交的样子（标题、说明、贴纸、版式 t 和 slots），
expect 是这条应该落在哪种卡面上。故意混进长标题、日文、英文、缺字段的。

    python3 apps/apple/fixtures/make_world_samples.py  # 写出 world-samples.json
"""
import json
from pathlib import Path

OUT = Path(__file__).with_name("world-samples.json")

# 卡面
CLOCK, VERSUS, RESULT, NUMBER, TREND, PROGRESS, CODE, ALERT = "时刻票根", "对阵", "结果印章", "数字和变化", "走势", "进度", "凭证码", "预警"
PERSON, PLACE, THING, MEDIA, CLAIM, STEPS, LIST, LINE = "人", "地点路线", "实物", "作品媒体", "观点", "步骤", "清单和推荐", "一句话"

samples = []


def add(source, expect, title, detail=None, *, t=None, kind="life", slots=None, sticker=None, at=None, assets=None, edge=None):
    card = {"key": f"w{len(samples):03d}", "title": title, "shelf": "now", "keepUntil": "2026-12-31T00:00:00.000Z"}
    if detail:
        card["detail"] = detail
    if sticker:
        card["sticker"] = sticker
    if at:
        card["at"] = at
    if t:
        layout = {"t": t, "kind": kind, "slots": slots or {}}
        if assets:
            layout["assets"] = assets
        card["layout"] = layout
    samples.append({"source": source, "expect": expect, **({"edge": edge} if edge else {}), "card": card})


def clock(time):
    return {"kind": "clock", "time": time}


def calendar(date):
    return {"kind": "calendar", "date": date}


def news(source, when, head, points, why):
    return {"source": source, "when": when, "head": head, "points": points, "why": why}


TOMORROW = "2026-11-04"

# 1 公共资讯
S = "公共资讯"
add(S, MEDIA, "苹果发布会定在下周二凌晨两点", "新 iPad Pro 和 M5，直播在官网", t="news", kind="life", slots=news("苹果官网", "昨晚", "发布会定档", ["11 月 11 日凌晨 2 点", "主角是 M5 iPad Pro"], "要换平板可以等这一场"))
add(S, CLAIM, "央行降准 0.25 个百分点，房贷月供每月少约 60 元", t="news", kind="life", slots=news("新华社", "今天上午", "降准 0.25 个点", ["11 月 15 日生效", "释放约 5000 亿"], "你那笔房贷每月少还 60 块左右"))
add(S, RESULT, "RED 3:1 赢了 SKY，进四强", "下一场 11 月 8 日早 6 点", t="news", kind="move", slots=news("赛事官方", "今早", "RED 3:1 SKY", ["第四局 26 分钟结束", "四强对 BLU"], "8 号早上六点打 BLU"))
add(S, NUMBER, "上证指数收在 3412 点，涨 1.8%", t="number", kind="life", slots={"label": "今天收盘", "value": "3412 点", "say": "三周来涨得最多的一天", "facts": [{"v": "+1.8%", "label": "涨幅"}, {"v": "1.2 万亿", "label": "成交"}]})
add(S, CLAIM, "研究：每天走 7000 步，全因死亡风险降低 47%", "《柳叶刀》新研究，过了 7000 步再多收益变小", t="news", kind="move", slots=news("柳叶刀", "上周", "7000 步就够", ["比 2000 步风险低 47%", "过 7000 步收益变平"], "你最近平均 5200 步，差一段散步"))
add(S, CLAIM, "新规：12 月起网约车必须显示抽成比例", t="news", kind="life", slots=news("交通运输部", "11月2日", "网约车公开抽成", ["12 月 1 日起", "上限 27%"], "打车时能看到司机实际拿多少"))
add(S, MEDIA, "OpenAI 发了新的语音模型，延迟降到 200 毫秒", t="news", kind="study", slots=news("OpenAI", "昨天", "实时语音更快了", ["延迟约 200 毫秒", "支持打断"], "你做的语音助手可以对比一下"), edge="英文出处")
add(S, NUMBER, "国际金价破 2800 美元，一年涨了 41%", t="number", kind="life", slots={"label": "国际金价", "value": "$2,812", "say": "一年涨了四成", "facts": [{"v": "+41%", "label": "一年"}]})
add(S, CLAIM, "台风「银杏」明天在海南登陆，三亚航班大面积取消", t="news", kind="life", slots=news("中央气象台", "今早", "银杏明天登陆", ["14 级", "三亚 80% 航班取消"], "你周五去三亚，先看改签"))
add(S, MEDIA, "Studio Ghibli 宣布新片《The Boy and the Heron 2》明年夏天上映", t="news", kind="life", slots=news("Variety", "Oct 30", "Ghibli 新片定档", ["2027 年 7 月", "宫崎骏监制"], "你喜欢的那部有续作了"), edge="长英文标题")

# 2 人和关系
S = "人和关系"
add(S, PERSON, "今天是妈妈生日", "晚上视频的时候记得说生日快乐", sticker=calendar("2026-11-03"))
add(S, PERSON, "阿杰换工作了，去了字节做推荐", "上次你说想问他招不招人")
add(S, PERSON, "小雨三天没回你消息", "她上周说在赶论文，可能只是忙")
add(S, CLOCK, "周六晚上和大学室友吃饭", "人均 150，地点还没定", sticker=clock("18:30"), at="2026-11-07T10:30:00.000Z")
add(S, PERSON, "结婚三周年", "去年这天你们去了青岛", sticker=calendar("2026-11-12"))
add(S, PERSON, "林老师回复了你的邮件：论文初稿下周一前交", "她说先交引言和方法两部分")
add(S, LINE, "给爸爸打个电话", "上次通话是两周前")
add(S, PERSON, "田中さんから返信：来週の打ち合わせ、木曜日でOKです", "時間はまだ決まっていません", edge="日文")
add(S, PERSON, "Alex accepted your calendar invite for Thursday's design review", edge="英文")
add(S, LIST, "这周有三个人生日：小雨、阿杰、表姐", t="steps", kind="life", slots={"label": "这周的生日", "items": [{"label": "小雨 周三"}, {"label": "阿杰 周五"}, {"label": "表姐 周日"}], "now": 0})

# 3 日程待办
S = "日程待办"
add(S, CLOCK, "十点和产品组过需求评审", "带上周的数据看板", sticker=clock("10:00"), at="2026-11-04T02:00:00.000Z")
add(S, CLOCK, "季度汇报 PPT 周五 18 点截止", "还差竞品那页", sticker=calendar("2026-11-06"), t="date", kind="study", slots={"when": "周五", "what": "交季度汇报", "note": "还差竞品那页", "days": [2, 3, 4, 5, 6, 7, 8], "pick": 4})
add(S, CLOCK, "牙医复诊", "拔智齿之后第一次复查", sticker=clock("14:30"), at="2026-11-04T06:30:00.000Z")
add(S, CLOCK, "考雅思还有 26 天", "口语 Part 2 还没练完", t="countdown", kind="study", slots={"label": "雅思", "time": "11月29日", "what": "考试", "steps": [{"t": "这周", "label": "Part 2 话题"}, {"t": "下周", "label": "整套模考"}, {"t": "考前", "label": "只复习错题"}], "at": 0})
add(S, CLOCK, "护照 12 月 20 日到期，续签要提前一个月", sticker=calendar("2026-12-20"))
add(S, STEPS, "出门前三件事", t="steps", kind="life", slots={"label": "出门前", "items": [{"label": "关燃气", "note": "厨房那个阀门"}, {"label": "带钥匙"}, {"label": "倒垃圾", "note": "今天是可回收"}], "now": 0})
add(S, CLOCK, "15 分钟后开会，会议室换到 4 楼东", sticker=clock("15:00"), at="2026-11-03T07:00:00.000Z", t="poster", kind="study", slots={"label": "15 分钟后", "time": "15:00", "what": "开会", "say": "会议室换到 4 楼东", "mark": "会"})
add(S, PROGRESS, "这周的 5 个目标完成了 3 个", t="number", kind="done", slots={"label": "本周目标", "value": "3 / 5", "say": "还剩汇报和健身两件"})
add(S, CLOCK, "下午三点和设计团队过一遍新版主控台的分区规范，带上上周的评审记录和改过的三个页面", "会议室在 4 楼，记得带转接头", sticker=clock("15:00"), at="2026-11-04T07:00:00.000Z", edge="很长的标题")
add(S, LINE, "取快递")

# 4 出行
S = "出行"
add(S, CLOCK, "明早 8:05 东航 MU5101 上海虹桥飞北京首都", "T2 出发，提前 90 分钟到", sticker=clock("08:05"), at="2026-11-04T00:05:00.000Z")
add(S, CODE, "登机口 C32，座位 34A", "8:05 起飞，7:35 停止登机", t="code", kind="move", slots={"label": "登机口", "code": "C32", "where": "虹桥 T2", "note": "座位 34A，7:35 停止登机"})
add(S, ALERT, "MU5101 延误到 10:20", "原定 8:05，可以晚一点出门", t="news", kind="move", slots=news("东航", "刚刚", "航班延误 2 小时", ["新时间 10:20", "登机口不变"], "可以晚一个多小时出门"))
add(S, PLACE, "现在出发去公司要 52 分钟，比平时多 15 分钟", "延安高架有事故", t="number", kind="move", slots={"label": "到公司", "value": "52 分钟", "say": "比平时多 15 分钟", "facts": [{"v": "延安高架", "label": "堵在"}]})
add(S, CLOCK, "G7 次 9:00 上海虹桥到北京南", "7 车 12F", sticker=clock("09:00"), at="2026-11-05T01:00:00.000Z")
add(S, PLACE, "司机还有 3 分钟到，白色比亚迪 沪A·D5521", t="code", kind="move", slots={"label": "车牌", "code": "沪A·D5521", "where": "小区南门", "note": "白色比亚迪，3 分钟到"})
add(S, PROGRESS, "日本签证进度：已送领馆", "一般 5 个工作日出签", t="flow", kind="move", slots={"title": "日本签证", "steps": [{"label": "材料提交"}, {"label": "送领馆"}, {"label": "出签"}, {"label": "寄回"}], "at": 1})
add(S, VERSUS, "去机场：地铁 1 小时 10 分 ¥7，打车 45 分 ¥120", t="versus", kind="move", slots={"title": "去虹桥", "a": {"name": "地铁", "num": "70 分", "note": "¥7"}, "b": {"name": "打车", "num": "45 分", "note": "¥120"}, "pick": 0, "say": "时间够，坐地铁"})
add(S, LINE, "Your Uber is arriving", edge="英文、只有一句")
add(S, CLOCK, "新幹線のぞみ 23 号、東京 10:00 発 新大阪行き", "8 号車 14 番 E 席", sticker=clock("10:00"), at="2026-11-10T01:00:00.000Z", edge="日文")

# 5 天气环境
S = "天气环境"
add(S, NUMBER, "明天降温 9 度，最高 12°", "早上出门要穿外套", t="number", kind="life", slots={"label": "明天", "value": "12°", "say": "比今天低 9 度", "facts": [{"v": "4°", "label": "最低"}, {"v": "北风 4 级", "label": "风"}]})
add(S, ALERT, "暴雨橙色预警：今晚 8 点到明早", "下班尽量早走，别走地下通道", t="news", kind="life", slots=news("市气象台", "下午 3 点", "暴雨橙色预警", ["今晚 8 点起", "小时雨量 50 毫米"], "下班早点走"))
add(S, NUMBER, "今天空气质量 162，中度污染", "跑步改室内", t="number", kind="move", slots={"label": "AQI", "value": "162", "say": "中度污染"})
add(S, TREND, "这周天气：周四开始转晴", t="trend", kind="life", slots={"label": "这周最高温", "value": "18°", "unit_note": "周末最高", "bars": [{"label": "一", "n": 14}, {"label": "二", "n": 12}, {"label": "三", "n": 11}, {"label": "四", "n": 15}, {"label": "五", "n": 17}, {"label": "六", "n": 18}, {"label": "日", "n": 16}], "lead": 5, "say": "周末适合爬山"})
add(S, LINE, "今天日落 17:02，比上周早 6 分钟")
add(S, NUMBER, "花粉浓度高", "过敏的话出门戴口罩")
add(S, ALERT, "明早有大雾，高速可能封", "去机场留足时间", t="news", kind="move", slots=news("交警", "今晚", "大雾预警", ["能见度低于 200 米", "沪昆高速可能封"], "去机场多留半小时"))
add(S, LINE, "带伞")
add(S, NUMBER, "紫外线指数 9，很强", t="number", kind="life", slots={"label": "紫外线", "value": "9", "say": "中午别晒太久"})
add(S, NUMBER, "Tokyo tomorrow: 18° and sunny", t="number", kind="life", slots={"label": "Tokyo", "value": "18°", "say": "sunny"}, edge="英文")

# 6 购物物流
S = "购物物流"
add(S, CODE, "快递到了，取件码 6-2-3018", "菜鸟驿站，晚上 9 点关门", t="code", kind="life", slots={"label": "取件码", "code": "6-2-3018", "where": "菜鸟驿站 南门", "note": "晚上 9 点关门"})
add(S, NUMBER, "你收藏的 AirPods Pro 降到 1399", "比上次低 300", t="number", kind="life", slots={"label": "AirPods Pro", "value": "¥1399", "say": "比加购时低 300", "facts": [{"v": "-¥300", "label": "降了"}]})
add(S, RESULT, "退款 ¥328 已到账", "原路退回招行卡")
add(S, PROGRESS, "你的订单：已发货，明天下午到", t="flow", kind="life", slots={"title": "Kindle 订单", "steps": [{"label": "已下单"}, {"label": "已发货"}, {"label": "派送中"}, {"label": "已签收"}], "at": 1})
add(S, THING, "你说想要的那款登山鞋补货了", "Salomon X Ultra 4，42 码有货", t="thing", kind="move", slots={"item": {"find": "product", "q": "Salomon X Ultra 4", "name": "X Ultra 4"}, "facts": [{"v": "¥1199", "label": "价格"}, {"v": "42 码", "label": "有货"}], "say": "上次缺你的码"})
add(S, LIST, "周末买菜清单", t="steps", kind="life", slots={"label": "要买的", "items": [{"label": "牛奶"}, {"label": "鸡蛋"}, {"label": "西兰花"}, {"label": "猫砂"}], "now": 0})
add(S, CLOCK, "双十一定金今晚 8 点开始付尾款", sticker=clock("20:00"), at="2026-11-10T12:00:00.000Z")
add(S, RESULT, "快递已签收，放在门口", "你还没到家")
add(S, VERSUS, "两款扫地机：石头 P10 和追觅 S30", t="versus", kind="life", slots={"title": "扫地机", "a": {"name": "石头 P10", "num": "¥2999", "note": "拖布能抬升"}, "b": {"name": "追觅 S30", "num": "¥3299", "note": "吸力大"}, "pick": 0, "say": "你家地毯少，选石头"})
add(S, CODE, "取餐号 A127", "麦当劳 二楼")

# 7 钱
S = "钱"
add(S, CLOCK, "信用卡账单 ¥4,820，后天还款", "自动还款没开", sticker=calendar("2026-11-05"), t="number", kind="life", slots={"label": "本期账单", "value": "¥4,820", "say": "后天到期，自动还款没开"})
add(S, PROGRESS, "11 月预算已经用了 62%", "才过了三天", t="part", kind="life", slots={"label": "11 月预算", "total": "¥6,000", "parts": [{"label": "已用", "n": 62, "v": "¥3,720"}, {"label": "剩余", "n": 38, "v": "¥2,280"}], "lead": 0, "say": "才过了三天，房租占了大头"})
add(S, RESULT, "工资 ¥18,600 到账", sticker={"kind": "stamp", "text": "到账"})
add(S, NUMBER, "持仓今天 +¥1,240", "主要是纳指 ETF", t="number", kind="life", slots={"label": "今天", "value": "+¥1,240", "say": "纳指 ETF 涨 2.1%"})
add(S, TREND, "这半年每月花销", t="trend", kind="life", slots={"label": "每月花销", "value": "¥5,630", "unit_note": "六个月平均", "bars": [{"label": "6", "n": 5100}, {"label": "7", "n": 6200}, {"label": "8", "n": 7800}, {"label": "9", "n": 4900}, {"label": "10", "n": 5200}, {"label": "11", "n": 4600}], "lead": 2, "say": "8 月旅行那次最多"})
add(S, NUMBER, "日元汇率 4.62，一年最低", t="number", kind="life", slots={"label": "100 日元", "value": "¥4.62", "say": "一年最低，去日本前可以换"})
add(S, ALERT, "银行卡在境外有一笔 $89 的扣款", "如果不是你，马上冻结", t="news", kind="life", slots=news("招商银行", "刚刚", "境外扣款 $89", ["商户 STEAM", "凌晨 3:12"], "不是你就马上冻结"))
add(S, CLOCK, "Netflix 会员后天续费 ¥68", sticker=calendar("2026-11-05"))
add(S, CLAIM, "工资先分三个账户，存钱不用靠忍", "到账当天自动转走 20%")
add(S, PROGRESS, "存钱计划：日本旅行 ¥8,000 / ¥12,000", t="number", kind="done", slots={"label": "日本旅行", "value": "¥8,000", "say": "还差 ¥4,000", "facts": [{"v": "67%", "label": "进度"}]})

# 8 身体
S = "身体"
add(S, TREND, "昨晚只睡了 5 小时 16 分", "两点半才躺下", t="trend", kind="rest", slots={"label": "这一周的睡眠", "value": "7 小时 13 分", "unit_note": "六晚平均", "bars": [{"label": "27", "n": 396}, {"label": "28", "n": 444}, {"label": "29", "n": 403}, {"label": "30", "n": 485}, {"label": "31", "n": 553}, {"label": "1", "n": 316}], "lead": 5, "say": "昨晚又滑回去了"})
add(S, TREND, "步数连着三天往上走", t="trend", kind="move", slots={"label": "每天步数", "value": "8,214", "unit_note": "昨天", "bars": [{"label": "四", "n": 4200}, {"label": "五", "n": 6100}, {"label": "六", "n": 7300}, {"label": "日", "n": 8214}], "lead": 3})
add(S, NUMBER, "体重 68.4 kg，比上月少 1.6", t="number", kind="move", slots={"label": "体重", "value": "68.4 kg", "say": "比上月少 1.6"})
add(S, CLOCK, "晚饭后吃药", "维生素 D，一天一粒", sticker=clock("19:30"), at="2026-11-03T11:30:00.000Z")
add(S, PROGRESS, "早睡打卡第 4 天", t="habit", kind="rest", slots={"kick": "今晚早睡", "time": "23:30", "sub": "已经连续 4 天", "mark": "睡", "title": "23:30 前躺下", "meta": "第 5 晚", "week": [1, 1, 1, 1, 0, 0, 0], "today": 4})
add(S, RESULT, "体检报告出来了：各项正常", "血脂比去年低一点")
add(S, NUMBER, "静息心率 58，比上周低 4", t="number", kind="move", slots={"label": "静息心率", "value": "58", "say": "比上周低 4，最近跑步有用"})
add(S, CLAIM, "咖啡因留得比想的久，下午两点后别喝", "半衰期 5 小时左右", t="number", kind="rest", slots={"label": "咖啡因半衰期", "value": "5 小时", "say": "下午两点后的咖啡会拖到睡前"})
add(S, PROGRESS, "连续跑步 21 天", t="streak", kind="done", slots={"n": 21, "unit": "天", "what": "跑步", "of": 14, "say": "三周了"})
add(S, STEPS, "靠一面墙就能做完的四个动作", t="steps", kind="move", slots={"label": "靠墙四个动作", "items": [{"label": "靠墙静蹲", "note": "45 秒"}, {"label": "推墙俯卧撑", "note": "12 个"}, {"label": "靠墙天使", "note": "10 个"}, {"label": "单腿提踵", "note": "每边 15"}], "now": 0})

# 9 学习成长
S = "学习成长"
add(S, PROGRESS, "React 课程学到第 7 章 / 12 章", t="number", kind="study", slots={"label": "React 课", "value": "7 / 12", "say": "这周能学完 hooks"})
add(S, PROGRESS, "背单词连续 30 天", t="streak", kind="done", slots={"n": 30, "unit": "天", "what": "背单词", "of": 14, "say": "一个月了"})
add(S, STEPS, "雅思口语 Part 2 先练这三个话题", t="steps", kind="study", slots={"label": "Part 2", "items": [{"label": "一个人", "note": "说你外婆"}, {"label": "一个地方", "note": "说青岛"}, {"label": "一件东西", "note": "说你的相机"}], "now": 0})
add(S, CLAIM, "背完就忘不是记性差，是间隔没排好", "第 1、3、7 天各复习一次")
add(S, LINE, "少用形容词，多讲一件真事", "录第一期播客的那句提醒")
add(S, MEDIA, "设计练习第二周：粗野和反网格", "三件原作", t="gallery", kind="study", slots={"title": "粗野与反网格", "items": [{"find": "art", "q": "The Man with the Golden Arm", "name": "Saul Bass 1955"}, {"find": "art", "q": "Wolf Vostell", "name": "Vostell 1963"}], "say": "远看先被记住"})
add(S, PROGRESS, "《人类简史》读到 62%", t="number", kind="study", slots={"label": "人类简史", "value": "62%", "say": "还剩 4 章"})
add(S, LINE, "今日一词：serendipity", "意外发现美好事物的运气", edge="英文")
add(S, CLAIM, "专注撑到 50 分钟就主动歇一下", "歇 10 分钟，比硬撑效率高")
add(S, STEPS, "考研 11 月上旬先收口，中旬再上模考", t="flow", kind="study", slots={"title": "考研 11 月", "steps": [{"label": "收口专业课"}, {"label": "整套模考"}, {"label": "错题回炉"}], "at": 0})

# 10 娱乐兴趣
S = "娱乐兴趣"
add(S, VERSUS, "RED 八强首战碰 SKY", "同国内战，五局三胜，输一场就回家", sticker=clock("06:00"), at="2026-11-03T22:00:00.000Z", t="news", kind="move", slots=news("游侠网", "11月2日", "RED 首战 SKY", ["11 月 4 日早 6 点", "五局三胜"], "输了这届就到这儿"))
add(S, MEDIA, "《三体》第二季今晚更新两集", sticker=clock("20:00"), at="2026-11-03T12:00:00.000Z")
add(S, MEDIA, "周杰伦新歌《圣诞星》上线", t="news", kind="life", slots=news("QQ 音乐", "今天零点", "新歌上线", ["和杨瑞代合唱"], "你单曲循环过他的上一首"))
add(S, CLOCK, "五月天演唱会明天中午 12 点开票", "上次没抢到", sticker=clock("12:00"), at="2026-11-04T04:00:00.000Z")
add(S, RESULT, "湖人 118:112 赢了勇士", "詹姆斯 32 分", t="news", kind="move", slots=news("NBA", "今早", "湖人 118:112 勇士", ["詹姆斯 32 分 11 板"], "下一场对太阳"))
add(S, LIST, "这周值得看的三部电影", t="shelf", kind="life", slots={"title": "这周的电影", "items": [{"find": "movie", "q": "Dune Part Two", "name": "沙丘 2"}, {"find": "movie", "q": "Perfect Days", "name": "完美的日子"}, {"find": "movie", "q": "Past Lives", "name": "过往人生"}]})
add(S, MEDIA, "原神 5.2 版本今天更新", "新角色恰斯卡")
add(S, VERSUS, "Real Madrid vs Barcelona, El Clásico tonight", sticker=clock("21:00"), at="2026-11-08T13:00:00.000Z", edge="英文对阵")
add(S, MEDIA, "上周你拍的落日", "外滩，17:05")
add(S, CLOCK, "上海双年展最后一周", "周日闭展", sticker=calendar("2026-11-08"))

# 11 工作
S = "工作"
add(S, NUMBER, "日活昨天 12.4 万，环比 +8%", t="number", kind="study", slots={"label": "日活", "value": "12.4 万", "say": "环比 +8%，新版首页有效"})
add(S, LIST, "3 个待你审批", t="steps", kind="study", slots={"label": "待审批", "items": [{"label": "报销 ¥2,300", "note": "小王"}, {"label": "请假 2 天", "note": "李姐"}, {"label": "采购 MacBook", "note": "设计组"}], "now": 0})
add(S, LINE, "昨天的邮件里有 2 封要回", "客户问报价、HR 问入职材料")
add(S, RESULT, "v2.3 已上线", "崩溃率 0.08%")
add(S, TREND, "这周的提交", t="trend", kind="study", slots={"label": "每天提交", "value": "37", "unit_note": "这周", "bars": [{"label": "一", "n": 8}, {"label": "二", "n": 12}, {"label": "三", "n": 5}, {"label": "四", "n": 9}, {"label": "五", "n": 3}], "lead": 1})
add(S, CLAIM, "新岗位的第一份产出：一页纸说清一个项目", "用外部证据说话")
add(S, PROGRESS, "Q4 OKR 进度 45%", t="part", kind="study", slots={"label": "Q4 OKR", "total": "3 个目标", "parts": [{"label": "增长", "n": 60, "v": "60%"}, {"label": "留存", "n": 40, "v": "40%"}, {"label": "体验", "n": 35, "v": "35%"}], "lead": 2, "say": "体验那条最慢"})
add(S, CLOCK, "下午 4 点 1:1 和老板", sticker=clock("16:00"), at="2026-11-04T08:00:00.000Z")
add(S, VERSUS, "两个方案：自研和用 Claude API", t="versus", kind="study", slots={"title": "语音方案", "a": {"name": "自研", "num": "3 个月", "note": "可控"}, "b": {"name": "API", "num": "2 周", "note": "快"}, "pick": 1, "say": "先用 API 验证"})
add(S, ALERT, "线上报错率突然升到 2%", "支付接口超时", t="news", kind="study", slots=news("监控", "5 分钟前", "报错率 2%", ["支付接口超时"], "先回滚上一个版本"))

# 12 家和设备
S = "家和设备"
add(S, ALERT, "门锁电量 8%，这周要换电池")
add(S, ALERT, "你的 Apple ID 在一台新设备上登录", "北京，Windows", t="news", kind="life", slots=news("Apple", "10 分钟前", "新设备登录", ["北京", "Windows 电脑"], "不是你就改密码"))
add(S, CLOCK, "iCloud 后天续费 ¥21", sticker=calendar("2026-11-05"))
add(S, NUMBER, "这个月电费 ¥186，比上月多 40", t="number", kind="life", slots={"label": "11 月电费", "value": "¥186", "say": "开暖气了，比上月多 40"})
add(S, LINE, "扫地机器人卡在沙发下面了")
add(S, CODE, "Wi-Fi 访客密码", t="code", kind="life", slots={"label": "访客 Wi-Fi", "code": "sofy-guest-2026", "where": "客厅路由器", "note": "周日自动换"})
add(S, PROGRESS, "iPhone 存储空间剩 3.2 GB", t="part", kind="life", slots={"label": "存储空间", "total": "128 GB", "parts": [{"label": "照片", "n": 71, "v": "71 GB"}, {"label": "App", "n": 38, "v": "38 GB"}, {"label": "其他", "n": 16, "v": "16 GB"}, {"label": "剩余", "n": 3, "v": "3.2 GB"}], "lead": 0})
add(S, CLOCK, "滤芯该换了", "上次换是 6 个月前")
add(S, RESULT, "备份完成", "照片 4,213 张")
add(S, LINE, "Your AirPods case battery is low", edge="英文")

# 13 本地
S = "本地"
add(S, PLACE, "城北郊野径 7.5 公里，新手走得完", "地铁到入口 40 分钟", t="thing", kind="move", slots={"item": {"find": "place", "q": "城北郊野公园", "name": "城北郊野径"}, "facts": [{"v": "7.5 km", "label": "全程"}, {"v": "2.5 小时", "label": "用时"}], "say": "新手走得完"})
add(S, PLACE, "楼下新开了一家精品咖啡", "开业这周买一送一", t="thing", kind="life", slots={"item": {"find": "place", "q": "精品咖啡", "name": "Manner 南门店"}, "facts": [{"v": "50 米", "label": "距离"}], "say": "开业买一送一"})
add(S, CLOCK, "周六市集，西岸艺术中心", sticker=calendar("2026-11-07"))
add(S, LIST, "附近三家评分最高的日料", t="rank", kind="life", slots={"title": "附近日料", "unit": "分", "items": [{"label": "鮨一", "n": 4.8, "note": "人均 600"}, {"label": "松鹤", "n": 4.6, "note": "人均 200"}, {"label": "和民", "n": 4.3, "note": "人均 120"}], "lead": 1})
add(S, MEDIA, "浦东美术馆：草间弥生展最后两周", "要提前约")
add(S, PLACE, "去公司最快的路：2 号线转 10 号线", "38 分钟")
add(S, LINE, "小区今晚 10 点停水到明早 6 点")
add(S, PLACE, "東京・谷中銀座の古い商店街、散歩にちょうどいい", edge="日文")
add(S, CLOCK, "社区疫苗接种，周四上午", sticker=calendar("2026-11-05"))
add(S, THING, "你常去的那家面馆周一休息")

# 14 知识观点
S = "知识观点"
add(S, CLAIM, "一周内上床不晚过 23:00", "比睡够 8 小时更管用")
add(S, CLAIM, "运动能拆着吃，等电梯时蹲几下", "一天累计 10 分钟也算")
add(S, CLAIM, "内耗不是自律问题，是你在跟情绪对抗")
add(S, LINE, "「行到水穷处，坐看云起时。」", "王维", t="verse", kind="study", slots={"lines": ["行到水穷处", "坐看云起时"], "kigo": "云", "by": "王维", "trans": "走到尽头就坐下来看云"})
add(S, CLAIM, "吃饱也能掉秤，蛋白先到位", "每餐一个手掌大小的蛋白质")
add(S, LINE, "冷知识：蜂蜜放三千年也不会坏")
add(S, CLAIM, "升职不再是一级一级往上爬", "更多是横着换赛道")
add(S, LIST, "睡前不碰手机的三个办法", t="steps", kind="rest", slots={"label": "睡前三件", "items": [{"label": "充电器放客厅"}, {"label": "床头放本书"}, {"label": "闹钟用旧手机"}], "now": 0})
add(S, CLAIM, "关灯后还刷手机，睡意被推后 65 分钟", t="number", kind="rest", slots={"label": "入睡推后", "value": "65 分钟", "say": "睡前多刷手机的那晚"})
add(S, LINE, "The best time to plant a tree was 20 years ago. The second best time is now.", edge="长英文引语")

# 15 回顾纪念
S = "回顾纪念"
add(S, MEDIA, "一年前的今天，你在京都", "照片 23 张")
add(S, PROGRESS, "你和 Sofy 聊了 100 天")
add(S, PROGRESS, "这个月读完了 3 本书", t="streak", kind="done", slots={"n": 3, "unit": "次", "what": "读完一本书", "of": 4, "say": "比上个月多一本"})
add(S, RESULT, "第一次跑完 10 公里", "58 分 32 秒", sticker={"kind": "stamp", "text": "第一次"})
add(S, TREND, "今年每个月的跑量", t="trend", kind="move", slots={"label": "每月跑量", "value": "312 km", "unit_note": "今年", "bars": [{"label": str(m), "n": n} for m, n in zip(range(1, 12), [12, 18, 25, 30, 28, 35, 22, 40, 38, 32, 12])], "lead": 7})
add(S, MEDIA, "三年前的今天你养了猫", "它叫可乐")
add(S, LINE, "上周最常说的一句话是「再说吧」")
add(S, PROGRESS, "早睡打卡这个月 18 / 30 天", t="habit", kind="rest", slots={"kick": "早睡", "time": "23:30", "sub": "这个月 18 天", "mark": "睡", "title": "今晚继续", "meta": "第 19 天", "week": [1, 1, 0, 1, 1, 0, 0], "today": 5})
add(S, RESULT, "雅思 7.5 分", "口语 7", sticker={"kind": "stamp", "text": "出分"})
add(S, MEDIA, "去年这周你听得最多的歌", "《晴天》")

# 写卡时 slots 里另外给 facts、was/now、act（卡片信息量偏少，问题在内容）：按新的写法给一部分样本补上，
# 没版式的配一个 news 版式来装这些料。
ENRICH = {
    "明早 8:05 东航 MU5101 上海虹桥飞北京首都": {"kind": "move", "facts": [{"v": "MU5101", "label": "航班"}, {"v": "T2", "label": "虹桥出发"}, {"v": "6:35", "label": "到机场"}], "act": "6:00 出门"},
    "MU5101 延误到 10:20": {"kind": "move", "was": "8:05", "now": "10:20", "facts": [{"v": "C32", "label": "登机口不变"}, {"v": "2 小时 15 分", "label": "晚了"}], "act": "晚一个多小时出门"},
    "信用卡账单 ¥4,820，后天还款": {"facts": [{"v": "11月5日", "label": "到期"}, {"v": "2 天", "label": "还剩"}, {"v": "招商银行", "label": "哪张卡"}], "act": "今晚手动还款"},
    "快递到了，取件码 6-2-3018": {"facts": [{"v": "21:00", "label": "关门"}, {"v": "南门", "label": "菜鸟驿站"}], "act": "下班顺路取"},
    "你收藏的 AirPods Pro 降到 1399": {"was": "¥1699", "now": "¥1399", "facts": [{"v": "史低", "label": "一年里"}, {"v": "11.11", "label": "活动截止"}]},
    "日活昨天 12.4 万，环比 +8%": {"was": "11.5 万", "now": "12.4 万", "facts": [{"v": "+8%", "label": "环比"}, {"v": "新首页", "label": "主要来自"}]},
    "牙医复诊": {"facts": [{"v": "14:30", "label": "约在"}, {"v": "拔智齿后", "label": "第一次复查"}], "act": "带上次的片子"},
    "十点和产品组过需求评审": {"facts": [{"v": "3 楼大会议室", "label": "在哪"}, {"v": "45 分钟", "label": "多久"}], "act": "带上数据看板"},
    "明天降温 9 度，最高 12°": {"was": "21°", "now": "12°", "act": "出门穿外套"},
    "暴雨橙色预警：今晚 8 点到明早": {"facts": [{"v": "20:00", "label": "开始"}, {"v": "50 mm", "label": "小时雨量"}], "act": "下班早点走"},
    "体重 68.4 kg，比上月少 1.6": {"was": "70.0 kg", "now": "68.4 kg"},
    "持仓今天 +¥1,240": {"facts": [{"v": "+2.1%", "label": "纳指 ETF"}, {"v": "¥58,400", "label": "总市值"}]},
    "央行降准 0.25 个百分点，房贷月供每月少约 60 元": {"facts": [{"v": "0.25%", "label": "降准"}, {"v": "11月15日", "label": "生效"}, {"v": "约 60 元", "label": "月供少"}]},
    "五月天演唱会明天中午 12 点开票": {"facts": [{"v": "大麦", "label": "在哪抢"}, {"v": "¥380 起", "label": "票价"}], "act": "11:55 打开大麦"},
    "季度汇报 PPT 周五 18 点截止": {"facts": [{"v": "周五 18:00", "label": "截止"}, {"v": "竞品那页", "label": "还差"}]},
    "工资 ¥18,600 到账": {"facts": [{"v": "¥3,720", "label": "转去存钱"}, {"v": "招商银行", "label": "到账卡"}]},
}
for sample in samples:
    extra = ENRICH.get(sample["card"]["title"])
    if not extra:
        continue
    card = sample["card"]
    layout = card.setdefault("layout", {"t": "news", "kind": "life", "slots": {}})
    if "kind" in extra:
        layout["kind"] = extra.pop("kind")
    layout["slots"].update(extra)

OUT.write_text(json.dumps(samples, ensure_ascii=False, indent=1) + "\n")
print(f"{len(samples)} 条，写在 {OUT}")
