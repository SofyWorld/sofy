import Foundation

/// 软泥物件的模板：调好的物件做成带参数的半成品。模型写一行 `@模板 参数=值`，
/// 后面可以再加几行改动；比例、融合度、零件的摆法都是调好的，模型只决定"是哪一类、什么颜色、哪几样特征"。
/// 先套模板、再改、最后才从零写，和卡片的三层是同一个思路。
enum GoopTemplates {
    /// 展开一行 `@名字 键=值 …`；不认识的模板返回 nil，这一行按普通行处理（会被跳过）。
    static func expand(_ line: String) -> String? {
        let words = line.split(separator: " ").map(String.init)
        guard let head = words.first, head.hasPrefix("@") else { return nil }
        var options: [String: String] = [:]
        for word in words.dropFirst() {
            let pair = word.split(separator: "=", maxSplits: 1).map(String.init)
            if pair.count == 2 { options[pair[0]] = pair[1] }
        }
        let o = Options(values: options)
        return switch String(head.dropFirst()) {
        case "animal": animal(o)
        case "vehicle": vehicle(o)
        case "container": container(o)
        case "stick": stick(o)
        case "box": box(o)
        case "slab": slab(o)
        case "stack": stack(o)
        case "plant": plant(o)
        case "person": person(o)
        case "device": device(o)
        default: nil
        }
    }

    struct Options {
        let values: [String: String]
        func color(_ key: String, _ fallback: String) -> String {
            guard let value = values[key], GoopPart.Paint(rawValue: value) != nil else { return fallback }
            return value
        }
        func pick(_ key: String, _ fallback: String) -> String { values[key] ?? fallback }
        func on(_ key: String, _ fallback: Bool) -> Bool {
            guard let value = values[key] else { return fallback }
            return value == "yes" || value == "true"
        }
    }

    /// 动物：大脑袋、耳朵、白嘴套、黑豆眼，可选一个小身子。
    /// color 毛色；ears=pointy|round|floppy|long；earcolor；snout 嘴套色；nose 鼻子色；body=yes 带身子。
    static func animal(_ o: Options) -> String {
        let color = o.color("color", "yellow"), ear = o.color("earcolor", color)
        let snout = o.color("snout", "cream"), nose = o.color("nose", "ink")
        var lines = ["blob 1.4 1.15 1.1 \(color)"]
        switch o.pick("ears", "pointy") {
        case "round":
            lines += ["blob 0.5 0.5 0.32 at -0.5 0.5 0.02 \(ear) melt 0.1", "blob 0.5 0.5 0.32 at 0.5 0.5 0.02 \(ear) melt 0.1",
                      "blob 0.26 0.26 0.1 at -0.5 0.5 0.15 \(snout) melt 0.02", "blob 0.26 0.26 0.1 at 0.5 0.5 0.15 \(snout) melt 0.02"]
        case "floppy":
            lines += ["blob 0.42 0.74 0.3 at -0.66 0.02 0.04 turn 0 0 12 \(ear) melt 0.08", "blob 0.42 0.74 0.3 at 0.66 0.02 0.04 turn 0 0 -12 \(ear) melt 0.08"]
        case "long":
            lines += ["capsule 0.34 1.0 at -0.26 0.95 0 turn 0 0 8 \(ear) melt 0.1", "capsule 0.34 1.0 at 0.26 0.95 0 turn 0 0 -8 \(ear) melt 0.1",
                      "capsule 0.16 0.66 at -0.27 0.98 0.12 turn 0 0 8 \(snout) melt 0.02", "capsule 0.16 0.66 at 0.27 0.98 0.12 turn 0 0 -8 \(snout) melt 0.02"]
        default:
            lines += ["cone 0.42 0.04 0.5 round 0.06 at -0.42 0.55 0 turn 0 0 18 \(ear) melt 0.08", "cone 0.42 0.04 0.5 round 0.06 at 0.42 0.55 0 turn 0 0 -18 \(ear) melt 0.08"]
        }
        lines += ["blob 0.62 0.38 0.3 at 0 -0.16 0.44 \(snout) melt 0.06",
                  "blob 0.13 0.16 0.08 at -0.27 0.1 0.5 ink melt 0.01", "blob 0.13 0.16 0.08 at 0.27 0.1 0.5 ink melt 0.01",
                  "blob 0.16 0.11 0.09 at 0 -0.06 0.6 \(nose) melt 0.01"]
        if o.on("body", false) {
            lines += ["blob 1.0 0.78 0.85 at 0 -0.86 -0.05 \(color) melt 0.14",
                      "blob 0.32 0.24 0.26 at -0.32 -1.1 0.32 \(color) melt 0.08", "blob 0.32 0.24 0.26 at 0.32 -1.1 0.32 \(color) melt 0.08"]
        }
        return lines.joined(separator: "\n")
    }

    /// 车：圆鼓鼓的车身、小车顶、一圈窗、四个大轮子。color；kind=car|bus|truck；windows 窗色；wheels 轮子色。
    static func vehicle(_ o: Options) -> String {
        let color = o.color("color", "blue"), windows = o.color("windows", "cream"), wheels = o.color("wheels", "ink")
        let view = "view 42 -14"
        func wheelLines(_ xs: [Float]) -> [String] {
            xs.flatMap { x in [-0.46, 0.46].map { z in "cylinder 0.5 0.24 round 0.09 \(wheels) at \(x) -0.4 \(z) turn 90 0 0 melt 0.02" } }
        }
        switch o.pick("kind", "car") {
        case "bus":
            return ([view, "box 2.1 1.25 1.06 round 0.38 \(color) at 0 0.12 0",
                     "box 1.72 0.42 1.1 round 0.18 \(windows) at -0.06 0.34 0 melt 0.0",
                     "box 0.12 0.5 0.8 round 0.06 \(windows) at 1.04 0.3 0 melt 0.0",
                     "blob 0.18 0.14 0.12 at 1.04 -0.22 0.32 yellow melt 0.01"] + wheelLines([-0.62, 0.62])).joined(separator: "\n")
        case "truck":
            return ([view, "box 1.3 1.0 1.0 round 0.26 \(o.color("cargo", "cream")) at -0.45 0.12 0",
                     "box 0.9 0.8 0.96 round 0.28 \(color) at 0.7 0.02 0 melt 0.06",
                     "box 0.5 0.34 0.98 round 0.12 \(windows) at 0.82 0.18 0 melt 0.0",
                     "blob 0.16 0.12 0.1 at 1.14 -0.12 0.3 yellow melt 0.01"] + wheelLines([-0.6, 0.7])).joined(separator: "\n")
        default:
            return ([view, "box 1.9 0.62 1.0 round 0.28 \(color) at 0 -0.05 0",
                     "box 1.1 0.6 0.92 round 0.26 \(color) at -0.1 0.42 0 melt 0.12",
                     "box 0.9 0.38 0.94 round 0.14 \(windows) at -0.1 0.45 0 melt 0.0",
                     "blob 0.16 0.12 0.1 at 0.92 0.0 0.3 yellow melt 0.01"] + wheelLines([-0.6, 0.6])).joined(separator: "\n")
        }
    }

    /// 容器：杯、马克杯、碗、花盆。color 器身；kind=cup|mug|bowl|pot；band 杯沿那圈色；fill=coffee|soup|plant|none；saucer=yes。
    static func container(_ o: Options) -> String {
        let color = o.color("color", "cream"), band = o.color("band", "blue")
        let fill: String? = switch o.pick("fill", "coffee") {
        case "coffee": "brown"
        case "soup": "yellow"
        case "none": nil
        default: o.pick("fill", "") == "plant" ? "green" : o.color("fill", "brown")
        }
        var lines: [String] = []
        switch o.pick("kind", "cup") {
        case "mug":
            lines = ["cylinder 1.05 1.1 round 0.2 \(color)", "cylinder 0.85 1.1 round 0.1 \(color) at 0 0.16 0 carve 0.03",
                     "ring 1.03 0.1 at 0 0.3 0 \(band) melt 0", "ring 0.62 0.2 at 0.6 0 0 turn 90 0 0 \(color) melt 0.06"]
            if let fill { lines.append("cylinder 0.88 0.04 \(fill) at 0 0.42 0 melt 0") }
        case "bowl":
            lines = ["blob 1.8 1.0 1.8 \(color)", "blob 1.55 0.86 1.55 at 0 0.16 0 \(color) carve 0.04",
                     "box 2.2 0.8 2.2 at 0 0.62 0 \(color) carve 0.03", "ring 1.72 0.1 at 0 0.08 0 \(band) melt 0",
                     "cylinder 0.8 0.2 round 0.06 \(color) at 0 -0.5 0 melt 0.08"]
            if let fill { lines.append("cylinder 1.5 0.06 \(fill) at 0 0.14 0 melt 0.02") }
        case "pot":
            lines = ["cone 0.9 1.15 0.85 round 0.08 \(o.color("color", "red")) at 0 -0.55 0",
                     "ring 1.15 0.16 at 0 -0.15 0 \(o.color("color", "red")) melt 0.04", "cylinder 1.0 0.08 brown at 0 -0.17 0 melt 0.01"]
            if o.pick("fill", "plant") == "plant" {
                lines += ["blob 0.5 0.9 0.5 at 0 0.38 0 green melt 0.06", "blob 0.46 0.7 0.4 at -0.32 0.22 0 turn 0 0 30 green melt 0.08",
                          "blob 0.46 0.7 0.4 at 0.32 0.22 0 turn 0 0 -30 green melt 0.08"]
            }
        default:
            lines = ["cylinder 1.0 0.78 round 0.2 \(color) at 0 0.06 0", "cylinder 0.8 0.78 round 0.1 \(color) at 0 0.2 0 carve 0.03",
                     "ring 0.98 0.09 at 0 0.2 0 \(band) melt 0", "ring 0.36 0.12 at 0.54 0.08 0 turn 90 0 0 \(color) melt 0.05"]
            if let fill { lines.append("cylinder 0.84 0.03 \(fill) at 0 0.28 0 melt 0") }
            if o.on("saucer", true) {
                lines += ["cylinder 1.65 0.09 round 0.04 \(color) at 0 -0.34 0 melt 0.06", "ring 1.5 0.1 at 0 -0.31 0 \(band) melt 0.01"]
            }
        }
        return lines.joined(separator: "\n")
    }

    /// 顶上一团、底下一根杆：伞、蘑菇、棒棒糖、树、话筒。
    /// top=canopy|dome|ball|cone；color 顶的颜色；stick 杆的颜色；hook=yes 杆底弯钩；dots 斑点色。
    static func stick(_ o: Options) -> String {
        let color = o.color("color", "red"), pole = o.color("stick", "cream")
        var lines: [String]
        switch o.pick("top", "dome") {
        case "canopy":
            lines = ["blob 1.9 0.8 1.9 at 0 0.5 0 \(color)", "blob 1.7 0.6 1.7 at 0 0.24 0 \(color) carve 0.05",
                     "cone 0.22 0.06 0.3 round 0.05 at 0 0.98 0 \(pole) melt 0.06",
                     "capsule 0.24 1.5 at 0 -0.15 0 \(pole) melt 0.06"]
        case "ball":
            lines = ["blob 1.2 1.2 1.2 at 0 0.55 0 \(color)", "capsule 0.26 1.3 at 0 -0.45 0 \(pole) melt 0.06"]
        case "cone":
            lines = ["cone 1.4 0.1 1.5 round 0.12 at 0 0.5 0 \(color)", "capsule 0.3 0.9 at 0 -0.55 0 \(pole) melt 0.06"]
        default:
            lines = ["capsule 0.46 1.0 \(pole) at 0 -0.3 0", "blob 1.5 0.86 1.5 at 0 0.25 0 \(color) melt 0.1"]
        }
        if o.on("hook", false) {
            lines.append("arc 0.56 0.24 180 at 0.28 -0.9 0 turn 0 0 180 \(pole) melt 0.06")
        }
        if let dots = o.values["dots"], GoopPart.Paint(rawValue: dots) != nil {
            lines += ["blob 0.24 0.12 0.24 at -0.3 0.56 0.3 turn 30 0 20 \(dots) melt 0.03",
                      "blob 0.2 0.1 0.2 at 0.32 0.53 0.32 turn 30 0 -20 \(dots) melt 0.03",
                      "blob 0.18 0.1 0.18 at 0.05 0.67 -0.05 \(dots) melt 0.03"]
        }
        return lines.joined(separator: "\n")
    }

    /// 方盒子：礼物、快递、蛋糕。color；ribbon 带子色（none 不要）；bow=yes 顶上蝴蝶结。
    static func box(_ o: Options) -> String {
        let color = o.color("color", "red")
        var lines = ["box 1.3 1.06 1.3 round 0.17 \(color)"]
        if o.pick("ribbon", "yellow") != "none" {
            let ribbon = o.color("ribbon", "yellow")
            lines += ["box 1.34 1.09 0.26 round 0.06 \(ribbon) melt 0.01", "box 0.26 1.09 1.34 round 0.06 \(ribbon) melt 0.01"]
            if o.on("bow", true) {
                lines += ["ring 0.5 0.2 at -0.25 0.7 0 turn 90 0 30 \(ribbon) melt 0.04", "ring 0.5 0.2 at 0.25 0.7 0 turn 90 0 -30 \(ribbon) melt 0.04",
                          "blob 0.3 0.24 0.3 at 0 0.6 0 \(ribbon) melt 0.05"]
            }
        }
        return lines.joined(separator: "\n")
    }

    /// 扁的东西，斜着立起来：摊开的书、手机、卡片、画框。kind=book|phone|card|frame；color 外壳；face 正面的颜色。
    static func slab(_ o: Options) -> String {
        switch o.pick("kind", "book") {
        case "phone":
            let shell = o.color("color", "ink"), face = o.color("face", "blue")
            return ["pose 12 -10 0", "box 1.0 1.8 0.26 round 0.2 \(shell)", "box 0.84 1.52 0.06 round 0.12 \(face) at 0 0.04 0.12 melt 0",
                    "capsule 0.12 0.3 at 0 0.8 0.13 turn 0 0 90 ink melt 0"].joined(separator: "\n")
        case "card", "frame":
            let shell = o.color("color", "yellow"), face = o.color("face", "cream")
            return ["pose 10 -12 0", "box 1.7 1.3 0.24 round 0.14 \(shell)", "box 1.36 0.96 0.08 round 0.08 \(face) at 0 0 0.11 melt 0",
                    "blob 0.36 0.3 0.06 at -0.25 0.08 0.15 \(o.color("accent", "red")) melt 0.01"].joined(separator: "\n")
        default:
            let cover = o.color("color", "blue"), pages = o.color("face", "cream")
            return ["pose 42 0 0",
                    "box 1.1 0.12 1.5 round 0.05 \(cover) at -0.55 -0.1 0 turn 0 0 -8",
                    "box 1.1 0.12 1.5 round 0.05 \(cover) at 0.55 -0.1 0 turn 0 0 8 melt 0.06",
                    "box 1.0 0.3 1.38 round 0.14 \(pages) at -0.5 0.08 0 turn 0 0 -8 melt 0.03",
                    "box 1.0 0.3 1.38 round 0.14 \(pages) at 0.5 0.08 0 turn 0 0 8 melt 0.03",
                    "capsule 0.18 1.4 at 0 0.2 0 turn 90 0 0 \(pages) carve 0.05",
                    "box 0.16 0.05 0.6 at 0.08 0.2 0.85 turn 0 0 4 \(o.color("accent", "red")) melt 0.02"].joined(separator: "\n")
        }
    }

    /// 一层层叠起来的吃的：汉堡、蛋糕、三明治、马卡龙。layers 从上到下的颜色，用逗号隔开；
    /// shape=bun 顶上是圆面包、cake 平顶带一圈奶油；candle=yes 插一根蜡烛（蛋糕）。
    static func stack(_ o: Options) -> String {
        let colors = o.pick("layers", "yellow,green,brown,yellow").split(separator: ",").map(String.init)
            .map { GoopPart.Paint(rawValue: $0) != nil ? $0 : "cream" }
        guard !colors.isEmpty else { return "" }
        let cake = o.pick("shape", "bun") == "cake"
        var lines: [String] = []
        var y: Float = -0.7
        for (index, color) in colors.enumerated().reversed() {
            let top = index == 0, bottom = index == colors.count - 1
            if cake {
                let h: Float = top ? 0.3 : 0.5
                lines.append("cylinder 1.6 \(h) round 0.12 \(color) at 0 \(y + h / 2) 0 melt 0.04")
                y += h
            } else if top {
                lines.append("blob 1.6 0.9 1.6 at 0 \(y + 0.08) 0 \(color) melt 0.06")
                y += 0.45
            } else if bottom {
                lines.append("cylinder 1.5 0.4 round 0.18 \(color) at 0 \(y + 0.2) 0")
                y += 0.4
            } else {
                lines.append("cylinder \(index % 2 == 0 ? 1.66 : 1.58) 0.24 round 0.1 \(color) at 0 \(y + 0.12) 0 melt 0.03")
                y += 0.24
            }
        }
        if cake {
            lines.append("ring 1.56 0.2 at 0 \(y - 0.02) 0 \(o.color("cream", "white")) melt 0.04")
            if o.on("candle", true) {
                lines += ["capsule 0.24 0.6 at 0 \(y + 0.3) 0 \(o.color("candle", "blue")) melt 0.04",
                          "blob 0.22 0.32 0.22 at 0 \(y + 0.72) 0 yellow melt 0.02"]
            }
        }
        return lines.joined(separator: "\n")
    }

    /// 盆栽：花盆加一株。kind=cactus|leafy|flower；pot 花盆色；color 植物色；petal 花瓣色。
    static func plant(_ o: Options) -> String {
        let pot = o.color("pot", "red"), green = o.color("color", "green")
        var lines = ["cone 0.95 1.15 0.8 round 0.1 \(pot) at 0 -0.62 0", "ring 1.16 0.18 at 0 -0.22 0 \(pot) melt 0.04",
                     "cylinder 1.0 0.08 brown at 0 -0.24 0 melt 0.01"]
        switch o.pick("kind", "leafy") {
        case "cactus":
            lines += ["capsule 0.6 1.3 \(green) at 0 0.3 0 melt 0.04", "capsule 0.32 0.62 \(green) at -0.44 0.42 0 melt 0.08",
                      "capsule 0.32 0.42 \(green) at -0.3 0.22 0 turn 0 0 90 melt 0.08", "capsule 0.32 0.52 \(green) at 0.42 0.56 0 melt 0.08",
                      "capsule 0.32 0.38 \(green) at 0.3 0.38 0 turn 0 0 90 melt 0.08"]
        case "flower":
            let petal = o.color("petal", "yellow")
            lines += ["capsule 0.26 1.0 \(green) at 0 0.15 0 melt 0.06", "blob 0.6 0.3 0.24 \(green) at 0.3 0.05 0 turn 0 0 30 melt 0.08"]
            for k in 0..<5 {
                let a = Float(k) * 2 * .pi / 5
                lines.append("blob 0.52 0.52 0.22 \(petal) at \(cos(a) * 0.34) \(0.8 + sin(a) * 0.34) 0 melt 0.06")
            }
            lines.append("blob 0.42 0.42 0.3 \(o.color("center", "red")) at 0 0.8 0.08 melt 0.04")
        default:
            lines += ["blob 0.56 1.0 0.5 at 0 0.42 0 \(green) melt 0.06", "blob 0.5 0.8 0.42 at -0.36 0.26 0 turn 0 0 34 \(green) melt 0.08",
                      "blob 0.5 0.8 0.42 at 0.36 0.26 0 turn 0 0 -34 \(green) melt 0.08"]
        }
        return lines.joined(separator: "\n")
    }

    /// 人：大头、头发、豆眼、小身子。hair=short|bun|long；haircolor；skin；shirt 衣服色。
    static func person(_ o: Options) -> String {
        let skin = o.color("skin", "cream"), hair = o.color("haircolor", "ink"), shirt = o.color("shirt", "blue")
        var lines = ["blob 1.1 1.1 1.0 \(skin) at 0 0.35 0",
                     "blob 1.18 0.7 1.08 at 0 0.62 -0.06 \(hair) melt 0.05",
                     "blob 0.12 0.15 0.08 at -0.22 0.32 0.47 ink melt 0.01", "blob 0.12 0.15 0.08 at 0.22 0.32 0.47 ink melt 0.01",
                     "blob 0.22 0.12 0.06 at -0.32 0.16 0.44 red melt 0.01", "blob 0.22 0.12 0.06 at 0.32 0.16 0.44 red melt 0.01",
                     "blob 1.1 0.9 0.8 at 0 -0.55 0 \(shirt) melt 0.1"]
        switch o.pick("hair", "short") {
        case "bun": lines.append("blob 0.5 0.46 0.5 at 0 1.08 -0.1 \(hair) melt 0.08")
        case "long": lines.append("blob 1.2 1.0 0.6 at 0 0.2 -0.32 \(hair) melt 0.08")
        default: break
        }
        return lines.joined(separator: "\n")
    }

    /// 电子产品和小家电：kind=laptop|camera|lamp|speaker；color 机身；face 屏幕或镜头色。
    static func device(_ o: Options) -> String {
        let color = o.color("color", "ink"), face = o.color("face", "blue")
        switch o.pick("kind", "laptop") {
        case "camera":
            return ["box 1.6 1.05 0.7 round 0.26 \(o.color("color", "cream"))", "box 1.62 0.36 0.72 round 0.12 \(o.color("trim", "blue")) at 0 -0.08 0 melt 0.02",
                    "cylinder 0.78 0.36 round 0.12 ink at 0.05 -0.05 0.4 turn 90 0 0 melt 0.04",
                    "cylinder 0.5 0.1 round 0.04 \(face) at 0.05 -0.05 0.58 turn 90 0 0 melt 0.0",
                    "box 0.4 0.22 0.4 round 0.1 \(o.color("color", "cream")) at -0.42 0.6 0 melt 0.06",
                    "cylinder 0.26 0.14 round 0.05 red at 0.5 0.58 0 melt 0.03"].joined(separator: "\n")
        case "lamp":
            return ["cylinder 1.1 0.24 round 0.1 \(color) at 0 -0.9 0", "capsule 0.26 1.2 \(color) at 0 -0.25 0 melt 0.1",
                    "cone 1.3 0.62 0.8 round 0.12 \(o.color("face", "yellow")) at 0 0.55 0 melt 0.08"].joined(separator: "\n")
        case "speaker":
            return ["box 1.1 1.6 0.9 round 0.3 \(color)", "cylinder 0.7 0.12 round 0.05 \(face) at 0 -0.25 0.45 turn 90 0 0 melt 0.02",
                    "cylinder 0.36 0.12 round 0.05 \(face) at 0 0.45 0.45 turn 90 0 0 melt 0.02"].joined(separator: "\n")
        default:
            return ["pose 0 -20 0", "box 1.9 0.16 1.3 round 0.08 \(o.color("color", "white")) at 0 -0.6 0.1",
                    "box 1.9 1.25 0.14 round 0.1 \(o.color("color", "white")) at 0 0.0 -0.52 turn -12 0 0 melt 0.06",
                    "box 1.66 1.02 0.06 round 0.06 \(face) at 0 0.02 -0.44 turn -12 0 0 melt 0",
                    "box 1.4 0.04 0.6 round 0.02 ink at 0 -0.52 0.15 melt 0"].joined(separator: "\n")
        }
    }
}
