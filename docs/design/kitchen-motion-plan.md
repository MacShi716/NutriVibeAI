# 「会动的厨房」美化方案（阶段 1 文档）

状态：阶段 1 只做全局色彩 token 和标题字体。首页、食材选择、推荐卡、菜谱详情、周计划、购物清单的页面改动，等 3D 整站版合进 main 后，基于新 main 做（阶段 2）。

主线：让 3D 厨房做主角，美化围着它转，不在卡片上堆装饰。

## 硬规矩（所有阶段）

- 不改 `lib/mock.ts` 的匹配规则；메밀 默认不勾选。
- 韩语界面用正式合쇼체，不混中文。
- 不提交密钥，不动 `NEXT_PUBLIC_RELAY_URL`。
- 功能性文字不小于 11px；间距和字阶按黄金比例 φ=1.618（沿用 `golden-ratio.css` 的 `--gr-*`）。
- 圆角沿用已上线的 squircle（`corner-shape: squircle` 放在 `@supports` 里，`border-radius` 兜底）。
- tsc、lint 0 错误；pages、nightly-check、android CI 全绿；静态导出和 Capacitor 都能用。
- 字体和素材：开源可商用、自托管，不走 Google Fonts 等 CDN（国内不开 VPN 要能加载）。

## 1. 质感统一（黏土 / 微缩 + 暖光）

- 食材和盘子用柔和黏土或微缩模型风：大圆角、哑光、轻微次表面感，少用硬描边。
- 白天 = 早餐桌：暖米色纸面 `--nv-canvas #FAF6EF`，桌面 `--nv-table #E9D5B8`，黏土橙 `--nv-clay #C96F45`，叶绿 `--nv-accent #1E7650`。
- 夜间 = 暖灯厨房：深棕黑 `--nv-canvas #0D0A07`，卡片 `#1B1611`，琥珀光 `--nv-lamp-glow`，黏土 `--nv-clay #E09A6E`。
- 都挂在现有 `data-theme`（light/dark）上，不新增主题开关。3D 场景读同一批 token：`--nv-scene-light`（日：奶白暖光，夜：琥珀灯）、`--nv-table`、`--nv-clay`。
- 阶段 1 已落地：token 与标题字体。阶段 2：3D 材质读取 token，2D 回退用 token 渐变。

## 2. 有意义的动效（动画报结果，不装饰）

| 事件 | 动效 | 时长 / 缓动 | 说明 |
|---|---|---|---|
| 食材匹配成功 | 食材沿弧线飞进盘子，盘子轻微下沉回弹 | 600–800ms，ease-out + 回弹 | 只在匹配结果出现时播一次 |
| 热量算完 | 营养环转一圈后停在结果值 | 约 1s，ease-in-out | 复用 `nv-spin` / `useCountUp`，数字与环同步 |
| 加入购物清单 | 物品落进篮子，篮子计数 +1 | 约 500ms，重力式 ease-in | 失败或已存在时不播 |

规则：每个动效对应一个状态变化；`prefers-reduced-motion` 下直接显示结果（无位移）；不阻塞操作；动效只用 transform / opacity。

## 3. 手机优先（与 Capacitor APK 一致）

- 主操作放底部大按钮：最小 48px 高，`env(safe-area-inset-bottom)` 留白；拇指区放「推荐」「加入清单」。
- 3D 单手拖动旋转：只在 3D 画布内捕获横向拖动，纵向仍然滚页（沿用 `ThemeSwitch` 的 `shouldStartDrag / abandonForScroll` 判定）。
- 卡片左右滑动切换推荐；同时保留按钮和键盘方式。
- Web 与 APK 共用同一份静态导出，不做平台分叉；断点以 390px 为基准验收。

## 4. 个性化首页（只用本地时间和 localStorage）

- 早上（约 5–10 点）：首页先推早餐。
- 饭前（约 11:30–13:00、17:30–19:30）：提示「先吃蔬菜」。
- 周三、周日：首页变成买菜清单入口。
- 读取：`new Date()` 的本地时间，加 localStorage 里用户自己的设置；不写死任何个人健康数据，不外发。
- 时段与星期的判断做成纯函数（便于测试），可被用户关闭。

## 5. 字体（韩 / 中 / 英）

只用于标题 h1–h3，正文保持系统字体栈，省流量也省加载。

| 用途 | 字体 | 许可 | 文件 | 大小 |
|---|---|---|---|---|
| 英文 / 拉丁标题 | Nunito（ExtraBold 实例，拉丁子集） | SIL OFL 1.1 | `app/app/fonts/nv-title-latin.woff2` | 12,432 B |
| 韩文标题 | Jua（Hangul 子集，覆盖韩语界面字符 409 字加 ASCII） | SIL OFL 1.1 | `app/app/fonts/nv-title-ko.woff2` | 65,016 B |
| 中文标题 | 系统字体（PingFang SC / Microsoft YaHei / Noto Sans SC） | 系统自带 | 无 | 0 |

- 许可全文：`app/app/fonts/OFL-Nunito.txt`、`OFL-Jua.txt`（来自 google/fonts 仓库）。
- 通过 `next/font/local` 自托管，`display: swap`；韩文字体 `preload: false`，只在页面用到该字形时下载。
- 中文不带字体：完整中文圆体子集体积大；如阶段 2 需要，可以再评估只含标题字符的小子集。
- Jua 子集只含韩语界面字符；子集外的字符回落到系统字体栈。新增韩语标题文字后要重新生成子集。
- 生成方式：`fonttools varLib.instancer` 固定 wght=800，再 `pyftsubset --flavor=woff2`。

## 6. 性能底线

- 3D 只在用户点开时加载（`next/dynamic`，不进首屏包）；three / r3f 不进共享 chunk。
- 低端机、无 WebGL、`prefers-reduced-motion`、`navigator.deviceMemory` 很低或 `hardwareConcurrency` ≤ 2：自动用 2D 版（同一批 token 渐变和现有 `DishVisual`）。
- 首屏不能比现在慢：阶段 1 新增字体合计约 77 KB（woff2），其中韩文 65 KB 不 preload；CSS 增量很小。
- 验收：Lighthouse 性能不低于改动前；First Load JS 共享部分（现为 87.4 kB）不增加。

## 色彩 token（阶段 1 已落地，对比度均 ≥ 4.5:1）

日间文字对底色（最差底色 `#EFE6D8`）：ink `#1D1813` 14.2:1；ink-2 `#3A3129` 10.3:1；muted `#6A5D4F` 5.16:1；faint `#67594B` 5.46:1；accent `#1E7650` 4.51:1（在 canvas 上 5.18:1）；clay-ink `#9B4A25` 4.99:1；amber-ink `#8A5A12` 4.78:1。
夜间：ink `#F6EFE4` 15.1:1；muted `#B3A593` 7.15:1；faint `#A39684` 5.95:1；accent `#7FC8A4` 8.78:1；clay-ink `#F0B48C` 9.52:1。
新增 token：`--nv-clay`、`--nv-clay-soft`、`--nv-clay-ink`、`--nv-table`、`--nv-table-edge`、`--nv-lamp-glow`、`--nv-scene-light`、`--nv-font-title`。
Tailwind `brand-600` 从 `#23825A` 改为 `#1E7650`（原值在暖色底上只有 4.4:1）。

## 阶段 2 执行清单（基于新 main）

1. 3D 材质和灯光读取 `--nv-scene-light / --nv-table / --nv-clay`。
2. 三个事件动效（第 2 节），先做 2D 版，再接 3D。
3. 底部大按钮和滑动卡片（第 3 节），在 390px 与 APK 上验收。
4. 首页时间判断纯函数加单测（第 4 节）。
5. 检查韩语标题是否都在字体子集内，缺字则重生成子集。
6. 每步：tsc、lint、npm test、静态导出、390 / 1280 日夜截图。
