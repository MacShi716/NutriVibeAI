# 「会动的厨房」美化方案（阶段 1 文档）

状态：阶段 1（全局 token 与标题字体）和阶段 2（页面落地，基于 3D 整站版 #35 之后的 main）都已完成，见文末「阶段 2 落地记录」。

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
| 韩文标题 | Jua（Hangul 子集，覆盖 `ko.ts` 全部 430 个韩文字加 ASCII） | SIL OFL 1.1 | `app/app/fonts/nv-title-ko.woff2` | 66,720 B |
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

## 阶段 2 落地记录

1. 质感：`Stage3D` 读取 `--nv-scene-light`，传给 3D 引擎作暖灯颜色；首页 3D 和菜谱 3D 的背景改用 `--nv-lamp-glow` 与 `--nv-table`（白天是早餐桌，夜里是暖灯）；购物篮改用 `--nv-clay`。
2. 动效：推荐页新增 `MatchPlate`，匹配上的保有食材按弧线飞进黏土盘子，盘子轻轻下沉一下；营养环先转一圈，再停在数值上（`nv-ring-turn`）；购物篮掉落沿用 #35 的效果，颜色改成 token。开启「减少动态」时都不播放。
3. 手机：390px 以下，首页「生成」按钮和推荐页底部两个按钮固定在拇指区，最小高 48px，并预留安全区；推荐卡改为横向滑动，用 scroll-snap 吸附，竖向滚动不受影响。3D 拖动沿用 #35 的 `touch-action: pan-y`。
4. 个性化：新增 `lib/home-moment.ts`（纯函数，配单测）和 `HomeMoment` 卡片，只读本地时间和 `nv-home-moment` 这个 localStorage 键，可以「今天先隐藏」或关闭。
5. 字体：重新生成了 Jua 子集（430 字）。菜谱名可能是任意韩文，所以加了 `.nv-dyn-title`，让它走系统字体，避免一个标题里混用两种韩文字体。营养环文字从 10px 提到 11px。
6. 性能：`useThreeSupport` 把低端机（deviceMemory ≤ 2 或核心数 ≤ 2）判为用 2D，`?3d=1` 可强制开启 3D；首页 3D 等浏览器空闲后再加载 three.js。共享首屏 JS 为 87.5 kB。

修复：
- 夜间刀和平底锅太暗：给 3D 加了 RoomEnvironment 反射、按 `--nv-scene-light` 着色的暖灯点光源，以及镜头方向的补光；夜间半球光改成暖色。
- 推荐卡倾斜只支持鼠标：触摸或触控笔按下时，卡片朝手指方向轻微倾斜，并带高光；手指一移动（也就是在滚动）就复位。监听不调用 preventDefault，开启「减少动态」时不倾斜。

## 第 3 轮（美化 NVAI）

审计范围：首页、推荐/匹配、菜谱详情含 3D 步骤、周计划、购物清单、营养剂、个人资料、收藏、游戏页（项目没有登录页），390px 和 1280px，日夜各一套。脚本检查了横向溢出、文字对比度（AA 4.5:1）、11px 以下文字、点击区域、控制台报错和圆角种类。结果：无页面级横向溢出，无对比度不足（唯一命中是 🍀 emoji，不算文字），无控制台报错。

发现并处理的问题（括号里是用到的资料库方法）：

1. 购物清单顶部的篮子文字被挤成竖排。改为可换行的头部，篮子不收缩（黄金比例间距与字阶）。
2. 圆角有 10 / 12 / 13 / 16 / 18 / 22 六种。统一成按 φ 递进的三档：控件 12、卡片 18、主视觉 29，大卡片用 `corner-shape: squircle`，保留 `border-radius` 兜底（连续曲率圆角）。
3. 返回类链接和小按钮点击区域只有 17–30px。独立链接、`.nv-press`、顶部导航、次要按钮、3D 标签页在触屏上达到 44px；句内链接不动。
4. 下拉框、日期、时间控件和默认样子不一致。统一高度、圆角、焦点环、自定义箭头（日夜各一版），深色下日期选择器用深色配色，复选框用主色（表单模式，参考 CoverAI）。
5. 弹层：营养份量确认是短表单，手机上改成底部抽屉（圆角顶、拖动条、安全区，从下滑入），桌面保持居中对话框（弹出层分类）。
6. 桌面首页只有一条窄列，两侧空。1100px 以上改为 61.8% / 38.2% 两列：主列是标题、3D、表单；侧列是时间卡、今日营养、新手指引，并粘在顶部（黄金比例分栏）。手机仍是单列，顺序不变。
7. 白天 3D 桌面上米饭和鸡蛋偏白发灰。白天把过浅的食材颜色加深一点，曝光降到 0.92，环境反射降到 0.12，接触阴影加深，米饭和鸡蛋变成暖金色，和桌面分得开（两个基础色加一个点缀色：奶油色和暖棕为底，叶绿为点缀）。
8. 匹配动画里的回弹缓动换成 ease-out-quart（Impeccable 提示回弹缓动显得过时）。

Impeccable 检测：对源码和运行页面扫描，剩下两条。「奶油色背景」是有意保留的早餐桌配色；「卡片套卡片」出现在首页表单内的提示块，保留，因为它们是表单分组。

没处理：句内小链接（如「프로필의 백업」）保持行内样式；周计划、收藏、游戏页只做了统一圆角和控件样式，没有重排。

## Fix (2026-12-10): hero plate keeps what you put on it

- Removed the idle demo that flew tokens onto the plate and threw them all back after 3.
- Tap = put on the plate; tap again = take off. Nothing moves on or off without a tap.
- Plated items use `plateSlots(n)` (centre / ring / centre + ring), scaled down as more are added, so up to 10 fit without overlap; they turn with the plate.
- Placement is kept in `sessionStorage` (`nv-hero-plate`) and filtered against the current ingredient list, so it survives re-render, theme switch, resize and remount. Removing an ingredient below also takes it off the plate.
- Reduced motion: positions snap (the hero is hidden under reduced motion anyway).
- Test: `app/lib/plate-slots.test.ts`.
