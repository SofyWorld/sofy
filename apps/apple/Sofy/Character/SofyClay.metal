#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>
using namespace metal;

// 扁平 Sofy 上面的一层光影：不建 3D 模型，把画好的扁平画面糊开当成高度，
// 从高度的坡度算出每一点朝哪，再按 Goop.metal 那套黏土上色：三色色阶、左上主光、右后方轮廓光、极细的颗粒。
// 形状、眼睛、尾巴、帽子、衣服画成什么样，光影就跟着长成什么样，换装和新角色不用另做。
// 同一天加强过一次，往黏土 A（光线追踪的静止图）靠：更鼓、暗面更深、亮面偏奶油、左上一片缎面光、凸棱提亮、颗粒更明显。
//
// 画布竖着分三截（见 SofyClay.swift 的 SofyClayFrame）：第一截是扁平的画（眼睛镂空），第二截是给光影用的几张图，
// 红色是整个身形糊得很开，绿色是眼睛糊一点点，蓝色是眼睛本身；第三截红色是身形糊得更开，给身体中间一个大隆起。
// 这里只给第一截上色，其余返回透明。
// 坐标都换算成 SofyRig 的单位（身体宽约 144），这样顶栏的小胶囊和大图的光影一个样。

static float3 clayLinear(float3 c) { return pow(max(c, 0.0), 2.2); }

static float clayHash(float2 p) { return fract(sin(dot(p, float2(12.9898, 78.233))) * 43758.5453); }

/// 高度：身体糊开后开个根号（边上圆滚滚地落下去），再叠一个糊得更开的大隆起（中间也有起伏），眼睛再鼓一点点。
/// p 是第二截里的位置，dome 是第二截到第三截的距离。
static float clayHeight(SwiftUI::Layer layer, float2 p, float2 dome) {
    half4 m = layer.sample(p);
    float wide = float(layer.sample(p + dome).r);
    return sqrt(clamp(float(m.r), 0.0, 1.0)) * 0.6 + smoothstep(0.0, 0.9, wide) * 0.26 + smoothstep(0.0, 1.0, float(m.g)) * 0.14;
}

/// 每个颜色的三色色阶（sRGB）：亮面往暖奶油色提，暗面压暗并且更饱和、更暖。
/// 墨色 #111114 落在约 #212124 / #5A5754 / #070709 上；浅色的东西暗面压得少，不发灰。
struct ClayRamp { float3 base; float3 light; float3 deep; };

static ClayRamp clayRamp(float3 drawn) {
    const float3 cream = float3(1.0, 0.97, 0.92);
    float luma = dot(drawn, float3(0.299, 0.587, 0.114));
    ClayRamp ramp;
    ramp.base = drawn + (cream - drawn) * 0.07 * (1.0 - luma);
    ramp.light = ramp.base + (cream - ramp.base) * 0.26;
    float3 deep = ramp.base * mix(0.22, 0.74, smoothstep(0.1, 0.95, luma));
    float gray = dot(deep, float3(0.299, 0.587, 0.114));
    ramp.deep = clamp(mix(float3(gray), deep, 1.2) * float3(1.0, 0.985, 0.955), 0.0, 1.0);
    return ramp;
}

/// canvas：整块画布的大小（三截，每截之间隔 gap）；box：取景框的宽高（SofyRig 单位）；darkEyes：身体是浅色时眼睛用墨色珠子。
[[ stitchable ]] half4 sofyClay(float2 position, SwiftUI::Layer layer, float2 canvas, float2 box, float darkEyes, float gap) {
    float2 size = float2(canvas.x, (canvas.y - gap * 2.0) / 3.0);
    if (position.y >= size.y || position.y < 0.0) return half4(0);
    float2 below = float2(0, size.y + gap);

    half4 drawn = layer.sample(position);
    half4 maps = layer.sample(position + below);
    float bodyAlpha = float(drawn.a);
    float eyeAlpha = float(maps.b);
    float alpha = eyeAlpha + bodyAlpha * (1.0 - eyeAlpha);
    if (alpha < 0.003) return half4(0);

    // 一个单位多少点。求坡度的步长取 1.6 个单位（太小时至少一个点）：糊开的图精度有限，步长太短会把误差放大成一圈圈波纹。
    float unit = min(size.x / box.x, size.y / box.y);
    float step = max(1.6 * unit, 1.0);
    float2 at = position + below;
    float hc = clayHeight(layer, at, below);
    float hr = clayHeight(layer, at + float2(step, 0), below), hl = clayHeight(layer, at - float2(step, 0), below);
    float hd = clayHeight(layer, at + float2(0, step), below), hu = clayHeight(layer, at - float2(0, step), below);
    // 换算到每单位的坡度；屏幕 y 朝下，法线的 y 朝上。顶栏那么小的时候再鼓一点，不然几个像素看不出起伏。
    float strength = mix(110.0, 80.0, smoothstep(0.25, 1.0, unit));
    float slope = strength * unit / (2.0 * step);
    float3 n = normalize(float3(-(hr - hl) * slope, (hd - hu) * slope, 1.0));
    // 曲率（高度的拉普拉斯，按单位换算）：凸起的棱是负数。
    float curve = (hr + hl + hd + hu - 4.0 * hc) / (step * step) * unit * unit;

    float blurredBody = float(maps.r), blurredEye = float(maps.g);
    const float3 key = normalize(float3(-0.6, 0.85, 0.5));
    const float3 rimDir = normalize(float3(0.75, 0.35, -0.55));
    float lit = clamp((dot(n, key) + 0.2) / 1.2, 0.0, 1.0);
    lit *= mix(0.4, 1.0, smoothstep(0.1, 0.8, blurredBody)); // 边缘转过去背光
    // 眼睛四周压下去一圈：靠眼睛的那一侧最深，往外慢慢回来。
    float crease = smoothstep(0.02, 0.5, blurredEye) * (1.0 - smoothstep(0.0, 0.6, eyeAlpha));
    lit *= 1.0 - 0.32 * crease;

    ClayRamp body = clayRamp(bodyAlpha > 0.0 ? float3(drawn.rgb) / bodyAlpha : float3(0));
    ClayRamp eye;
    if (darkEyes > 0.5) {
        eye.base = float3(0.137, 0.137, 0.149); eye.light = float3(0.32, 0.31, 0.30); eye.deep = float3(0.035, 0.035, 0.045);
    } else {
        eye.base = float3(0.953, 0.937, 0.906); eye.light = float3(1.0); eye.deep = float3(0.70, 0.67, 0.62);
    }
    float eyeShare = alpha > 0.0 ? eyeAlpha / alpha : 0.0;
    float3 base = clayLinear(mix(body.base, eye.base, eyeShare));
    float3 light = clayLinear(mix(body.light, eye.light, eyeShare));
    float3 deep = clayLinear(mix(body.deep, eye.deep, eyeShare));

    float3 color = mix(deep, base, smoothstep(0.05, 0.55, lit));
    color = mix(color, light, smoothstep(0.5, 1.0, lit));
    color += base * (1.0 - lit) * 0.07;
    // 缎面：左上一片很宽很淡的光泽，不是塑料的亮点。
    float sheen = pow(clamp(dot(n, normalize(key + float3(0, 0, 1))), 0.0, 1.0), 6.0);
    color += float3(1.0, 0.96, 0.88) * sheen * 0.06 * smoothstep(0.3, 0.9, blurredBody);
    // 轮廓光：右后方一道，把外形从背景里勾出来。
    float facing = 1.0 - n.z;
    color += mix(light, float3(1.0), 0.5) * facing * facing * clamp(dot(n, rimDir) + 0.25, 0.0, 1.0) * 0.6;
    // 凸起的棱亮一点，像手捏出来的边。
    color *= 1.0 + 0.5 * clamp(-curve * 6.0 - 0.05, 0.0, 0.6) * (0.4 + 0.6 * lit);
    // 手捏的颗粒：大约一个点一粒，比印刷颗粒粗一点，还是很细。
    float grain = clayHash(floor(position * 1.5)) * 0.6 + clayHash(floor(position * 4.0)) * 0.4;
    color *= 1.0 + (grain - 0.5) * 0.05;

    color = pow(clamp(color, 0.0, 1.0), 1.0 / 2.2);
    return half4(half3(color * alpha), half(alpha));
}
