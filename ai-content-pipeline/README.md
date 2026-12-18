# AI 原生游戏内容流水线

> 用 LLM API + 规则校验 + 自动化测试 + 人工复核，把“一个题材”变成一组可评审的游戏卡牌内容；再用即梦完成文本到视觉的验证。

针对《群雄争霸》的锦囊 / 天命卡生成流水线。它不训练模型，也不替代策划：模型负责产生初稿，代码负责生成可执行的 JSON、校验和重试，人负责判断“这张卡是否好玩、是否符合规则”。

## TL;DR

| 指标 | 结果 |
|---|---|
| 测试题材 | 10 个三国子题材 |
| 生成卡牌 | 20 张（10 张锦囊 + 10 张天命） |
| 覆盖 effect 类型 | 12 / 12 |
| 结构校验通过 | 20 / 20 |
| 首次调用通过 | 10 / 10 |
| 正式批次重试 | 0 次（见“已知限制”） |
| 人工逐卡复核 | 13 采用 / 7 弃用（3 edit + 4 fail） |
| AIGC 美术 | 4 张（3 张卡牌插画 + 1 张角色立绘） |
| 原游戏引擎测试 | 52 项通过（游戏代码未修改） |

完整逐卡意见和美术评分见：[`artifacts/review.csv`](artifacts/review.csv)。

## 展示

游戏本体预览：

![游戏预览](../sanguo-fortune/preview.png)

AIGC 美术（即梦，3:4，1728×2304）：

| 夜袭乌巢 | 火烧连营 | 王濬楼船破江 |
|---|---|---|
| ![夜袭乌巢](artifacts/aigc/selected/01-夜袭乌巢.jpg) | ![火烧连营](artifacts/aigc/selected/02-火烧连营.jpg) | ![王濬楼船破江](artifacts/aigc/selected/03-王濬楼船破江.jpg) |

![曹操角色立绘](artifacts/aigc/selected/04-曹操角色立绘.jpg)

## 解决什么问题

为《群雄争霸》补充锦囊 / 天命卡时，策划需要同时考虑：

- 卡牌字段和 effect 能否被现有规则引擎执行；
- 文案和 effect 是否一致，是否使用正确的游戏术语；
- 数值是否在既有牌堆的合理范围内；
- 一批卡之间是否有足够的差异，而不是同一个模板换皮。

手工写卡并不难，难点是**规模化地生成、快速验证，并保留失败记录**。这个项目的目标是把这条链路跑通：

```text
题材 + 指定 effect
      ↓
LLM 生成结构化卡牌 JSON
      ↓
解析 + schema 校验 + effect 校验 + 与目标 effect 比对
      ↓
不通过：把错误回传给模型重试（最多 3 次）
      ↓
通过：保存生成结果、尝试次数、token、耗时
      ↓
人工逐卡复核（pass / edit / fail）
      ↓
即梦生成卡牌插画 / 角色立绘，人工筛选
```

## 架构

```mermaid
flowchart TD
    A["config/themes.json<br/>10 个三国子题材 + effect 目标"] --> B["提示词构造"]
    C["../sanguo-fortune/data.js<br/>cards / tiles / 28 张现有卡"] --> B
    C2["../sanguo-fortune/engine.js<br/>effect 白名单与参数约束"] --> B
    C3["../sanguo-fortune/icons.js<br/>可用图标集合"] --> B
    B --> D["Ark / DeepSeek API"]
    D --> E["JSON 解析"]
    E --> F{"schema / 字段 / icon / effect / 目标 effect"}
    F -- "不通过" --> G["把具体错误回传，重试"]
    G --> D
    F -- "通过" --> H["保存 cards / run-log / summary"]
    H --> I["人工复核<br/>review.csv"]
    I --> J["即梦 AIGC 插画 / 角色"]
    J --> K["人工筛选与风格一致性检查"]
```

## 具体做了什么

1. **读取游戏事实**：从 `data.js` 读取 28 张现有卡、40 格棋盘和图标；从 `engine.js` 解析 `_applyCardEffect` 支持的全部 effect 类型与参数约束，而不是在 prompt 里硬编码一份容易过期的规则。
2. **配置化题材**：`config/themes.json` 提供 10 个三国子题材，每个题材指定 1 个 chance effect 和 1 个 fortune effect，覆盖全部 12 种 effect。
3. **约束生成**：system prompt 固定字段、术语、文案模板和禁止项；user prompt 传入题材与目标 effect；要求标题体现事件的起因/动作，且与效果语义一致。
4. **校验与重试**：校验 JSON 可解析性、字段完整性、字段类型、`deck`、`icon` 是否存在、`id`/`title` 是否和现有卡重复、effect 类型和参数、生成结果是否命中目标 effect、文案是否命中模板等。失败时把具体错误回传给模型，最多重试 3 次。
5. **留痕**：每个题材单独保存 `cards.json` 和 `run-log.json`，包含 raw output、校验结果、重试次数、耗时、token 用量。
6. **人工复核**：将结构校验和语义复核分开。人工检查标题与 effect 的因果、术语、卡牌对象、数值和可玩性，最终写入统一 review 表。
7. **AIGC 美术**：使用即梦生成 3 张卡牌插画和 1 张曹操角色立绘；统一国风厚涂、宣纸肌理、低饱和土色和朱砂火光的风格，并按题材匹配、风格一致性、缩略可读性、画面质量、版权合规进行筛选。生成记录见 [`artifacts/aigc/prompts.md`](artifacts/aigc/prompts.md)。

## 结果与失败分析

**结构校验全部通过，但人工复核发现了 4 张语义错误：**

- `freeRedeem` 被写成“赎回营寨/主城”，但引擎只能赎回**已质押的封地**；
- `jailCard` 被写成“出狱令/立刻获救”，但引擎给的是**免罪金牌**；
- `moveNearest city` 的文案写“最近的主城”，但目标是城池/封地，不是满级营寨的“主城”；
- 个别 `freeBuild` 标题写“占据旧垒”，与“免费筑起新营寨”的动作语义不一致。

上述 4 张 fail 及另外 3 张 edit 已决定**弃用，不再修改**，保留为失败案例。这说明：**字段/effect 能被执行，不等于文案和机制在语义上成立。** 当前校验器负责“能不能被引擎接住”，人工复核负责“这张卡是否真的说得通”。如果后续要继续扩充，可以把这些术语和因果约束写进 prompt 和校验器。

完整复核：见 [`artifacts/review.csv`](artifacts/review.csv)。

## AIGC 美术

- 工具：即梦；未接入图像 API，本次为人工生成与筛选；生成记录见 `artifacts/aigc/prompts.md`，完整 prompt 与模型版本未保存；
- 尺寸：3:4，1728×2304；
- 风格：国风厚涂、水墨重彩、宣纸肌理、工笔线描、低饱和土色 + 朱砂红；
- 素材：3 张卡牌插画 + 1 张角色立绘；
- 结论：4 张采用；其中“夜袭乌巢”的粮仓辨识度、曹操图旗面的印章式字符作为待确认项记录在 review 表中。

## 运行

要求：Node.js 22+；Linux / macOS / Windows 均可。

目录需要保持游戏与流水线同级，脚本会读取 `../sanguo-fortune`：

```text
sanguo-ai-lab/
  sanguo-fortune/
  ai-content-pipeline/
```

1. 配置 API（任选一种）：

   **火山引擎 Ark（当前使用）：**

   ```env
   DEEPSEEK_API_KEY=你的 Ark API Key
   DEEPSEEK_BASE_URL=https://ark.cn-beijing.volces.com/api/plan/v3
   DEEPSEEK_MODEL=deepseek-v4.1-flash
   ```

   **官方 DeepSeek：**

   ```env
   DEEPSEEK_API_KEY=你的 DeepSeek API Key
   DEEPSEEK_BASE_URL=https://api.deepseek.com
   DEEPSEEK_MODEL=deepseek-chat
   ```

   > `.env` 不提交到仓库。仓库只保留 `.env.example`。

2. 运行：

   ```powershell
   cd ai-content-pipeline
   node scripts/generate-cards.mjs
   ```

   脚本会读取 `config/themes.json`，把结果写到 `artifacts/expanded-v2/`，并生成 summary。

3. 运行原游戏测试（可选，验证未破坏规则引擎）：

   ```powershell
   cd ../sanguo-fortune
   node tests/engine.test.js
   ```

   本次修改未涉及游戏代码；引擎测试 52 项通过。浏览器场景测试需要 Node 22+ 与 Chrome，设置 `CHROME_PATH` 后运行 `node tests/browser-scenarios.mjs`。

## 已知限制

- **重试路径未被正式批次触发**：10 个题材全部首次通过，`retries = 0`。失败重试逻辑已实现，但还需要用故障注入（第一次响应故意非法，第二次正常）验证完整链路。
- 人工复核发现 **4 张 fail + 3 张 edit**；这些卡没有直接合入游戏。
- 生成的卡牌未修改 `sanguo-fortune/data.js`：现有测试断言两个牌堆各 14 张，直接合并需要同步更新测试。
- AIGC 素材是独立的概念插画；与当前扁平 SVG 风格的 UI 尚未整合，也未做动画 / 音效。
- 目前只验证了文本生成；图像生成没有接入 API。

## 我做了什么 / AI 做了什么

- **我**：定义卡片 schema、effect 约束、prompt 结构、校验与重试逻辑、10 个题材的 effect 覆盖、人工复核标准、AIGC 风格与筛选标准；负责调试、测试、失败分析和最终筛选。
- **AI**：Trae 辅助编码；Ark / DeepSeek 生成卡牌文本；即梦生成美术资产。
- 所有指标均来自实际运行和人工复核；没有把 AI 生成的结果直接视为成品。

## 相关项目

- 游戏本体：[`../sanguo-fortune`](../sanguo-fortune/README.md)
- 统一人工复核表：[`artifacts/review.csv`](artifacts/review.csv)
- AIGC 生成记录（最小记录）：[`artifacts/aigc/prompts.md`](artifacts/aigc/prompts.md)

## 下一步

1. 增加故障注入测试，验证“失败 → 回传错误 → 重试”的完整链路；
2. 4 张 fail + 3 张 edit 已弃用，保留为失败案例，不再修改；
3. 将校验器抽成可复用模块，支持其他卡牌/玩法内容；
4. 把 AIGC 素材接入卡牌展示页或游戏 UI，并统一卡框视觉；
5. 增加更多题材、更多 effect 组合和自动化测试。

---

*个人项目。游戏本体、规则与素材的来源和版权边界以游戏 README 为准；AIGC 插画仅用于个人作品集与风格验证，不用于商业发行。*
