import Foundation
import Testing
import SofyWire
@testable import SofyCore

/// 第四批起的样子（CardForm.More）：forms.json 的 example 都读得出来，交不出去的、缺必填的不出信封。
struct CardFormMoreTests {
    private func envelope(_ json: String) throws -> CardFormEnvelope? {
        CardFormEnvelope.decode(try JSONDecoder().decode(JSONValue.self, from: Data(json.utf8)))
    }

    @Test func fourthBatchExamplesDecode() throws {
        let samples = [
            #"{"form":"1.1.4","background":"white","title":{"style":"big","text":"屋里\n有点闷"},"data":{"value":1240,"readingName":"CO₂","min":400,"max":1500,"bands":[{"from":400,"to":860,"level":"ok"},{"from":900,"to":1130,"level":"mid"},{"from":1170,"to":1500,"level":"bad"}],"sentText":"已发给客厅窗户"},"label":"超标快半小时了","corner":{"type":"button","text":"开窗"}}"#,
            #"{"form":"1.1.6","background":"white","title":{"style":"big","text":"8 分钟\n送到"},"data":{"progress":70,"remainingText":"8 分钟","verb":"送到","etaText":"12:16","marker":"骑","startText":"已取餐","endText":"公司楼下","tapLabel":"骑手 12:01 取的餐"},"label":"11:52 点的午饭"}"#,
            #"{"form":"1.1.8","background":"blue","title":{"style":"big","text":"西南风"},"data":{"now":{"direction":225,"title":"西南风","level":4,"gust":6},"later":{"direction":180,"title":"南风","level":3,"gust":4,"when":"明早 8 点出海时"},"levelUnit":"级"},"label":"周日约了出海"}"#,
            #"{"form":"1.3.7","background":"black","title":{"style":"big","text":"体脂\n降了 3%"},"data":{"before":{"value":22,"when":"8 月","detail":"8 月 3 日称的 22%"},"after":{"value":19,"when":"现在","detail":"今早 7:40 称的"},"unit":"%"},"label":"今早称完又降 0.2"}"#,
            #"{"form":"2.1.7","background":"blue","title":{"style":"big","text":"钱多久\n翻一倍"},"data":{"resultLabel":"年数","constant":72,"variableLabel":"年化 %","variableName":"年化","variableUnit":"%","resultUnit":"年","values":[6,8,2,3,4]},"label":"年终奖刚到账"}"#,
            #"{"form":"2.1.10","background":"black","title":{"style":"hidden"},"data":{"appName":"KEEP","iconLetter":"K","time":"现在","headline":"该跑步了","body":"今天计划 5 公里，18°，晴","stacked":true,"openUrl":"keep://run"},"label":"这周第 3 次"}"#,
            #"{"form":"2.1.11","background":"red","title":{"style":"hidden"},"data":{"heading":"妈妈转给你","amount":{"value":520.0,"currency":"CNY"},"message":"生日快乐，买点好吃的","expiresAt":"2027-11-08T14:20","appName":"微信","openUrl":"weixin://","doneLabel":"回她一句"},"label":"明天不收就退回"}"#,
            #"{"form":"2.1.13","background":"black","title":{"style":"hidden"},"data":{"cardName":"交通卡","region":"上海","maskedNumber":"3100 •••• 7724","balanceLabel":"余额","balance":{"value":4.2,"currency":"CNY"},"lowThreshold":{"value":10,"currency":"CNY"},"appName":"钱包","openUrl":"shoebox://","doneLabel":"稍后更新"},"label":"不够明早地铁"}"#,
            #"{"form":"2.2.4","background":"white","title":{"style":"hidden"},"data":{"sender":"HR 林佳","senderInitial":"H","time":"09:12","subject":"二面定在周四下午三点","preview":"你好，二面安排在周四 15:00，地点在 B 座 12 层……","replyDraft":"收到，周四 15:00 准时到，谢谢。","mailUrl":"mailto:hr@example.com?subject=Re","doneLabel":"你来发出"},"label":"昨天发的还没回"}"#,
            #"{"form":"2.4.3","background":"white","title":{"style":"big","text":"71.5","lead":"火锅 286，四个人分"},"data":{"total":{"value":286,"currency":"CNY"},"perPerson":{"value":71.5,"currency":"CNY"},"perPersonLabel":"每人","lines":[{"name":"毛肚","amount":68},{"name":"牛肉","amount":98},{"name":"锅底","amount":58}],"people":[{"initial":"我","name":"我","paid":true},{"initial":"阿","name":"阿青","paid":false},{"initial":"小","name":"小林","paid":false},{"initial":"周","name":"老周","paid":false}]}}"#,
            #"{"form":"2.5.6","background":"black","title":{"style":"big","text":"家里"},"data":{"devices":[{"name":"客厅灯","state":"开着","canTurnOff":true,"deviceId":"light.living"},{"name":"空调","state":"26°","canTurnOff":true,"deviceId":"climate.ac"},{"name":"门锁","state":"已锁"},{"name":"窗帘","state":"关着"}]},"label":"你出门了，灯还开着"}"#,
            #"{"form":"2.5.7","background":"white","title":{"style":"big","text":"拿到 4 个"},"data":{"badges":[{"short":"10K","got":true,"detail":"10K：3 月拿到"},{"short":"早","got":true,"detail":"早起：连着 7 天"},{"short":"30","got":true,"detail":"30 天：上月拿到"},{"short":"全马","got":false,"detail":"全马：还差一场"},{"short":"百","got":true,"isNew":true,"detail":"百：昨天刚拿到"},{"short":"山","got":false,"detail":"爬山：还差 2 座"}]},"label":"昨天跑满 100 公里"}"#,
            #"{"form":"6.1.13","background":"white","title":{"style":"small","text":"同事发来的"},"data":{"headline":"陆家嘴写字楼空置率升到两成","site":"caixin.com","thumb":"b.jpg","url":"https://www.caixin.com/"},"label":"3 分钟读完"}"#,
            #"{"form":"6.1.14","background":"white","title":{"style":"hidden"},"data":{"avatar":"a.jpg","name":"周明远","role":"产品负责人","org":"远山科技","contact":"wxid_…"},"label":"昨天会上认识的"}"#,
            #"{"form":"6.2.1","background":"blue","title":{"style":"big","text":"MU5101"},"data":{"from":"PVG","to":"NRT","depart":"07:35","arrive":"11:50","status":"3 小时 15 分，准点","gate":"登机口 C42","arriveLines":"落地东京时间 11:50 / 是北京时间 10:50","arriveLabel":"东京快 1 小时","progress":0},"label":"明早 5:40 得出门"}"#,
            #"{"form":"6.2.3","background":"white","title":{"style":"big","text":"静安寺站"},"data":{"highlight":0,"rows":[{"name":"20 路","left":2,"leftText":"2 站","more":"20 路还有 2 站，最近"},{"name":"37 路","left":5,"leftText":"5 站","more":"37 路还有 5 站"},{"name":"71 路","left":4,"leftText":"4 站","more":"71 路还有 4 站"}]},"label":"去公司坐 20 路"}"#,
            #"{"form":"6.2.4","background":"white","title":{"style":"big","text":"日元\n又跌了"},"data":{"fromName":"¥ 人民币","toName":"円 日元","rate":21.38,"amounts":[1000,5000,10000],"rateText":"今天 1 元换 21.38 円"},"label":"下周去东京"}"#,
            #"{"form":"6.6.4","background":"white","title":{"style":"big","text":"serendipity","lead":"第 3 次见到这个词"},"data":{"phonetic":"/ˌserənˈdɪpəti/","pos":"n.","meaning":"意外遇到好事的运气","context":"…pure serendipity.","contextSource":"11 月 3 日，一篇讲咖啡馆的文章"}}"#,
        ]
        for sample in samples {
            let env = try envelope(sample)
            #expect(env != nil, "\(sample.prefix(24)) 没读出来")
            if case .more = env?.form.body {} else { Issue.record("\(sample.prefix(24)) 不是第四批的样子") }
        }
    }

    @Test func fifthBatchChartsDecode() throws {
        let samples = [
            #"{"form":"1.3.5","background":"black","title":{"style":"big","text":"腾讯\n这两周"},"label":"跌破你设的 420","data":{"candles":[{"date":"","open":458,"high":460.5,"low":449.5,"close":452},{"date":"","open":452,"high":454.5,"low":443.5,"close":446},{"date":"","open":445,"high":451.5,"low":442.5,"close":449},{"date":"","open":450,"high":452.5,"low":438.5,"close":441},{"date":"","open":440,"high":442.5,"low":434.5,"close":437},{"date":"","open":436,"high":438.5,"low":427.5,"close":430},{"date":"","open":431,"high":435.5,"low":428.5,"close":433},{"date":"","open":433,"high":435.5,"low":425.7,"close":428.2},{"date":"","open":427,"high":429.5,"low":413.5,"close":416.0},{"date":"","open":415,"high":417.5,"low":410.1,"close":412.6}],"prevClose":459,"alertLine":420}}"#,
            #"{"form":"1.3.9","background":"white","title":{"style":"big","text":"模考比平均\n高 42 分"},"label":"下周三再考一次","data":{"mine":[480,505,495,530,548],"reference":[490,496,500,503,506],"mineName":"我","referenceName":"平均","pointName":"次","unit":"分"}}"#,
            #"{"form":"1.3.10","background":"blue","title":{"style":"big","text":"吃饭\n越花越多"},"label":"这个月还剩 9 天","data":{"layers":[{"label":"房租","values":[2000,2000,2000,2000,2000,2000],"detail":"房租每月 ¥2,000 没变"},{"label":"吃饭","values":[1900,2050,2200,2350,2500,2680],"detail":"吃饭半年多了 ¥780"},{"label":"其他","values":[1500,1300,1600,1400,1700,1500],"detail":"其他上下差不多"}],"focus":1}}"#,
            #"{"form":"1.3.11","background":"white","title":{"style":"big","text":"考研\n这三个月"},"label":"英语这周收尾","data":{"rangeStart":"2026-09-08","rangeEnd":"","items":[{"label":"数学","start":"2026-09-08","end":""},{"label":"英语","start":"2026-09-08","end":""},{"label":"专业课","start":"","end":""},{"label":"冲刺","start":"","end":"","detail":"冲刺最后三周"}],"focus":1}}"#,
            #"{"form":"1.3.12","background":"white","title":{"style":"small","text":"今天四个会"},"label":"客户那个最要紧","data":{"dayStart":9,"items":[{"label":"周会","start":"09:00","end":"10:00"},{"label":"评审","start":"11:00","end":"11:45"},{"label":"客户","start":"14:00","end":"15:30","detail":"客户 14:00，带上合同"},{"label":"面试","start":"16:30","end":"17:15","detail":"面试 16:30，第二轮"}],"focus":2}}"#,
            #"{"form":"1.3.13","background":"white","title":{"style":"big","text":"周六刷了\n6 个半小时"},"label":"你说想少刷点","data":{"categories":["短视频","聊天","其他"],"days":[{"label":"一","values":[1.6,0.6,0.4]},{"label":"二","values":[1.9,0.8,0.5]},{"label":"三","values":[1.4,0.7,0.6]},{"label":"四","values":[1.8,0.5,0.5]},{"label":"五","values":[2.6,0.6,0.5]},{"label":"六","values":[3.6,1.2,1.7]},{"label":"日","values":[2.4,0.7,0.6]}],"unit":"hours","highlight":5}}"#,
            #"{"form":"1.3.14","background":"blue","title":{"style":"big","text":"1小时40分","lead":"昨晚深睡"},"label":"比上周多 20 分钟","data":{"start":"23:40","end":"07:10","levels":[{"key":"awake","name":"醒着"},{"key":"rem","name":"做梦"},{"key":"core","name":"浅睡"},{"key":"deep","name":"深睡"}],"segments":[{"level":"awake","at":"23:40"},{"level":"core","at":"23:52"},{"level":"deep","at":"00:10"},{"level":"core","at":"01:05"},{"level":"rem","at":"01:50"},{"level":"core","at":"02:20"},{"level":"deep","at":"03:00"},{"level":"core","at":"03:45"},{"level":"rem","at":"04:40"},{"level":"awake","at":"05:20"},{"level":"core","at":"05:26"},{"level":"rem","at":"06:20"},{"level":"awake","at":"07:00"}],"subline":"一共睡了 7:30"}}"#,
            #"{"form":"1.3.15","background":"black","title":{"style":"small","text":"心率 50–138"},"label":"早上跑了步","data":{"items":[{"low":52,"high":60},{"low":51,"high":58},{"low":50,"high":56},{"low":50,"high":56},{"low":51,"high":57},{"low":53,"high":62},{"low":58,"high":80},{"low":95,"high":138},{"low":72,"high":96},{"low":66,"high":88},{"low":64,"high":85},{"low":63,"high":84},{"low":65,"high":90},{"low":62,"high":82},{"low":64,"high":86},{"low":62,"high":88},{"low":66,"high":92},{"low":70,"high":98},{"low":68,"high":94},{"low":66,"high":88},{"low":63,"high":82},{"low":60,"high":76},{"low":57,"high":68},{"low":54,"high":62}],"axisLabels":["0 点","12 点","24 点"],"slotNames":["0 点","1 点","2 点","3 点","4 点","5 点","6 点","7 点","8 点","9 点","10 点","11 点","12 点","13 点","14 点","15 点","16 点","17 点","18 点","19 点","20 点","21 点","22 点","23 点"],"highlight":{"index":7,"tag":"跑步 138"}}}"#,
            #"{"form":"1.3.17","background":"blue","title":{"style":"small","text":"一周降了 9 度"},"label":"周五要穿厚外套","data":{"items":[{"label":"六","low":11,"high":17},{"label":"日","low":10,"high":16},{"label":"一","low":9,"high":15},{"label":"二","low":7,"high":12},{"label":"三","low":5,"high":10},{"label":"四","low":3,"high":9},{"label":"五","low":2,"high":8}],"unit":"°"}}"#,
            #"{"form":"1.3.18","background":"white","title":{"style":"small","text":"六月雨最多"},"label":"去的时候带伞","data":{"items":[{"label":"1 月","bar":50,"line":5},{"label":"2 月","bar":60,"line":7},{"label":"3 月","bar":90,"line":11},{"label":"4 月","bar":120,"line":16},{"label":"5 月","bar":160,"line":20},{"label":"6 月","bar":230,"line":23},{"label":"7 月","bar":180,"line":27},{"label":"8 月","bar":150,"line":27},{"label":"9 月","bar":110,"line":23},{"label":"10 月","bar":70,"line":18},{"label":"11 月","bar":55,"line":12},{"label":"12 月","bar":45,"line":7}],"barName":"雨量","lineName":"气温","barUnit":"毫米","lineUnit":"°","highlight":5}}"#,
            #"{"form":"1.4.3","background":"white","title":{"style":"big","text":"我在\n前 20%"},"label":"全班 42 人","data":{"unit":"分","countUnit":"人","markerBin":6,"markerText":"你 128","markerDetail":"120 到 129 分 5 人，有你","bins":[{"low":60,"high":69,"count":1},{"low":70,"high":79,"count":2},{"low":80,"high":89,"count":4},{"low":90,"high":99,"count":8},{"low":100,"high":109,"count":11},{"low":110,"high":119,"count":9},{"low":120,"high":129,"count":5},{"low":130,"high":139,"count":2}]}}"#,
            #"{"form":"1.5.2","background":"blue","title":{"style":"big","text":"昨晚\n深睡 1h40"},"label":"比平时多睡半小时","data":{"start":"23:10","end":"7:05","levelNames":{"low":"浅睡","mid":"快速眼动","high":"深睡"},"markName":"醒了 6 分钟","segments":[{"level":"low","minutes":20},{"level":"mid","minutes":15},{"level":"high","minutes":40},{"level":"low","minutes":30},{"level":"mid","minutes":20},{"level":"high","minutes":35},{"level":"low","minutes":40},{"level":"mark","minutes":6},{"level":"low","minutes":30},{"level":"mid","minutes":25},{"level":"high","minutes":25},{"level":"low","minutes":60},{"level":"mid","minutes":30},{"level":"low","minutes":50}]}}"#,
            #"{"form":"1.5.4","background":"black","title":{"style":"big","text":"持仓\n今天"},"label":"腾讯涨得最多","data":{"tiles":[{"label":"腾讯","share":34,"change":2.1,"changeText":"+2.1%","detail":"腾讯占 34%，涨 2.1%"},{"label":"茅台","share":22,"change":0.8,"changeText":"+0.8%","detail":"茅台占 22%，涨 0.8%"},{"label":"宁德","share":16,"change":-1.2,"changeText":"−1.2%","detail":"宁德占 16%，跌 1.2%"},{"label":"招行","share":12,"change":0.3,"detail":"招行占 12%，涨 0.3%"},{"label":"美团","share":9,"change":-2.4,"detail":"美团占 9%，跌 2.4%"},{"label":"其他","share":7,"change":0.1,"detail":"其他占 7%"}]}}"#,
            #"{"form":"1.6.4","background":"white","title":{"style":"big","text":"你们都爱\n爬山和咖啡"},"label":"周六可以约","data":{"leftName":"你","rightName":"小周","bothCount":3,"leftDetail":"你还爱看展、跑步","rightDetail":"小周还爱露营、做饭","bothDetail":"爬山、咖啡、老电影"}}"#,
            #"{"form":"1.7.2","background":"black","title":{"style":"big","text":"今年\n运动了 142 天"},"label":"这周还没练","data":{"unit":"分钟","verb":"练了","caption":"颜色越亮，那天练得越久","days":[{"date":"","value":0},{"date":"","value":40},{"date":"","value":60},{"date":"","value":15},{"date":"","value":60},{"date":"","value":0},{"date":"","value":0},{"date":"","value":60},{"date":"","value":60},{"date":"","value":25}]}}"#,
            #"{"form":"1.7.4","background":"white","title":{"style":"big","text":"喝三杯\n就睡不好"},"label":"今天已经两杯了","data":{"trend":true,"points":[{"x":0,"y":7.8,"highlight":false,"detail":"0 杯，睡了 7.8 小时"},{"x":1,"y":7.5,"highlight":false,"detail":"1 杯，睡了 7.5 小时"},{"x":1,"y":7.2,"highlight":false,"detail":"1 杯，睡了 7.2 小时"},{"x":2,"y":7.0,"highlight":false,"detail":"2 杯，睡了 7.0 小时"},{"x":2,"y":6.6,"highlight":false,"detail":"2 杯，睡了 6.6 小时"},{"x":3,"y":5.6,"highlight":true,"detail":"3 杯，睡了 5.6 小时"},{"x":3,"y":5.9,"highlight":true,"detail":"3 杯，睡了 5.9 小时"},{"x":4,"y":5.1,"highlight":true,"detail":"4 杯，睡了 5.1 小时"},{"x":0,"y":7.4,"highlight":false,"detail":"0 杯，睡了 7.4 小时"},{"x":1,"y":7.6,"highlight":false,"detail":"1 杯，睡了 7.6 小时"},{"x":2,"y":6.8,"highlight":false,"detail":"2 杯，睡了 6.8 小时"},{"x":3,"y":6.0,"highlight":true,"detail":"3 杯，睡了 6.0 小时"},{"x":4,"y":5.4,"highlight":true,"detail":"4 杯，睡了 5.4 小时"},{"x":2,"y":6.1,"highlight":false,"detail":"2 杯，睡了 6.1 小时"}]}}"#,
            #"{"form":"1.7.5","background":"white","title":{"style":"big","text":"这周\n先做哪件"},"label":"季度报告周一交","data":{"cornerLabel":"急又重要","items":[{"x":0.85,"y":0.9,"detail":"季度报告，周一要交","highlight":true},{"x":0.7,"y":0.3,"detail":"回邮件，今天"},{"x":0.2,"y":0.8,"detail":"学 Swift，月底前"},{"x":0.3,"y":0.2,"detail":"整理照片，不急"},{"x":0.6,"y":0.65,"detail":"体检预约，这周"}]}}"#,
            #"{"form":"1.7.10","background":"white","title":{"style":"big","text":"还有 9 天"},"label":"这几天别安排爬山","data":{"length":28,"today":19,"todayDetail":"今天是第 19 天","phases":[{"label":"经期","startDay":1,"endDay":5,"tone":"red","detail":"经期 11 月 16 日到 20 日"},{"label":"排卵期","startDay":12,"endDay":16,"tone":"blue","detail":"排卵期 11 月 1 日到 4 日"}]}}"#,
        ]
        for sample in samples {
            let env = try envelope(sample)
            #expect(env != nil, "\(sample.prefix(24)) 没读出来")
        }
    }

    @Test func chartRules() throws {
        // 阶梯线跨过零点：23:40 起，00:10 是第 30 分钟；某一刻在哪一档按最近一次切换算。
        let stairs = try #require(try envelope(#"{"form":"1.3.14","data":{"start":"23:40","end":"07:10","subline":"一共睡了 7:30","levels":[{"key":"awake","name":"醒着"},{"key":"deep","name":"深睡"}],"segments":[{"level":"awake","at":"23:40"},{"level":"deep","at":"00:10"}]}}"#))
        guard case .more(.stairs(let parsed)) = stairs.form.body else { Issue.record("不是阶梯线"); return }
        #expect(parsed.length == 450)
        #expect(parsed.steps.map(\.at) == [0, 30])
        #expect(parsed.level(at: 29) == 0)
        #expect(parsed.level(at: 31) == 1)
        // K 线第一根的涨跌按前一天收盘算。
        let candles = CardForm.Candles(candles: [.init(date: .now, open: 458, high: 460, low: 450, close: 452)], prevClose: 459)
        #expect(abs(candles.change(0) - (452 - 459) / 459.0 * 100) < 0.0001)
        // 甘特条：今天不在时间轴上就不画那条线。
        let past = try #require(try envelope(#"{"form":"1.3.11","data":{"rangeStart":"2020-01-01","rangeEnd":"2020-02-01","items":[{"label":"a","start":"2020-01-01","end":"2020-01-10"},{"label":"b","start":"2020-01-05","end":"2020-02-01"}]}}"#))
        guard case .more(.gantt(let gantt)) = past.form.body else { Issue.record("不是甘特条"); return }
        #expect(gantt.today == nil)
    }

    @Test func sixthBatchDecodes() throws {
        let samples = [
            #"{"form":"1.3.16","background":"black","title":{"style":"small","text":"心律正常"},"data":{"samples":[0.0,0.02,0.03,0.04,0.05,0.05,0.05,0.04,0.02,0.01,-0.3,1.4,-0.6,-0.05,-0.05,-0.05,-0.04,-0.03,0.25,0.25,0.25,0.03,0.04,0.05,0.05,0.04,0.03,0.02,0.0,-0.01,-0.03,-0.04,-0.05,-0.05,-0.05,-0.04,-0.03,-0.01,0.01,0.02,-0.3,1.4,-0.6,0.05,0.04,0.03,0.02,0.0,0.25,0.25,0.25,-0.05,-0.05,-0.05,-0.04,-0.02,-0.01,0.01,0.02,0.04,0.05,0.05,0.05,0.04,0.03,0.02,-0.0,-0.02,-0.03,-0.04,-0.3,1.4,-0.6,-0.04,-0.02,-0.01,0.01,0.03,0.25,0.25,0.25,0.05,0.04,0.03,0.01,-0.0,-0.02,-0.03,-0.04,-0.05],"reading":72,"readingText":"次每分钟，30 秒记录","playbackReadings":[72,74,71,73,72]},"label":"你昨晚说心慌"}"#,
            #"{"form":"1.4.2","background":"photo","title":{"style":"big","text":"积分榜"},"data":{"image":"a.jpg","rows":[{"rank":1,"name":"利物浦","value":28,"isMe":false,"detail":"利物浦比你多 2 分"},{"rank":2,"name":"曼城","value":26,"isMe":true,"detail":"你在第二，差 2 分"},{"rank":3,"name":"阿森纳","value":24,"isMe":false,"detail":"阿森纳比你少 2 分"},{"rank":4,"name":"切尔西","value":21,"isMe":false,"detail":"切尔西比你少 5 分"}]},"label":"周日踢利物浦"}"#,
            #"{"form":"1.4.4","background":"photo","title":{"style":"big","text":"茅台"},"data":{"name":"茅台","current":"1,362","image":"a.jpg","ranges":[{"caption":"一年里的位置","low":1250,"high":2050,"lowText":"低 1,250","highText":"高 2,050","note":"离一年最低只差 112"},{"caption":"这个月","low":1330,"high":1480,"lowText":"低 1,330","highText":"高 1,480","note":"这个月在偏低那头"}]},"label":"离一年最低只差 112"}"#,
            #"{"form":"1.5.5","background":"white","title":{"style":"big","text":"设计组\n归谁管"},"data":{"root":{"label":"Lisa","detail":"Lisa 管三个组，22 个人"},"expand":1,"children":[{"label":"产品","detail":"产品组，5 个人"},{"label":"设计","detail":"设计组，就你和小周"},{"label":"研发","detail":"研发组，15 个人"}],"grandchildren":[{"label":"你","detail":"你还在设计组，上面换成 Lisa","highlight":true},{"label":"小周","detail":"小周和你一组"}]},"label":"下周一 Lisa 来"}"#,
            #"{"form":"1.5.6","background":"black","title":{"style":"big","text":"西部决赛\n湖人领先"},"data":{"finalistDetails":["湖人赢了 1、3、5 场","勇士赢了 2、4 场"],"score":"3 : 2","scoreDetail":"再赢一场就进总决赛","semis":[{"top":"湖人","bottom":"掘金","winner":"top","detail":"湖人 4 比 1 淘汰掘金"},{"top":"勇士","bottom":"太阳","winner":"top","detail":"勇士 4 比 2 淘汰太阳"}]},"label":"明早九点第六场"}"#,
            #"{"form":"1.5.7","background":"white","title":{"style":"small","text":"一半花在吃"},"data":{"legend":["吃饭","外卖","交通"],"groups":[{"key":"a","label":"吃饭","share":50,"detail":"吃饭这月 3,000"},{"key":"c","label":"交通","share":19,"detail":"交通 1,140，打车占一半"},{"key":"o","label":"其他","share":31,"detail":"其他 1,860"}],"parts":[{"group":"a","label":"堂食","share":28,"detail":"堂食 1,680"},{"group":"a","label":"外卖","share":22,"detail":"外卖 1,320，比上月多 300","highlight":true},{"group":"c","label":"打车","share":10,"detail":"打车 600"},{"group":"c","label":"地铁","share":9,"detail":"地铁 540"},{"group":"o","label":"购物","share":20,"detail":"购物 1,200"},{"group":"o","label":"其他","share":11,"detail":"其他 660"}]},"label":"外卖比上月多 300"}"#,
            #"{"form":"1.6.1","background":"white","title":{"style":"big","text":"繁花\n谁和谁"},"data":{"center":{"name":"阿宝","detail":"阿宝和四个人都有往来"},"nodes":[{"key":"lz","name":"玲子","detail":"玲子和阿宝开夜东京"},{"key":"wx","name":"汪小姐","detail":"汪小姐跟阿宝做外贸"},{"key":"ll","name":"李李","detail":"李李开至真园"},{"key":"ys","name":"雪芝","detail":"雪芝是阿宝的初恋"}],"links":[{"from":"lz","to":"wx"},{"from":"lz","to":"center"},{"from":"center","to":"wx","hot":true},{"from":"center","to":"ll"},{"from":"center","to":"ys"},{"from":"ll","to":"ys"}]},"label":"看到第 12 集"}"#,
            #"{"form":"1.6.2","background":"black","title":{"style":"big","text":"下午那杯\n咖啡"},"data":{"loop":true,"steps":[{"label":"一杯咖啡","detail":"咖啡因 6 小时才代谢一半"},{"label":"睡不着","detail":"昨晚一点半才睡着"},{"label":"第二天困","detail":"困了又想再来一杯"}]},"label":"这周三晚都睡得晚"}"#,
            #"{"form":"1.6.3","background":"white","title":{"style":"big","text":"钱从哪来\n到哪去"},"data":{"sources":[{"key":"s","label":"工资","value":12000,"detail":"工资 12,000，到账了"},{"key":"f","label":"副业","value":2400,"detail":"副业 2,400"}],"targets":[{"key":"r","label":"房租","value":4500,"detail":"房租 4,500"},{"key":"e","label":"吃饭","value":3000,"detail":"吃饭 3,000"},{"key":"o","label":"其他","value":4500,"detail":"其他 4,500"},{"key":"v","label":"存下","value":2400,"detail":"存下 2,400，副业全存了","highlight":true}],"flows":[{"from":"s","to":"r","value":4500},{"from":"s","to":"e","value":3000},{"from":"s","to":"o","value":4500},{"from":"f","to":"v","value":2400}]},"label":"这月存下 2,400"}"#,
            #"{"form":"1.7.7","background":"white","title":{"style":"big","text":"哪个区\n房租最低"},"data":{"cells":[{"row":0,"col":0,"label":"嘉定","value":3200,"detail":"嘉定一居 3,200 一个月"},{"row":0,"col":1,"label":"宝山","value":3800,"detail":"宝山一居 3,800"},{"row":0,"col":2,"label":"杨浦","value":5200,"detail":"杨浦一居 5,200"},{"row":1,"col":0,"label":"普陀","value":5600,"detail":"普陀一居 5,600"},{"row":1,"col":1,"label":"静安","value":7800,"detail":"静安一居 7,800 一个月"},{"row":1,"col":2,"label":"虹口","value":5400,"detail":"虹口一居 5,400"},{"row":2,"col":0,"label":"长宁","value":7200,"detail":"长宁一居 7,200"},{"row":2,"col":1,"label":"黄浦","value":8200,"detail":"黄浦一居 8,200"},{"row":2,"col":2,"label":"浦东","value":6000,"detail":"浦东一居 6,000"},{"row":3,"col":0,"label":"闵行","value":4200,"detail":"闵行一居 4,200"},{"row":3,"col":1,"label":"徐汇","value":6800,"detail":"徐汇一居 6,800"},{"row":3,"col":2,"label":"奉贤","value":2600,"detail":"奉贤一居 2,600，最低","highlight":true}]},"label":"月底租约到期"}"#,
            #"{"form":"1.7.8","background":"blue","title":{"style":"big","text":"去公司\n要 48 分钟"},"data":{"subline":"改坐 10 号线，多 6 分钟","leaveAt":"8:12","remindAt":"8:05","doneLabel":"8:05 叫你出门"},"label":"2 号线晚点了"}"#,
            #"{"form":"1.7.9","background":"black","title":{"style":"big","text":"昨晚\n睡了 7.5 小时"},"data":{"startLabel":"睡","endLabel":"醒","views":[{"title":"昨晚\n睡了 7.5 小时","start":"23:40","end":"7:10","note":"比平时早睡 45 分钟"},{"title":"这周平均\n睡 6.8 小时","start":"00:25","end":"7:15","note":"这周平均 00:25 睡"}]},"label":"比平时早睡 45 分钟"}"#,
            #"{"form":"2.3.4","background":"white","title":{"style":"small","text":"点咖啡"},"data":{"lines":[{"speaker":"other","text":"ご注文は？"},{"speaker":"me","text":"ラテをひとつ、ホットで。"}]},"label":"今天学「ホットで」"}"#,
            #"{"form":"2.6.1","background":"blue","title":{"style":"big","text":"第三章"},"data":{"center":"成本","branches":[{"text":"机会成本","explain":"选了这个，放弃的那个"},{"text":"沉没成本","explain":"已经花了收不回的"},{"text":"边际成本","explain":"多做一个多花多少"},{"text":"固定成本","explain":"做不做都要花的"}]},"label":"明早小测这一章"}"#,
            #"{"form":"6.2.2","background":"white","title":{"style":"hidden"},"data":{"line":"2","lineSuffix":"号线","stations":["人民广场","南京东路","陆家嘴","东昌路","世纪大道"],"here":2,"directions":[{"toward":"浦东机场","minutes":3},{"toward":"虹桥火车站","minutes":6}]},"label":"走过去 2 分钟"}"#,
            #"{"form":"6.2.5","background":"white","title":{"style":"big","text":"四点\n开始下雨"},"data":{"valueUnit":"°","remindAt":"16:40","hours":[{"hour":13,"icon":"sun","value":18,"mark":false},{"hour":14,"icon":"cloud","value":17,"mark":false},{"hour":15,"icon":"rain","value":15,"mark":true},{"hour":16,"icon":"rain","value":14,"mark":true},{"hour":17,"icon":"cloud","value":14,"mark":false},{"hour":18,"icon":"cloud","value":13,"mark":false}]},"label":"你说要去跑步"}"#,
            #"{"form":"6.2.6","background":"black","title":{"style":"hidden"},"data":{"home":"申","away":"泰","homeScore":2,"awayScore":1,"clock":"67′","progress":74,"url":"https://www.douyin.com/","events":[{"at":13,"text":"12′","side":"home"},{"at":42,"text":"38′","side":"away"},{"at":68,"text":"61′","side":"home"}]},"label":"你押了申花赢"}"#,
            #"{"form":"新","background":"blue","title":{"style":"small","text":"睡不着的话，跟着圈呼吸"},"data":{"rounds":6,"inhale":4,"hold":2,"exhale":6,"idleText":"6 轮，1 分多钟"}}"#,
        ]
        for sample in samples {
            let env = try envelope(sample)
            #expect(env != nil, "\(sample.prefix(24)) 没读出来")
        }
    }

    @Test func diagramRules() throws {
        // 积分榜恰好一行是你；两行都标成你就不出信封。
        #expect(try envelope(#"{"form":"1.4.2","data":{"rows":[{"rank":1,"name":"a","value":3,"isMe":true,"detail":"x"},{"rank":2,"name":"b","value":2,"isMe":true,"detail":"y"}]}}"#) == nil)
        // 区间条：当前值在两个时段里的位置各按自己的高低算。
        let bar = CardForm.RangeBar(name: "茅台", current: "1,362", value: 1362, ranges: [
            .init(caption: "一年", low: 1250, high: 2050, lowText: "", highText: "", note: ""),
            .init(caption: "这月", low: 1330, high: 1480, lowText: "", highText: "", note: ""),
        ])
        #expect(abs(bar.position(0) - 0.14) < 0.001)
        #expect(abs(bar.position(1) - 32.0 / 150) < 0.001)
        // 呼吸圈：秒数超出范围不出信封；一轮是吸、停、呼加起来。
        #expect(try envelope(#"{"form":"新","data":{"rounds":6,"inhale":12,"hold":2,"exhale":6,"idleText":"x"}}"#) == nil)
        #expect(CardForm.Breath(rounds: 6, inhale: 4, hold: 2, exhale: 6, idleText: "").roundSeconds == 12)
        // 路线图的提醒落在下一个那个钟点（过了就是明天）。
        let now = try #require(Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: .now))
        let at = try #require(CardFormEnvelope.upcoming(8 * 60 + 5, now: now, calendar: .current))
        #expect(at > now)
        #expect(Calendar.current.component(.hour, from: at) == 8)
    }

    @Test func seventhBatchDecodes() throws {
        let samples = [
            #"{"form":"3.1.4","background":"white","title":{"style":"big","text":"妈妈\n周二生日"},"data":{"avatar":"contact://mom","aside":"3 天后"},"label":"快递要两天"}"#,
            #"{"form":"3.1.5","background":"white","title":{"style":"big","text":"登机牌"},"data":{"primary":"32A","lines":["MU5101","C42 口"],"detail":["MU5101 浦东 T1 至成田","32A 登机口 C42"],"code":"M1ZHANG/SAN EABC123 PVGNRTMU 5101 311Y032A0001"},"label":"明早 7:35 起飞"}"#,
            #"{"form":"3.2.1","background":"black","title":{"style":"big","text":"这周\n新出四张"},"data":{"items":[{"image":"covers/s33828853.jpg","note":"周五出的，12 首"},{"image":"covers/s27814883.jpg","note":"周四出的，5 首"},{"image":"covers/p2886492021.jpg","note":"周二出的，10 首"},{"image":"covers/s33828853.jpg","note":"今早刚出，9 首"}]},"label":"你常听的四个人"}"#,
            #"{"form":"3.2.2","background":"white","title":{"style":"big","text":"这个月\n先读这本"},"data":{"items":[{"image":"covers/s33828853.jpg","note":"20 号要还"},{"image":"covers/s27814883.jpg","note":"读了一半"},{"image":"covers/p2886492021.jpg","note":"朋友推荐的"},{"image":"covers/s27814883.jpg","note":"上周刚买"}],"doneLabel":"记进书单了"},"label":"20 号要还"}"#,
            #"{"form":"3.2.3","background":"blue","title":{"style":"big","text":"项目\n五个人"},"data":{"people":[{"avatar":"contact://0","status":"王磊交了预算"},{"avatar":"contact://1","status":"陈一帆交了设计"},{"avatar":"contact://2","status":"周敏交了文案"},{"avatar":"contact://3","status":"等 Lisa 回复"},{"avatar":"contact://4","status":"赵婷交了排期"}],"highlight":3},"label":"周一交，只差她一份"}"#,
            #"{"form":"3.2.4","background":"white","title":{"style":"big","text":"客厅\n刷完了"},"data":{"beforeTag":"之前","afterTag":"现在","before":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw","after":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn"},"label":"师傅今天收工"}"#,
            #"{"form":"3.2.5","background":"white","title":{"style":"big","text":"上海三天"},"data":{"items":[{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","note":"第一天晚上，外滩"},{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw","note":"第二天早上，小笼"},{"image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","note":"第二天晚上，火锅"},{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","note":"第三天，坐地铁走"}]},"label":"下周五出发"}"#,
            #"{"form":"3.2.6","background":"white","title":{"style":"big","text":"还差 2 人"},"data":{"size":5,"joined":["contact://a","contact://b","contact://c"],"terms":"五人成团，每人省 40","doneLabel":"等朋友点开"},"label":"今晚 9 点截止"}"#,
            #"{"form":"3.2.7","background":"white","title":{"style":"small","text":"刷工作证"},"data":{"cards":[{"name":"交通卡","detail":"¥46.20","headline":"刷交通卡","reason":"地铁 2 号线进站","color":"black"},{"name":"招商银行","detail":"尾号 3021","headline":"刷招行卡","reason":"楼下咖啡满减","color":"blue"},{"name":"工作证","detail":"B 座 12 层","headline":"刷工作证","reason":"你到公司楼下了","color":"red"}],"hint":"靠近读卡器"},"label":"你到公司楼下了"}"#,
            #"{"form":"3.3.1","background":"photo","title":{"style":"big","text":"大阪拉面\n挑一家"},"data":{"options":[{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw","name":"一兰","rating":4.6,"place":{"lat":34.67,"lng":135.5},"doneLabel":"步行 6 分钟"},{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","name":"金龙","rating":4.2,"place":{"lat":34.668,"lng":135.503},"doneLabel":"步行 3 分钟"},{"image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","name":"一风堂","rating":4.4,"place":{"lat":34.671,"lng":135.498},"doneLabel":"步行 8 分钟"}]},"label":"午饭在心斋桥"}"#,
            #"{"form":"3.3.2","background":"white","title":{"style":"big","text":"番茄炒蛋\n三步"},"data":{"steps":[{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw","tip":"先炒蛋，盛出"},{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","tip":"再炒番茄"},{"image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","tip":"倒回蛋，加盐"}],"doneLabel":"趁热吃"},"label":"冰箱有 4 个蛋"}"#,
            #"{"form":"3.3.3","background":"black","title":{"style":"big","text":"门口那棵树\n这一年"},"data":{"frames":[{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","tag":"4月","note":"4 月刚发芽"},{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","tag":"7月","note":"7 月最密的时候"},{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","tag":"10月","note":"10 月全黄了"},{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","tag":"1月","note":"1 月光秃秃的"}]},"label":"今天叶子落完了"}"#,
            #"{"form":"6.1.1","background":"white","title":{"style":"big","text":"苏轼"},"data":{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","facts":[{"label":"身份","value":"文学家","more":"唐宋八大家之一"},{"label":"生卒","value":"1037–1101","more":"活了 64 岁"},{"label":"代表作","value":"赤壁赋","more":"被贬黄州那年写的"}]},"label":"周一语文课讲他"}"#,
            #"{"form":"6.1.2","background":"white","title":{"style":"hidden"},"data":{"name":"巴奴毛肚火锅","rating":4.6,"facts":["人均 ¥128","800m"],"photo":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw","booking":{"time":"T18:00","people":4}},"label":"今晚 6 点还有位"}"#,
            #"{"form":"6.1.3","background":"black","title":{"style":"hidden"},"data":{"when":"周六 19:30","place":"梅赛德斯中心","seatLabel":"看台","seat":"B 区 12 排 8 座","code":"TKT-8842-1930","photo":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn"},"label":"今晚 6 点检票"}"#,
            #"{"form":"6.1.9","background":"white","title":{"style":"hidden"},"data":{"source":"央行官网","ago":"20 分钟前","headline":"央行宣布降准 0.25 个百分点","summary":"11 月 15 日生效，银行能多放出一笔钱贷款，对银行股算好消息。","photo":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn"},"label":"和你持有的招行有关"}"#,
            #"{"form":"6.1.11","background":"white","title":{"style":"big","text":"599","lead":"盯着的跑鞋，降到"},"data":{"price":{"amount":599,"currency":"CNY"},"subline":"原价 ¥899，这个月最低","image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","url":"https://item.jd.com/"}}"#,
            #"{"form":"6.1.12","background":"white","title":{"style":"hidden"},"data":{"name":"阿青","stars":5,"quote":"毛肚很脆，排了四十分钟，值。","photos":["media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw","media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw"],"avatar":"contact://aqing"},"label":"你收藏的那家火锅"}"#,
        ]
        for sample in samples {
            let env = try envelope(sample)
            #expect(env != nil, "\(sample.prefix(24)) 没读出来")
        }
    }

    @Test func photoRules() throws {
        // 拼团：已经进的人数不能到 size（满了就不是还差几人）。
        #expect(try envelope(#"{"form":"3.2.6","data":{"size":2,"joined":["a","b"],"terms":"两人成团"}}"#) == nil)
        #expect(CardForm.GroupBuy(size: 5, joined: ["a", "b", "c"], terms: "").missing == 2)
        // 左右滑的标题和别的样子一样在左上角；信封标题空着就不出。
        let swipe = try #require(try envelope(#"{"form":"3.3.1","title":{"style":"big","text":"挑一家"},"data":{"options":[{"image":"a.jpg","name":"一兰"},{"image":"b.jpg","name":"金龙"}]}}"#))
        guard case .more(.swipe(let parsed)) = swipe.form.body else { Issue.record("不是左右滑"); return }
        #expect(parsed.title == "挑一家")
        #expect(swipe.title == .words("挑一家"))
        // 二维码和入场码没有内容就不出卡（画不出码）。
        #expect(try envelope(#"{"form":"6.1.3","data":{"photo":"a.jpg","when":"周六","place":"x","seat":"1","code":""}}"#) == nil)
    }

    @Test func eighthBatchDecodes() throws {
        let samples = [
            #"{"form":"3.1.2","background":"white","title":{"style":"big","text":"平板支撑\n今天 3 组"},"data":{"seconds":5,"unit":"秒","rounds":3,"cue":"腰别塌","image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn"},"label":"昨天只做了 1 组"}"#,
            #"{"form":"3.4.1","background":"photo","title":{"style":"big","text":"脖子\n最酸"},"data":{"points":[{"x":57,"y":37,"name":"颈后"},{"x":83,"y":59,"name":"肩膀"}],"seconds":300,"cues":[{"at":300,"point":0,"text":"慢慢低头"},{"at":150,"point":1,"text":"耸耸肩"}],"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn"},"label":"坐了半天"}"#,
            #"{"form":"3.4.2","background":"white","title":{"style":"small","text":"新款跑鞋"},"data":{"details":[{"x":22,"y":30,"note":"鞋头加了网面"},{"x":62,"y":25,"note":"鞋带孔换了金属"},{"x":88,"y":80,"note":"后跟垫厚了"}],"image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw"},"label":"后跟垫厚了"}"#,
            #"{"form":"6.1.4","background":"white","title":{"style":"big","text":"两副耳机"},"data":{"highlight":1,"items":[{"image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","tag":"A","specs":["¥599","6 小时"],"why":"A 贵 100，音质好些"},{"image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","tag":"B","specs":["¥499","8 小时"],"why":"B 多撑 2 小时，还便宜"}]},"label":"B 多撑 2 小时"}"#,
            #"{"form":"6.1.5","background":"photo","title":{"style":"small","text":"这是什么鸟？"},"data":{"rightTitle":"对，是普通翠鸟","rightLabel":"你认出的第 13 种鸟","wrongHint":"再看看嘴和背上的颜色","photo":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","options":[{"text":"蜂虎","correct":false},{"text":"翠鸟","correct":true},{"text":"白头鹎","correct":false}]},"label":"周末河边拍的"}"#,
            #"{"form":"6.1.6","background":"black","title":{"style":"big","text":"这月读的\n前三"},"data":{"items":[{"image":"covers/s33828853.jpg","why":"第 1 名，三天读完"},{"image":"covers/s27814883.jpg","why":"第 2 名，读了两周"},{"image":"covers/p2886492021.jpg","why":"第 3 名，读到一半"}]},"label":"昨晚读完第一名"}"#,
            #"{"form":"6.1.7","background":"white","title":{"style":"big","text":"上海\n第一天"},"data":{"allDone":"今天的都走完了","stops":[{"time":"10:00","image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","text":"外滩","next":"10:00 去外滩","done":true},{"time":"12:30","image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw","text":"吃小笼","next":"12:30 该去吃小笼","done":false},{"time":"15:00","image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","text":"去迪士尼","next":"15:00 去迪士尼","done":false}]},"label":"12:30 该去吃小笼"}"#,
            #"{"form":"6.1.8","background":"white","title":{"style":"big","text":"两室\n78 平"},"data":{"highlight":0,"photo":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","pins":[{"x":22,"y":30,"text":"18㎡","more":"主卧 18 平，朝南"},{"x":64,"y":22,"text":"12㎡","more":"次卧 12 平，放得下书桌"},{"x":72,"y":66,"text":"9㎡","more":"厨房 9 平，能放双开门"}]},"label":"明天下午去看房"}"#,
            #"{"form":"6.1.15","background":"white","title":{"style":"hidden"},"data":{"name":"小林","ago":"2 小时前","text":"第一次骑完环岛，腿已经不是自己的了","photos":["media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw","media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw"],"postId":"p_8812","avatar":"contact://xiaolin"},"label":"他昨晚说要骑环岛"}"#,
            #"{"form":"6.1.16","background":"white","title":{"style":"big","text":"周三送到"},"data":{"item":"跑鞋 夏季透气款","detail":"¥599，1 件","status":"运输中，已到上海","image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","steps":[{"text":"11 月 5 日 已发货","where":"广州","done":true},{"text":"今天 08:12 到上海","where":"转运中心","done":true},{"text":"周三 派送","where":"预计","done":false}]},"label":"比平时快一天"}"#,
            #"{"form":"6.1.17","background":"white","title":{"style":"big","text":"3 分钟到"},"data":{"plate":"沪A D2817","vehicle":"白色 比亚迪汉","driver":"王师傅，4.9 分","image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw"},"label":"车停在小区北门"}"#,
            #"{"form":"6.4.1","background":"white","title":{"style":"big","text":"跑鞋\n降到 ¥699"},"data":{"series":[899,899,849,849,799,759,699],"doneLabel":"¥699 下单","image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","url":"https://item.jd.com/"},"label":"30 天最低"}"#,
            #"{"form":"6.6.1","background":"black","title":{"style":"hidden"},"data":{"position":"第 3 首","name":"跑步歌单","remaining":"还剩 9 首，约 34 分钟","progress":56,"cover":"covers/s33828853.jpg"},"label":"你在跑第 3 公里"}"#,
            #"{"form":"6.6.2","background":"white","title":{"style":"big","text":"这期在聊\n降息"},"data":{"speaking":1,"speakers":[{"avatar":"contact://zhou","name":"周主持","quote":"周主持：房贷会少一点"},{"avatar":"contact://lin","name":"林老师","quote":"林老师：这次降息主要是…"},{"avatar":"contact://wang","name":"王经理","quote":"王经理：存款利率也会降"}]},"label":"你订的财经节目"}"#,
            #"{"form":"6.6.3","background":"blue","title":{"style":"hidden"},"data":{"source":"请问地铁站在哪里？","target":"駅はどこですか？","reading":"eki wa doko desu ka","lang":"ja-JP"},"label":"你在东京"}"#,
            #"{"form":"5.1.1","background":"white","title":{"style":"small","text":"今天这个词"},"data":{"word":"ephemeral","subline":"/ɪˈfem(ə)rəl/ 短暂的","audio":{"url":"https://upload.wikimedia.org/wikipedia/commons/c/c8/Example.ogg","durationSec":2},"waveform":[10,26,42,92,100,74,46,17],"syllables":["e","e-phem","e-phem-er","e-phem-er-al"]},"label":"昨天读错了"}"#,
            #"{"form":"5.1.5","background":"white","title":{"style":"big","text":"妈妈\n发来一段"},"data":{"audio":{"url":"https://upload.wikimedia.org/wikipedia/commons/c/c8/Example.ogg","durationSec":42},"transcript":"周六回来吃饭吗，炖了你爱吃的排骨，你爸也在家","segments":[{"text":"周六回来吃饭吗","startSec":0},{"text":"炖了你爱吃的排骨","startSec":2},{"text":"你爸也在家","startSec":4}],"waveform":[25,80,60]},"label":"问你周六回不回家"}"#,
            #"{"form":"5.2.3","background":"blue","title":{"style":"hidden"},"data":{"lines":[{"text":"Excuse me, is this seat taken?","startSec":0},{"text":"No, go ahead.","startSec":2.1},{"text":"Thanks. Busy day, huh?","startSec":3.6}],"current":1,"audio":{"url":"https://upload.wikimedia.org/wikipedia/commons/c/c8/Example.ogg","durationSec":7}},"label":"明早口语课要演"}"#,
        ]
        for sample in samples {
            let env = try envelope(sample)
            #expect(env != nil, "\(sample.prefix(24)) 没读出来")
        }
    }

    @Test func mediaRules() throws {
        // 认图题恰好一个对的选项。
        #expect(try envelope(#"{"form":"6.1.5","data":{"photo":"a.jpg","options":[{"text":"a","correct":true},{"text":"b","correct":true}],"rightTitle":"x","rightLabel":"y","wrongHint":"z"}}"#) == nil)
        // 跟着做的提示：还剩多少秒时在哪一句。
        let spots = CardForm.Hotspots(image: "a", points: [.init(x: 0, y: 0, text: "a"), .init(x: 1, y: 1, text: "b")], seconds: 300,
                                      cues: [.init(at: 300, point: 0, text: "低头"), .init(at: 150, point: 1, text: "耸肩")])
        #expect(spots.cue(left: 200)?.point == 0)
        #expect(spots.cue(left: 100)?.point == 1)
        // 逐句同步按开始时间找当前那句。
        let karaoke = CardForm.Karaoke(lines: [.init(text: "a", start: 0), .init(text: "b", start: 2.1)], current: 0, audio: .init(url: "a", duration: 4))
        #expect(karaoke.line(at: 1) == 0)
        #expect(karaoke.line(at: 3) == 1)
        // 波形没给时起一个稳定的占位，同一段每次一样。
        #expect(Array<Double>.placeholderWave(count: 8, seed: 2) == Array<Double>.placeholderWave(count: 8, seed: 2))
    }

    @Test func ninthBatchDecodes() throws {
        let samples = [
            #"{"form":"3.5.1","background":"white","title":{"style":"big","text":"上海\n去过 4 处"},"data":{"area":{"lat":31.235,"lng":121.48,"zoom":13},"photos":[{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","place":{"lat":31.24,"lng":121.49},"note":"外滩，去年今天"},{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw","place":{"lat":31.222,"lng":121.458},"note":"第二天晚上的拉面"},{"image":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","place":{"lat":31.23,"lng":121.472},"note":"南京路买的耳机"},{"image":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","place":{"lat":31.215,"lng":121.488},"note":"老城厢走了一下午"}],"highlight":0},"label":"去年今天在外滩"}"#,
            #"{"form":"4.1.1","background":"blue","title":{"style":"big","text":"平板支撑\n腰别塌"},"data":{"media":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":3},"poster":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","followSeconds":30},"label":"昨天塌了两次"}"#,
            #"{"form":"4.1.3","background":"photo","title":{"style":"small","text":"主队领先"},"data":{"poster":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","score":"1:0","elapsed":63,"elapsedMax":90,"liveUrl":"https://www.huya.com/"},"label":"你押了主队赢"}"#,
            #"{"form":"4.2.1","background":"white","title":{"style":"big","text":"网课\n看到第 3 章"},"data":{"media":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":50},"poster":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","chapters":[{"name":"描述统计","start":0,"progress":100},{"name":"假设检验","start":10,"progress":100},{"name":"方差分析","start":20,"progress":45},{"name":"回归","start":30,"progress":0},{"name":"总复习","start":40,"progress":0}],"current":2},"label":"周二要交作业"}"#,
            #"{"form":"4.2.2","background":"black","title":{"style":"big","text":"昨晚\n5 个进球"},"data":{"clips":[{"media":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":5},"thumb":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","note":"第 12 分钟，头球"},{"media":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":5},"thumb":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","note":"第 38 分钟，远射"},{"media":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":5},"thumb":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw","note":"第 55 分钟，点球"},{"media":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":5},"thumb":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","note":"第 71 分钟，反击"},{"media":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":5},"thumb":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","note":"第 89 分钟，绝杀"}]},"label":"你睡着时踢的"}"#,
            #"{"form":"4.2.3","background":"black","title":{"style":"big","text":"繁花\n看到第 18 集"},"data":{"total":30,"current":18,"resumeUrl":"https://v.qq.com/","doneLabel":"第 18 集接着放"},"label":"上次停在一半"}"#,
            #"{"form":"4.3.1","background":"black","title":{"style":"big","text":"腰塌了"},"data":{"reference":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":5},"referencePoster":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","mine":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":5},"minePoster":"media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw","mark":[{"at":2,"text":"第 2 秒塌了"}]},"label":"昨晚拍的"}"#,
            #"{"form":"5.1.3","background":"photo","title":{"style":"big","text":"下半场\n主队领先"},"data":{"photo":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","scoreText":"2 : 1","liveText":"直播中","startedAt":"T08:00","maxMinutes":90,"streamUrl":"https://upload.wikimedia.org/wikipedia/commons/c/c8/Example.ogg"},"label":"你关注的申花"}"#,
            #"{"form":"5.1.4","background":"photo","title":{"style":"big","text":"雨声\n陪你睡着"},"data":{"sound":"rain","photo":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw","timerOptions":[45,60,15,30],"timerNote":"分钟后\n慢慢停"},"label":"昨晚 1 点才睡"}"#,
            #"{"form":"5.2.1","background":"white","title":{"style":"big","text":"5 公里\n配好 9 首"},"data":{"tracks":[{"title":"Run Boy Run","bpm":140,"level":24},{"title":"Lose Yourself","bpm":146,"level":36},{"title":"Stronger","bpm":152,"level":44},{"title":"Titanium","bpm":156,"level":52},{"title":"Pump It","bpm":160,"level":62},{"title":"Till I Collapse","bpm":164,"level":70},{"title":"Can't Hold Us","bpm":168,"level":80},{"title":"Eye of the Tiger","bpm":172,"level":90},{"title":"Thunderstruck","bpm":178,"level":100}],"phases":["热身","越跑越快","冲刺"],"playlistUrl":"music://"},"label":"今晚 7 点约跑"}"#,
            #"{"form":"5.2.2","background":"blue","title":{"style":"big","text":"人类简史\n听到第 7 章"},"data":{"chapterCount":20,"doneCount":6,"current":7,"currentProgress":50,"remainingSec":32400,"audio":{"url":"https://upload.wikimedia.org/wikipedia/commons/c/c8/Example.ogg","durationSec":2520}},"label":"上次听到一半"}"#,
            #"{"form":"5.3.1","background":"white","title":{"style":"big","text":"第二个音\n拖长了"},"data":{"reference":{"url":"https://upload.wikimedia.org/wikipedia/commons/c/c8/Example.ogg","durationSec":3},"referenceWave":[30,60,80,50,70,90,60,40,30,50,40,30,20,30,20,10,8,6],"userWave":[30,55,75,50,72,88,62,70,80,85,78,60,40,30,20,10,8,6],"mismatch":[7,11],"rowLabels":["标准","你"]},"label":"昨晚跟读的第 3 句"}"#,
            #"{"form":"6.3.1","background":"white","title":{"style":"big","text":"外卖\n还有 8 分钟"},"data":{"map":{"route":[[31.2304,121.4737],[31.233,121.476],[31.2345,121.48],[31.236,121.485]],"dest":[31.2372,121.488]},"moverPos":[31.233,121.476],"distanceText":"离你还有 1.1 公里","liveSource":"sofy://live/delivery/1"},"label":"骑手刚取到餐"}"#,
            #"{"form":"6.3.2","background":"white","title":{"style":"hidden"},"data":{"weekday":"周一","day":9,"event":"见投资人","timeRange":"15:00–16:00","map":{"route":[[31.2304,121.4737],[31.234,121.49],[31.238,121.5]],"dest":[31.24,121.502]},"place":"国金中心 2 楼"},"label":"下周一第一件事"}"#,
            #"{"form":"6.3.3","background":"photo","title":{"style":"big","lead":"走到上图东馆","text":"12"},"data":{"place":"上图东馆","map":{"dest":[31.207,121.553]},"modes":[{"mode":"walk","minutes":12,"route":[[31.2,121.545],[31.203,121.55],[31.207,121.553]]},{"mode":"bike","minutes":5,"route":[[31.2,121.545],[31.205,121.548],[31.207,121.553]]},{"mode":"taxi","minutes":4,"route":[[31.2,121.545],[31.201,121.552],[31.207,121.553]]}]},"label":"今天开到晚上 9 点"}"#,
            #"{"form":"6.3.4","background":"white","title":{"style":"hidden"},"data":{"route":[[31.23,121.47],[31.233,121.468],[31.236,121.472],[31.237,121.478],[31.235,121.483],[31.232,121.482],[31.23,121.477],[31.23,121.47]],"stats":[{"value":"5.2","unit":"公里"},{"value":"5′48″","unit":"配速"},{"value":"30:12","unit":"用时"}],"segments":[{"name":"第 1 公里","value":"6′02″"},{"name":"第 2 公里","value":"5′55″"},{"name":"第 3 公里","value":"5′47″"},{"name":"第 4 公里","value":"5′40″"},{"name":"第 5 公里","value":"5′31″"}]},"label":"比上周快了 12 秒"}"#,
            #"{"form":"6.5.1","background":"photo","title":{"style":"big","text":"最后一公里\n提速了"},"data":{"video":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":8},"poster":"media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn","points":[{"value":372,"text":"6′12″ /公里"},{"value":360,"text":"6′00″ /公里"},{"value":345,"text":"5′45″ /公里"},{"value":352,"text":"5′52″ /公里"},{"value":338,"text":"5′38″ /公里"},{"value":312,"text":"5′12″ /公里"}],"segmentName":"公里","start":5},"label":"今早跑的 5 公里"}"#,
            #"{"form":"6.5.2","background":"white","title":{"style":"big","text":"番茄炒蛋\n三步"},"data":{"steps":[{"video":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":5},"name":"打蛋","tip":"第 1 步，打散就行"},{"video":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":5},"name":"炒蛋","tip":"第 2 步，炒 40 秒"},{"video":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4","duration":5},"name":"下番茄","tip":"第 3 步，番茄出汁再下蛋"}],"highlight":0},"label":"冰箱里正好有番茄"}"#,
        ]
        for sample in samples {
            let env = try envelope(sample)
            #expect(env != nil, "\(sample.prefix(24)) 没读出来")
        }
    }

    @Test func liveAndMapRules() throws {
        // 带章节的长视频：上次看到的地方 = 当前章开始 + 看过的那部分；按秒找章。
        let course = CardForm.Course(media: .init(url: "a", duration: 50), poster: "p",
                                     chapters: [.init(name: "a", start: 0, progress: 1), .init(name: "b", start: 10, progress: 0.5), .init(name: "c", start: 30, progress: 0)],
                                     current: 1, lead: "网课")
        #expect(course.resume == 20)
        #expect(course.chapter(at: 35) == 2)
        #expect(course.end(2) == 50)
        // 直播的分钟按真实时间走，到 maxMinutes 封顶。
        let start = Date(timeIntervalSince1970: 0)
        let live = CardForm.LiveAudio(photo: "p", scoreText: "1:0", startedAt: start, maxMinutes: 90, stream: "s")
        #expect(live.minute(at: start.addingTimeInterval(66 * 60)) == 67)
        #expect(live.minute(at: start.addingTimeInterval(200 * 60)) == 90)
        // 坐标两种写法：[lat, lng] 和 {lat, lng}。
        #expect(CardFormEnvelope.pair(.array([.number(31.2), .number(121.4)])) == .init(lat: 31.2, lng: 121.4))
        #expect(CardFormEnvelope.route(.array([.array([.number(1), .number(2)]), .object(["lat": .number(3), "lng": .number(4)])])).count == 2)
        // 剧集当前集超出总集数、章节选错下标、差的那段超界：不出信封或收回界内。
        #expect(try envelope(#"{"form":"4.2.3","data":{"total":10,"current":12,"resumeUrl":"https://a"}}"#) == nil)
        guard case .more(.pronounce(let pronounce))? = try envelope(#"{"form":"5.3.1","data":{"reference":{"url":"a"},"userWave":[1,2,3,4,5],"mismatch":[3,99]}}"#)?.form.body else {
            Issue.record("两段对比没读出来"); return
        }
        #expect(pronounce.mismatch == 3...4)
        #expect(pronounce.referenceWave.count == 5)
        // 位置卡认不出的出行方式丢掉，一个都没有就不出卡。
        #expect(try envelope(#"{"form":"6.3.3","data":{"place":"a","map":{"dest":[1,2]},"modes":[{"mode":"fly","minutes":3}]}}"#) == nil)
        // 直播的局面就是左上角的大标题（老信封写的小标题照大标题读）。
        let match = try envelope(#"{"form":"4.1.3","title":{"style":"small","text":"主队领先"},"data":{"poster":"p","score":"1:0","liveUrl":"https://a"}}"#)
        guard case .more(.liveMatch(let parsed))? = match?.form.body else { Issue.record("直播没读出来"); return }
        #expect(parsed.headline == "主队领先")
        #expect(match?.title == .words("主队领先"))
    }

    @Test func handoffsNeedALink() throws {
        // 通知、转账、链接预览：没有交出去的链接就不出这张卡（不放一个点了没反应的按钮）。
        #expect(try envelope(#"{"form":"2.1.10","data":{"appName":"KEEP","time":"现在","headline":"该跑步了"}}"#) == nil)
        #expect(try envelope(#"{"form":"2.1.11","data":{"heading":"妈妈转给你","amount":520,"appName":"微信"}}"#) == nil)
        #expect(try envelope(#"{"form":"6.1.13","data":{"headline":"标题","site":"a.com"}}"#) == nil)
    }

    @Test func theMailDraftRidesInAMailtoBody() {
        let link = CardFormEnvelope.mailLink("mailto:hr@example.com?subject=Re", draft: "收到，谢谢")
        #expect(URLComponents(string: link)?.queryItems?.first { $0.name == "body" }?.value == "收到，谢谢")
        // 别的邮件链接带不了草稿，原样交出去。
        #expect(CardFormEnvelope.mailLink("message://%3Cid%3E", draft: "收到") == "message://%3Cid%3E")
    }

    @Test func formulaAndBalanceRules() throws {
        let formula = CardForm.Formula(resultLabel: "年数", constant: 72, variableLabel: "年化 %", variableName: "年化", resultUnit: "年", values: [6, 8])
        #expect(formula.result(6) == 12)
        #expect(formula.result(8) == 9)
        // 变量里有 0 就算不出来：不出信封。
        #expect(try envelope(#"{"form":"2.1.7","data":{"resultLabel":"年数","constant":72,"variableLabel":"年化","variableName":"年化","resultUnit":"年","values":[6,0]}}"#) == nil)
        let card = CardForm.StoredCard(cardName: "交通卡", maskedNumber: "1", balance: .init(value: 4.2), lowThreshold: .init(value: 10), appName: "钱包",
                                       handoff: .init(kind: .open, text: "", url: "shoebox://"))
        #expect(card.isLow)
    }
}
