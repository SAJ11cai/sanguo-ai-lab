# 群雄争霸 × AI 原生游戏内容流水线

一个个人项目，包含两个部分：

- **`sanguo-fortune/`**：可玩的 H5 策略游戏。40 格棋盘、22 座城池、8 个州域，包含 52 项规则引擎单元测试和 18 项 CDP 浏览器场景测试。
- **`ai-content-pipeline/`**：AI 内容生产流水线。用 LLM API 生成《群雄争霸》的锦囊 / 天命卡，做 schema、effect 和术语校验，失败重试，人工复核，再用即梦生成卡牌插画与角色立绘。

## 结果

- 10 个三国子题材、20 张卡，覆盖全部 12 种 effect；
- 自动校验 20/20 通过，10/10 首次调用通过；
- 人工复核：13 张采用、7 张弃用（3 edit + 4 fail）；
- 4 张即梦 AIGC 美术（3 张卡牌插画 + 1 张角色立绘）；
- 游戏本体 52 项引擎单测通过；本次未修改游戏代码。

## 项目入口

- [游戏本体 README](sanguo-fortune/README.md)
- [AI 流水线 README](ai-content-pipeline/README.md)
- [统一人工复核表](ai-content-pipeline/artifacts/review.csv)
- [AIGC 生成记录](ai-content-pipeline/artifacts/aigc/prompts.md)

![游戏预览](sanguo-fortune/preview.png)

| 夜袭乌巢 | 火烧连营 | 王濬楼船破江 |
|---|---|---|
| ![夜袭乌巢](ai-content-pipeline/artifacts/aigc/selected/01-夜袭乌巢.jpg) | ![火烧连营](ai-content-pipeline/artifacts/aigc/selected/02-火烧连营.jpg) | ![王濬楼船破江](ai-content-pipeline/artifacts/aigc/selected/03-王濬楼船破江.jpg) |

## 运行

游戏：

```powershell
cd sanguo-fortune
node tests/engine.test.js
```

AI 流水线：

```powershell
cd ai-content-pipeline
copy .env.example .env
# 在 .env 中填入自己的 API key
node scripts/generate-cards.mjs
```

AI 流水线读取 `../sanguo-fortune/data.js`、`engine.js` 和 `icons.js`，所以两个目录必须保持同级。`.env` 不提交到仓库。

## 说明

- 这是个人项目，游戏与素材的来源和版权边界以 `sanguo-fortune/README.md` 为准；
- AIGC 插画仅用于个人作品集与风格验证，不用于商业发行；
- 生成结果没有修改 `sanguo-fortune/data.js`；7 张弃用卡保留为失败案例，不进入游戏。
