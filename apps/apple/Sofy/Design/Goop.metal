#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>
using namespace metal;

// 软泥渲染器：一件物件是几块有符号距离场（SDF）的基本形，用光滑并集融在一起，像一团泥捏出来的，
// 而不是几块积木拼起来（Womp 的 Goop 就是这个做法）。光照按黏土的老规矩：哑光、几乎没有高光、
// 大面积的暖光、接触处的环境光遮蔽、薄的地方透一点自己的颜色；表面一层浅起伏当手捏的痕；
// 外面一圈白色裁切边，像贴纸。取景由 Swift 端算好物件的中心和半径传进来，模型不用管放多大。
// 开头 24 个数是整件东西：摆法旋转 3（度）、转轴中心 3、相机的水平角和俯角、缩放，其余留空。
// 之后每块形状 24 个数：类型、尺寸 3、圆角、位置 3、旋转 3（度）、本色 3、融合度（负数是挖掉）、亮色 3、暗色 3（都是 sRGB），留空 3。
//
// 质感的几条（按设计师的做法重做）：
// 颜色不靠物理光去压暗，而是每个颜色一组设计好的三色色阶：亮面偏奶油、暗面更饱和更暖，像插画师上色，不发灰；
// 光是三点布光：左上暖色主光、大面积柔和天光、右后方一道轮廓光把外形勾出来；
// 凸起的边亮一点、凹进去的缝暗一点（用距离场算曲率），手捏出来的棱角就有了；
// 表面只有极细的颗粒，不再让整块形状起伏（会显脏）；
// 外面一圈白色裁切边，整张贴纸往下投一层软影，和设计系统的贴纸是同一种呈现。

constant int kStride = 24;

static float3x3 goopRotation(float3 degrees) {
    float3 r = degrees * (M_PI_F / 180.0);
    float cx = cos(r.x), sx = sin(r.x), cy = cos(r.y), sy = sin(r.y), cz = cos(r.z), sz = sin(r.z);
    float3x3 rx = float3x3(float3(1, 0, 0), float3(0, cx, sx), float3(0, -sx, cx));
    float3x3 ry = float3x3(float3(cy, 0, -sy), float3(0, 1, 0), float3(sy, 0, cy));
    float3x3 rz = float3x3(float3(cz, sz, 0), float3(-sz, cz, 0), float3(0, 0, 1));
    return rz * ry * rx;
}

static float goopHash(float3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

static float goopNoise(float3 x) {
    float3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(goopHash(i + float3(0, 0, 0)), goopHash(i + float3(1, 0, 0)), f.x),
                   mix(goopHash(i + float3(0, 1, 0)), goopHash(i + float3(1, 1, 0)), f.x), f.y),
               mix(mix(goopHash(i + float3(0, 0, 1)), goopHash(i + float3(1, 0, 1)), f.x),
                   mix(goopHash(i + float3(0, 1, 1)), goopHash(i + float3(1, 1, 1)), f.x), f.y), f.z);
}

static float goopPrimitive(int type, float3 p, float3 dims, float round) {
    switch (type) {
    case 0: { // 圆角方块：半宽、半高、半深
        float3 q = abs(p) - dims + round;
        return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - round;
    }
    case 1: { // 椭球：三个半径
        float k0 = length(p / dims), k1 = length(p / (dims * dims));
        return k0 * (k0 - 1.0) / k1;
    }
    case 2: { // 圆角圆柱：半径、半高（竖着）
        float2 d = float2(length(p.xz) - dims.x + round, abs(p.y) - dims.y + round);
        return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - round;
    }
    case 3: { // 圆环：环半径、管半径（平放）
        float2 q = float2(length(p.xz) - dims.x, p.y);
        return length(q) - dims.y;
    }
    case 4: { // 胶囊：半径、半长（竖着）
        p.y -= clamp(p.y, -dims.y, dims.y);
        return length(p) - dims.x;
    }
    case 5: { // 弯管：环半径、管半径、张开的角度（度），在 xy 平面里，开口朝下
        float halfAngle = dims.z * (M_PI_F / 360.0);
        float2 sc = float2(sin(halfAngle), cos(halfAngle));
        float3 q = float3(abs(p.x), p.y, p.z);
        float k = (sc.y * q.x > sc.x * q.y) ? dot(q.xy, sc) : length(q.xy);
        return sqrt(dot(q, q) + dims.x * dims.x - 2.0 * dims.x * k) - dims.y;
    }
    default: { // 圆锥台：底半径、顶半径、半高
        float2 q = float2(length(p.xz), p.y);
        float2 k1 = float2(dims.y, dims.z), k2 = float2(dims.y - dims.x, 2.0 * dims.z);
        float2 ca = float2(q.x - min(q.x, (q.y < 0.0) ? dims.x : dims.y), abs(q.y) - dims.z);
        float2 cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / dot(k2, k2), 0.0, 1.0);
        float s = (cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0;
        return s * sqrt(min(dot(ca, ca), dot(cb, cb))) - round;
    }
    }
}

struct GoopHit { float d; float3 base; float3 light; float3 deep; };

static float3 goopLinear(float r, float g, float b) { return pow(float3(r, g, b), 2.2); }

static GoopHit goopMap(float3 p, device const float *parts, int count, bool grain = true) {
    GoopHit hit = { 1e5, float3(0.8), float3(0.9), float3(0.5) };
    // 整件东西的摆法：模型按正放写，再说一句怎么摆（书斜着立起来）。
    float3 pivot = float3(parts[3], parts[4], parts[5]);
    p = pivot + transpose(goopRotation(float3(parts[0], parts[1], parts[2]))) * (p - pivot);
    int n = count / kStride;
    for (int i = 1; i < n; i++) {
        device const float *s = parts + i * kStride;
        float3 pos = float3(s[5], s[6], s[7]);
        float3x3 rotation = goopRotation(float3(s[8], s[9], s[10]));
        float3 local = transpose(rotation) * (p - pos);
        float d = goopPrimitive(int(s[0]), local, float3(s[1], s[2], s[3]), s[4]);
        float3 base = goopLinear(s[11], s[12], s[13]);
        float3 light = goopLinear(s[15], s[16], s[17]);
        float3 deep = goopLinear(s[18], s[19], s[20]);
        float k = s[14];
        if (i == 1) {
            hit.d = d; hit.base = base; hit.light = light; hit.deep = deep;
        } else if (k < 0.0) { // 光滑地挖掉
            float kk = -k;
            float h = clamp(0.5 - 0.5 * (hit.d + d) / kk, 0.0, 1.0);
            hit.d = mix(hit.d, -d, h) + kk * h * (1.0 - h);
        } else { // 光滑并集，颜色跟着融
            float kk = max(k, 0.0001);
            float h = clamp(0.5 + 0.5 * (d - hit.d) / kk, 0.0, 1.0);
            float blended = mix(d, hit.d, h) - kk * h * (1.0 - h);
            float colorMix = clamp(0.5 + 0.5 * (d - hit.d) / max(kk * 0.3, 0.004), 0.0, 1.0);
            hit.base = mix(base, hit.base, colorMix);
            hit.light = mix(light, hit.light, colorMix);
            hit.deep = mix(deep, hit.deep, colorMix);
            hit.d = blended;
        }
    }
    // 极细的手捏颗粒，只到表面，不让整块起伏。
    // 颗粒的细度（开头第 10 个数，没写就是 1）：头像拉得很近，颗粒要跟着变细，不然看着像脏。
    float fine = parts[9] > 0.0 ? parts[9] : 1.0;
    if (grain) hit.d += (goopNoise(p * 38.0 * fine) - 0.5) * 0.0016 / fine;
    return hit;
}

static float goopDistance(float3 p, device const float *parts, int count) { return goopMap(p, parts, count).d; }

/// 不带颗粒的距离：算曲率用，不然颗粒会被放大成一块块的花斑。
static float goopSmooth(float3 p, device const float *parts, int count) { return goopMap(p, parts, count, false).d; }

static float3 goopNormal(float3 p, device const float *parts, int count) {
    const float2 e = float2(1, -1) * 0.0015;
    return normalize(e.xyy * goopDistance(p + e.xyy, parts, count) + e.yyx * goopDistance(p + e.yyx, parts, count) +
                     e.yxy * goopDistance(p + e.yxy, parts, count) + e.xxx * goopDistance(p + e.xxx, parts, count));
}

/// 曲率：距离场的拉普拉斯。凸起的边是正数，凹进去的缝是负数。
static float goopCurvature(float3 p, device const float *parts, int count) {
    const float e = 0.03;
    float center = goopSmooth(p, parts, count);
    float sum = goopSmooth(p + float3(e, 0, 0), parts, count) + goopSmooth(p - float3(e, 0, 0), parts, count)
              + goopSmooth(p + float3(0, e, 0), parts, count) + goopSmooth(p - float3(0, e, 0), parts, count)
              + goopSmooth(p + float3(0, 0, e), parts, count) + goopSmooth(p - float3(0, 0, e), parts, count);
    return (sum - 6.0 * center) / (e * e);
}

static float goopShadow(float3 ro, float3 rd, device const float *parts, int count) {
    float result = 1.0, t = 0.02;
    for (int i = 0; i < 32 && t < 3.0; i++) {
        float h = goopDistance(ro + rd * t, parts, count);
        result = min(result, 6.0 * h / t);
        if (result < 0.001) break;
        t += clamp(h, 0.03, 0.3);
    }
    result = clamp(result, 0.0, 1.0);
    return result * result * (3.0 - 2.0 * result);
}

static float goopOcclusion(float3 p, float3 n, device const float *parts, int count) {
    float occ = 0.0, weight = 1.0;
    for (int i = 1; i <= 5; i++) {
        float h = 0.02 + 0.06 * float(i);
        occ += (h - goopDistance(p + n * h, parts, count)) * weight;
        weight *= 0.7;
    }
    return clamp(1.0 - 2.0 * occ, 0.0, 1.0);
}

struct GoopTrace { bool found; float t; float closest; };

static GoopTrace goopTrace(float3 ro, float3 rd, float start, float end, device const float *parts, int count) {
    GoopTrace trace = { false, start, 1e5 };
    for (int i = 0; i < 80; i++) {
        float d = goopDistance(ro + rd * trace.t, parts, count);
        trace.closest = min(trace.closest, d);
        if (d < 0.0015) { trace.found = true; break; }
        trace.t += d * 0.92;
        if (trace.t > end) break;
    }
    return trace;
}

/// size：画布大小；frame：物件的中心 xyz 和包围半径；edge：白边的宽度（世界单位）。
static half4 goopShade(float2 position, float2 size, float4 frame, float edge, device const float *parts, int count) {
    float2 uv = (position - size * 0.5) / (size.y * 0.5);
    uv.y = -uv.y;
    uv.y -= 0.03; // 给下面的投影让一点地方

    // 相机：每件东西可以有自己最好看的角度（默认右上方稍微俯视）；按包围半径退远，再按视觉面积缩放。
    float yaw = parts[6], pitch = parts[7], zoom = max(parts[8], 0.5);
    float3x3 view = goopRotation(float3(pitch, yaw, 0));
    float fov = 0.2;
    float distance = (frame.w + edge) / fov * 1.12 * zoom;
    float3 ro = frame.xyz + view * float3(0, 0, distance);
    float3 rd = view * normalize(float3(uv * fov, -1.0));
    float start = distance - frame.w * 1.6, end = distance + frame.w * 2.0;

    GoopTrace trace = goopTrace(ro, rd, start, end, parts, count);
    if (trace.found) {
        float3 p = ro + rd * trace.t;
        GoopHit hit = goopMap(p, parts, count);
        float3 n = goopNormal(p, parts, count);
        // 灯跟着相机走：左上暖色主光，右后方轮廓光。
        float3 key = view * normalize(float3(-0.6, 0.85, 0.5));
        float3 rimDir = view * normalize(float3(0.75, 0.35, -0.55));
        float shadow = goopShadow(p + n * 0.01, key, parts, count);
        float occ = goopOcclusion(p, n, parts, count);

        // 色阶：0 是最暗的一面，1 是正对主光。
        float lit = clamp((dot(n, key) + 0.2) / 1.2, 0.0, 1.0) * mix(0.35, 1.0, shadow) * mix(0.55, 1.0, occ);
        float3 color = mix(hit.deep, hit.base, smoothstep(0.02, 0.5, lit));
        color = mix(color, hit.light, smoothstep(0.55, 1.0, lit) * 0.9);
        // 暗面透一点自己的颜色，不发死。
        color += hit.base * (1.0 - lit) * 0.07;

        // 缎面：一层很宽很淡的光泽，不是塑料的亮点。
        float3 halfway = normalize(key - rd);
        float sheen = pow(clamp(dot(n, halfway), 0.0, 1.0), 9.0) * 0.10 * shadow;
        color += float3(1.0, 0.96, 0.88) * sheen;
        // 轮廓光：把外形从背景里勾出来。
        float facing = 1.0 - clamp(dot(n, -rd), 0.0, 1.0);
        float rim = pow(facing, 2.6) * clamp(dot(n, rimDir) + 0.25, 0.0, 1.0) * 0.38;
        color += mix(hit.light, float3(1.0), 0.5) * rim;
        // 凸亮凹暗：手捏出来的棱。
        float curve = clamp(goopCurvature(p, parts, count) * 0.045, -1.0, 1.0);
        color *= 1.0 + 0.16 * max(curve - 0.15, 0.0) - 0.32 * max(-curve, 0.0);
        // 极细的颗粒，像印出来的。
        float fine = parts[9] > 0.0 ? parts[9] : 1.0;
        color *= 1.0 + (goopNoise(p * 140.0 * fine) - 0.5) * 0.025;

        color = pow(clamp(color, 0.0, 1.0), 1.0 / 2.2);
        return half4(half3(color), 1.0h);
    }

    // 不要白边的（头像）：物件外面全透明，也不投影。
    if (edge <= 0.0) return half4(0);

    // 白色裁切边：光线擦过物件、离它不到 edge 的地方。
    if (trace.closest < edge) {
        float a = 1.0 - smoothstep(edge * 0.84, edge, trace.closest);
        float shade = mix(0.94, 1.0, clamp(uv.y * 0.45 + 0.55 - uv.x * 0.15, 0.0, 1.0));
        float3 paper = float3(1.0, 0.995, 0.985) * shade;
        return half4(half3(paper) * a, a);
    }

    // 整张贴纸往下投一层软影：看上面一点的那条光线离贴纸多远。
    // 收小：下沉减半、晕开的范围和浓度都收，贴着贴纸底下一层薄影，不再是一圈灰光晕。
    float3 rdShadow = view * normalize(float3((uv + float2(-0.006, 0.03)) * fov, -1.0));
    GoopTrace above = goopTrace(ro, rdShadow, start, end, parts, count);
    float reach = above.found ? 0.0 : max(above.closest - edge * 0.7, 0.0);
    float alpha = (1.0 - smoothstep(0.0, edge * 1.4, reach)) * 0.13;
    return half4(half3(0.16, 0.12, 0.08) * alpha, alpha);
}

struct GoopParams {
    float4 frame;
    float edge;
    int count;
};

/// 离屏渲染一次存成图：列表、小组件、灵动岛都用这张图，不再每帧跑。
kernel void goopKernel(texture2d<half, access::write> output [[texture(0)]],
                       constant GoopParams &params [[buffer(0)]],
                       device const float *parts [[buffer(1)]],
                       uint2 gid [[thread_position_in_grid]]) {
    if (gid.x >= output.get_width() || gid.y >= output.get_height()) return;
    float2 size = float2(output.get_width(), output.get_height());
    // 2×2 超采样，边缘干净。
    half4 sum = 0;
    for (int i = 0; i < 4; i++) {
        float2 offset = float2(float(i & 1), float(i >> 1)) * 0.5 + 0.25;
        sum += goopShade(float2(gid) + offset, size, params.frame, params.edge, parts, params.count);
    }
    output.write(sum * 0.25h, gid);
}
