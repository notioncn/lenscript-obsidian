# P3 文本层规格：Lenscript Markdown（L0）→ STORIN 故事板 IR v1.1

> 状态：规格草案（本轮只出规格，不改代码、不 commit / push）
> 日期：2026-12-16
> 适用仓库：`lenscript-obsidian`（L0 编辑器）/ `story-web`（L1 宿主）
> 冻结契约：`StoryboardIR v1.1`（`ir_version = "1.1"`，投影 `StoryboardProjection v1.1`）

---

## 0. 摘要

本规格把 Lenscript 的 Markdown 剧本定义为 **L0 人写层**，把已冻结的 **故事板 IR v1.1** 作为 L1 交换契约，给出一个单向、确定性、可校验的适配方案。

五条结论先写在前面：

1. **L0 只负责「人写文本 → 场景/角色/台词 + 锚点」**。镜头的七要素、时长、产物属于 L1 导演决策，P3 不由 Markdown 臆造；纯文本导入时 `shots` 合法为空数组。
2. **IR v1.1 不新增字段**。`#a`（动作）、`#x`（转场）、`情绪:` 在 IR 场景层没有对应字段，分别落到 `scene.summary`、L0 元数据、宿主状态；有镜头时再落到 `shot.transition` / `shot.emotion`。
3. **`#l` 采用「声明式冒号 + `@` 逃生口」双轨说话人方案**；旧的无说话人 `#l` 走五级回退，最差落到固定的 `chr_unspecified` 占位角色，绝不丢台词。
4. **锚点严格复用 Lenscript 的三级兜底链**：块 ID → `headingPath` + 指纹 → 指纹。IR 锚点不带 `offsetHint`，因此块 ID 的优先级最高，缺失时明确降级并告警。
5. **宿主自有字段走 `ProjectionHostState` 与 L0 元数据**：角色描述、场景原文、`情绪:`、转场提示、`#e/#v/#t/#c` 注释不塞进 IR，避免「假往返」。

---

## 1. 基线与约束

### 1.1 三层模型

| 层 | 载体 | 谁写 | 本规格职责 |
| --- | --- | --- | --- |
| **L0 人写层** | Obsidian Markdown 剧本（`#s/#r/#l/#a/#p/#x` + `#d` 等） | 编剧 / 导演 | 定义语法、解析规则、说话人与锚点 |
| **L1 交换层** | `StoryboardIR v1.1` JSON | 适配器（本规格） | 把 L0 确定性映射为 IR；不新增字段 |
| **宿主层** | `story-web` 的 `Project / Scene / Dialogue / Shot / StoryElement` | 分镜主线 | 接收 IR + 宿主状态，保留镜头与素材 |

数据流：

```text
Obsidian Markdown（真相源）
  └─ splitBlocks / indexAnchors（Lenscript 纯函数）
       └─ L0 适配器（本规格）
            ├─ StoryboardIR v1.1         ← 跨端契约
            ├─ ProjectionHostState       ← 宿主自有字段
            └─ LenscriptL0Meta           ← 文本层注释/情绪/转场/实体引用
                 └─ story-web 导入 → Project/Scene/Dialogue/StoryElement
```

P3 是 **单向 L0 → L1**：IR 的修改不回写 Markdown。回写属于后续阶段，不在本规格内。

### 1.2 现有代码事实（只读核对）

**Lenscript 侧**

- 六类剧本段落的唯一事实源：[script-types.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/script-types.ts#L26-L77)。`#s 场景 / #a 动作 / #r 角色 / #l 对白 / #p 括注 / #x 转场`，旧写法 `/s` 等仍兼容。
- 块切分、归一化、指纹、块 ID 注入：[blocks.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/blocks.ts#L350-L438)、[normalizeText](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/blocks.ts#L89-L96)、[similarity](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/blocks.ts#L99-L124)、[hashText](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/blocks.ts#L127-L134)、[injectBlockIds](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/blocks.ts#L465-L514)、[attachBlockId](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/blocks.ts#L520-L532)。
- 三级锚点解析：[anchor.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/anchor.ts#L88-L201)。阈值与置信度是本规格的直接依据。
- 跨文档轻量引用：[ref.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/ref.ts#L16-L129)。
- 块 ID 注入命令与引用批量修复入口：[main.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/main.ts#L363-L385)、[main.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/main.ts#L970-L1035)。
- 章节/标题树构建：[outline.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/outline.ts#L71-L142)。注意：任何 heading 都会进入 `headingPath`，包括 `## #s` / `### #r` 这类带语义标记的 heading。

**story-web 侧**

- 剧本解析：`parseScript` 与 `parseDialogue`，支持「第X集/第X幕/场X」、`场景:`/`情绪:`、`角色名:(动作)台词`：[parser.ts](file:///workspace/story-web-fcol4r4p/src/engine/parser.ts#L55-L194)。
- 场景/对白/镜头/元素类型：[types.ts](file:///workspace/story-web-fcol4r4p/src/engine/types.ts#L49-L99)、[StoryElement](file:///workspace/story-web-fcol4r4p/src/engine/types.ts#L184-L247)。
- 镜头生成与转场循环：[storyboard.ts](file:///workspace/story-web-fcol4r4p/src/engine/storyboard.ts#L104-L175)。
- 角色名归一化、别名榨取、精确/模糊匹配：[reference.ts](file:///workspace/story-web-fcol4r4p/src/engine/reference.ts#L24-L82)。
- 元素自动抽取（角色来自对白说话人）：[elements.ts](file:///workspace/story-web-fcol4r4p/src/engine/elements.ts#L282-L330)。
- 剧本符号规范（`内 家 日`、`△`、`(V.O.)`、`(O.S.)`、`(内心独白)`）：[screenplaySymbols.ts](file:///workspace/story-web-fcol4r4p/src/engine/screenplaySymbols.ts#L27-L33)。
- 剪辑台把 `shot.transition` 标为「入场转场」：[EditorView.vue](file:///workspace/story-web-fcol4r4p/src/views/EditorView.vue#L144)。

**IR v1.1 侧（冻结契约，不修改）**

- 顶层：`ir_version / revision / base_revision / command_id / work / scenes / characters / dialogues / shots`。
- 场景：`scene_id / order / act / title / place / time_of_day / summary / anchor?`。
- 角色：`character_id / name / aliases / role_type / refs[]`。
- 台词：`dialogue_id / scene_id / shot_id|null / speaker_id / text / parenthetical / order`。
- 锚点：`md_file / block_id / heading_path[] / fingerprint`。
- 投影：`StoryboardProjection v1.1`、`ProjectionHostState`（`style / updatedAt / sceneSources / elements / shots / otherElements`）。
- 枚举：景别 8 档、转场 6 档、情绪 8 档、`role_type` 含 `unspecified`、来源端 `story-web / kify / ir`。
- **对象校验拒绝未知字段**。因此 IR 必须保持裸对象；导出信封必须把 `ir/host/meta` 分开放，不能把附加字段塞进 IR。

### 1.3 IR v1.1 对本规格的硬约束

| 约束 | 影响 |
| --- | --- |
| `scene_id / character_id / dialogue_id / speaker_id / text / title / block_id` 均有 `minLength: 1` | 空 ID、空标题、空台词不能进 IR；空台词必须跳过并告警 |
| `dialogue.speaker_id` 必须引用已存在的 `characters[].character_id` | 未解析说话人必须有占位角色，不能留空 |
| `dialogue.shot_id` 可为 `null` | 纯文本导入时全部为 `null` |
| `shots` 可为空数组 | L0 不生成镜头，合法 |
| `scene.act / summary / place / time_of_day` 允许空串 | 解析不到时不编造 |
| `scene.title` 必须非空 | 空 `#s` 用「未命名场景」兜底 |
| `anchor` 可选，但出现时四个字段都非空 | 无块 ID 时要么不输出锚点，要么用合成 ID 并告警 |
| 枚举严格，不做隐式推断 | 景别/转场/情绪/角色主次必须在词表内，否则告警或留空 |

### 1.4 非目标

- 不修改 IR v1.1 的字段、枚举、schema。
- 不在适配器里调用 LLM 做语义猜测；全部规则确定性。
- 不在 P3 生成镜头；`shots` 由 story-web 现有 `generateShots` 或后续导演链路产生。
- 不把 IR 的修改回写 Markdown。
- 不新增 `#` 标记；复用现有六类剧本段与五类 Modevol。
- 不解决多名说话人同时说话、歌词/诗歌、字幕轨等 IR 没有的形态。

---

## 2. L0 语法规范

### 2.1 标记与块形态

Lenscript 的块由 `splitBlocks` 切出，语义标记可以写在段落行首，也可以写在 heading 文本里。适配器同时接受两种形态：

| 语义 | 段落形态 | 标题形态 | 说明 |
| --- | --- | --- | --- |
| 场景 | `#s 码头·黄昏` | `## #s 码头·黄昏` | 推荐标题形态，便于大纲/导图 |
| 角色 | `#r 阿棠（配角；棠棠）` | `### #r 阿棠` | 角色声明是全局的，不是「本场角色表」 |
| 动作 | `#a 阿棠把沈砚拽出货舱。` | `#### #a ...` | 进入 `scene.summary` |
| 对白 | `#l 阿棠：船靠岸了。` | `#### #l 阿棠：船靠岸了。` | 见第 4 节 |
| 括注 | `#p 压低声音` | `#### #p ...` | 绑定相邻对白 |
| 转场 | `#x 淡出` | `## #x 淡出` | 场景边界提示 |
| 描述 | `#d 退潮后的旧码头。` | `## #d ...` | 进入 `scene.summary`；控制行见 2.3 |

`#d/#e/#v/#t/#c` 是 Modevol 语义标签，不是剧本段。本规格只把 `#d` 当作场景描述，其余按「注释/续写」处理（见 2.5）。

### 2.2 推荐剧本骨架

```markdown
---
title: 归潮
episode: 1
aspect: 9:16
pipeline: cinematic
work_id: wrk_guichao
---

# 第01集

## 第一幕

### #s 码头·黄昏
#d 地点：南澳旧码头
#d 时间：黄昏
#d 内外：外
#d 退潮后的旧码头，木栈桥延伸进画面深处。
#a 阿棠把沈砚从货舱里拽出来，远处传来汽笛。
#d 情绪：紧张、压抑

#r 沈砚（主角；阿砚、砚哥）
#e 28 岁，沉默寡言，左眉有旧疤，常穿深色风衣。

#r 阿棠（配角；棠棠）
#e 22 岁，短发，动作利落，说话带海边口音。

#r 老周（群演）
#e 码头看守，话少，手电总攥在左手。

#l 阿棠：船靠岸了，别磨蹭。
#p 声音压低
#l 沈砚（先别出声）：先别出声。
#l @老周 这潮水不对。
#x 淡出

### #s 旧屋·夜
#d 地点：堤岸旧屋
#d 时间：夜
#d 情绪：悲伤
#a 两人躲进旧屋，阿棠逼问沈砚到底在躲谁。
#l 阿棠：你还要躲多久？
#l 沈砚：躲到潮退。
#x 叠化

## 第二幕

### #s 码头·深夜
#d 地点：南澳旧码头
#d 时间：深夜
#d 情绪：恐惧
#a 潮水回涨，沈砚在船灯下看见不该出现的人影。
```

设计要点：

- 场景用 `#s` 标题；第一幕/第二幕是**结构 heading**，不带语义标记，只用于 `act`。
- `#r` 建议集中放在第一场之前；角色声明是全局的。
- `#e` 紧跟在 `#r` 后，作为角色小传；它进宿主状态，不进 IR 角色。
- `#p` 紧跟在 `#l` 后，绑定上一句台词；也可以写成行内 `（...）`。
- `#x` 放在一场末尾，表示「进入下一场」的转场提示。

### 2.3 控制行

在 `#d` 的正文里，以下前缀是**控制行**，不进 `scene.summary`：

| 控制行 | 目标 | 示例 |
| --- | --- | --- |
| `地点:` / `场景:` / `环境:` / `location:` | `scene.place` | `#d 地点：南澳旧码头` |
| `时间:` / `时段:` / `time:` | `scene.time_of_day` | `#d 时间：黄昏` |
| `内外:` / `空间:` / `space:` | L0 元数据 `scene_space`（IR 无此字段） | `#d 内外：外` |
| `情绪:` / `基调:` / `氛围:` / `emotion:` | L0 元数据 `scene_emotions`（IR 场景层无此字段） | `#d 情绪：紧张、压抑` |

规则：

1. 控制行**优先于场景标题解析**。例如标题是 `码头·黄昏`，`#d 地点：南澳旧码头` 会把 `place` 覆盖为「南澳旧码头」。
2. `场景:` / `环境:` 的值如果本身是 `内/外·地点·时段` 形式，按 3.2 的标题语法继续拆；否则整段进 `summary`，不硬塞 `place`。
3. 同一控制行出现多次时，第一次生效，后续发 `duplicate-control-line` 警告。
4. 控制行只从 `#d` 里识别；`#a` 里的「时间：」按动作正文处理，避免误伤。
5. 控制行原文保留在 `sceneSources`，不丢失。

### 2.4 标题与语义标记混用

这是一个必须显式处理的坑：`splitBlocks` 会把**所有** heading 压入 `headingPath`，包括 `### #r 阿棠`、`#### #a ...`。如果直接拿 `headingPath` 当 `act`，角色/动作标题会污染幕结构。

适配器的处理：

| 用途 | 取值 | 说明 |
| --- | --- | --- |
| **IR 锚点 `heading_path`** | `DocBlock.headingPath` 原样 | 必须与 `resolveAnchor` 的 `samePath` 口径一致，否则三级兜底失效 |
| **`scene.act`** | 适配器自己维护的「结构标题栈」 | 只压入**不带任何语义标记**的 heading；跳过 `#s/#r/#a/#l/#p/#x` 与 `#d/#e/#v/#t/#c` |
| **场景结束判定** | 结构标题层级 ≤ 当前场景层级时收束 | 见 3.2 的分组算法 |

推荐写法：结构 heading（集/幕/章）不要带语义标记；剧本段尽量用段落形态，或只在 `#s` 上用标题形态。这样 `heading_path` 与 `act` 的差异最小，锚点最稳。

### 2.5 兼容旧模板

Lenscript 自带的旧模板是这样的：

```markdown
## #s 第一场景
#d 地点、时间、整体氛围。

### #r 角色名
#e 年龄、外貌、性格。

#### #a （动作描述）
#v 可观察的行为细节。

#### #l
#t （对白内容及其推进作用）
```

适配器必须兼容，而不是把这些内容当垃圾丢掉。兼容矩阵：

| 形态 | 处理 |
| --- | --- |
| `#l` 正文为空，后面紧跟 `#v` / `#t` / 无标记段落 | 把后者的正文当作台词正文；`legacy-dialogue-body` 警告 |
| `#l 只有角色名`（无冒号），后面紧跟 `#v` / `#t` / 无标记段落 | 若角色名命中已声明角色，则作为说话人，后者作为台词正文；`legacy-speaker` 警告 |
| `#a` 后面紧跟 `#v` | `#v` 作为动作细节，追加到该动作正文，用「；」连接 |
| `#r` 后面紧跟一个或多个 `#e` | `#e` 作为角色小传，进 `host.elements[character_id]` |
| `#v` / `#t` / `#e` 不在上述上下文 | 进 L0 元数据 `annotations`，不丢，但不进 IR |
| `#c` 任意位置 | 进 L0 元数据 `annotations`，不丢，但不进 IR |
| 连续多个 `#p` | 用「；」连接后绑定同一句台词 |

注意：旧模板里 `#t` 的语义是「迁移」，但被当作台词正文使用。适配器按**位置**判断，而不是按 Modevol 语义判断；这是兼容旧数据的必要妥协。

---

## 3. 字段映射表

### 3.1 文档级（frontmatter → work / host）

| L0 | IR v1.1 | 宿主 / 备注 |
| --- | --- | --- |
| `title:` | `work.title` | 缺失时取第一个结构 H1，再退文件名，再退「未命名作品」 |
| `episode:` / `episode_no:` | `work.episode_no` | 整数 ≥ 1；缺失默认 1 |
| `aspect:` | `work.aspect` | 必须是 `9:16 / 16:9 / 1:1 / 4:3`；非法值告警并回退 `9:16` |
| `pipeline:` | `work.pipeline` | `sketch / cinematic`；缺失默认 `sketch` |
| `work_id:` / `project_id:` | `work.work_id` | 缺失用 `wrk_` + 稳定哈希 |
| `style:` | 不进 IR | 进 `ProjectionHostState.style`（`anime / cinematic-3d / pixar-3d / ink-wash`） |
| 文件路径 | `scene.anchor.md_file` | vault 相对路径，含 `.md` |
| 文件更新时间 | `ProjectionHostState.updatedAt` | 纯函数默认 0；宿主导入时可覆盖 |

`revision / base_revision / command_id` 由调用方传入，不从 Markdown 猜测：

- 首次导入：`revision = 0`，`base_revision = null`，`command_id = "import:lenscript:<md_file>"`。
- 再次导入：`revision = previous.revision + 1`，`base_revision = previous.revision`，`command_id` 必须唯一。

### 3.2 场景（`#s` → IRScene）

| IR 字段 | 来源与规则 |
| --- | --- |
| `scene_id` | `"scn_" + stableId(块 ID 或 路径+序号)`；见 7.4 |
| `order` | 文档顺序，0-based；只统计显式 `#s` 场景与隐式场景 |
| `act` | 结构标题栈 join `"·"`；**不含**场景自身标题；无结构标题时为空串 |
| `title` | `#s` 后的文本（去掉 `%%...%%` 注释）；为空时用「未命名场景」 |
| `place` | 控制行 `地点:` 优先；否则按标题语法拆；拆不出为空串 |
| `time_of_day` | 控制行 `时间:` 优先；否则按标题语法拆；拆不出为空串 |
| `summary` | 场景内 `#d` 非控制行 + `#a` + 无标记叙述块，按文档顺序用 `\n` 连接；不截断 |
| `anchor` | 见第 5 节；无块 ID 时按 `anchorMode` 决定省略或合成 |

**标题语法（place / time_of_day）**

```text
scene-title := segment (sep segment){0,2}
sep         := "·" | "/" | "／" | "｜" | "|" | " - " | "—"
segment     := indoor-outdoor | place | time
indoor-outdoor := 内 | 外 | 内外 | 内景 | 外景 | INT | EXT | INT/EXT
time        := 清晨 | 早晨 | 上午 | 中午 | 下午 | 黄昏 | 傍晚 | 夜 | 夜晚 |
               深夜 | 凌晨 | 黎明 | 日 | 白天 | 雨夜 | 雪夜 | 阴天 | ...
```

算法：

1. 先剥离标题前缀的场景编号：`^\d+([-.]\d+)?[.、 ]\s*` 或 `^第[0-9一二三四五六七八九十百]+[场幕章节]\s*`。编号保留在 `title`，只影响拆分。
2. 若第一段是内外景词，记录到 L0 元数据 `scene_space`，从 place 中移除。
3. 若最后一段命中时间词表（最长匹配），作为 `time_of_day`，从 place 中移除。
4. 剩余段用 `·` 连接作为 `place`。
5. 若标题没有分隔符，且不是「内外景 + 时间」的明显组合，则整段作为 `place`，`time_of_day` 留空；不猜测。

示例：

| 标题 | place | time_of_day | 备注 |
| --- | --- | --- | --- |
| `码头·黄昏` | 码头 | 黄昏 | 最常见 |
| `内·南澳旧码头·黄昏` | 南澳旧码头 | 黄昏 | `内` 进 `scene_space` |
| `内 家 日` | 家 | 日 | 空格分隔，首段内外景、末段时间 |
| `旧屋·夜` | 旧屋 | 夜 | |
| `码头` | 码头 | 空 | 不猜时间 |
| `1. 码头·黄昏` | 码头 | 黄昏 | 编号不影响 |

**场景分组算法**

1. 顺序扫描 `splitBlocks` 的结果；跳过 `frontmatter` / `code` / `table`。
2. 维护 `actStack`：遇到**无任何语义标记**的 heading 时，按层级压栈/弹栈；遇到带标记的 heading 不压栈。
3. 遇到 `#s`：
   - 收束当前场景；
   - `act = actStack.join("·")`；
   - 若 `#s` 是 heading，记录其层级为 `sceneLevel`；若是段落，`sceneLevel = actStack` 末级 heading 的层级（无则为 0）。
4. 遇到结构 heading 且层级 ≤ `sceneLevel`：收束当前场景；后续内容若在下一个 `#s` 之前出现，创建隐式场景（见第 6 条）。
5. 遇到 `#x`：记录当前场景的转场提示，不结束场景。
6. 在第一个 `#s` 之前出现 `#l/#a/#d`：创建隐式场景，标题取最近结构 heading 或「未命名场景」，`anchor` 仅在内容块有块 ID 时输出；`implicit-scene` 警告。
7. 场景 `source`（宿主 `sceneSources`）= 从 `#s` 起始行到下一个 `#s` 起始行前一行，保留原文与块 ID。

### 3.3 角色（`#r` → IRCharacter + 宿主元素）

| IR / 宿主字段 | 来源与规则 |
| --- | --- |
| `character_id` | `"chr_" + stableId(块 ID 或 归一化名字)`；见 7.4 |
| `name` | `#r` 正文中第一个括号/斜杠前的部分，trim |
| `aliases` | 括号内非角色词，按斜杠、顿号、逗号、分号、竖线分隔的别名；按归一化去重，排除 name 本身 |
| `role_type` | 括号内角色词：`主角/男主/女主/主要 → main`；`配角/反派/次要 → supporting`；`群演/龙套/路人/临时 → extra`；无 → `unspecified` |
| `refs` | `[]`；L0 不承载参考图，后续由 story-web 元素库按 name/aliases 绑定 |
| `host.elements[id].description` | 紧跟在 `#r` 后的第一个 `#e` 段 |
| `host.elements[id].details` | 其余 `#e` 段，按顺序用 `\n` 连接 |
| `host.elements[id].anchor` | `""`；留给 story-web 用户填视觉锚定词 |
| `host.elements[id].createdAt/updatedAt` | 纯函数默认 0；宿主导入时可覆盖 |

语法：

```text
role-line := "#r" WS name [ "（" annotations "）" | "(" annotations ")" ] [ "/" alias ... ]
annotations := token (sep token)*
sep := "、" | "," | "，" | "/" | "｜" | "|" | "；" | ";"
```

示例：

| L0 | name | aliases | role_type |
| --- | --- | --- | --- |
| `#r 沈砚` | 沈砚 | `[]` | unspecified |
| `#r 沈砚（主角；阿砚、砚哥）` | 沈砚 | `[阿砚, 砚哥]` | main |
| `#r 阿棠（配角；棠棠）` | 阿棠 | `[棠棠]` | supporting |
| `#r 老周（群演）` | 老周 | `[]` | extra |
| `#r 林雪 / 小雪` | 林雪 | `[小雪]` | unspecified |
| `#r 艾琳·Irene` | 艾琳·Irene | `[]` | unspecified |

规则：

1. **角色声明是全局的**。`#r` 不表示「本场角色表」；IR 场景没有角色字段，场景登场信息由镜头 `character_ids` 派生。
2. 同一个归一化名字多次出现时合并：别名取并集，`role_type` 取第一个显式值，保留第一个 ID；`duplicate-character` 警告。
3. 别名冲突（两个角色共享同一别名）不自动改名；`alias-conflict` 警告，说话人解析时判为歧义并走回退。
4. 角色描述只进宿主状态，不进 IR。IR 角色只有名字、别名、主次、参考图。
5. L0 元数据额外保存 `scene_cast`（本场 `#r` 声明的角色），供 story-web 填充 `Scene.characters`；IR 不承载。

### 3.4 台词与括注（`#l` / `#p` → IRDialogue）

| IR 字段 | 来源与规则 |
| --- | --- |
| `dialogue_id` | `"dlg_" + stableId(块 ID 或 场景ID+局部序号)`；见 7.4 |
| `scene_id` | 所属场景 ID |
| `shot_id` | 首次导入为 `null`；增量合并时保留旧值（若镜头仍存在） |
| `speaker_id` | 见第 4 节；必须存在于 `characters[]` |
| `text` | 说话人前缀之后、去掉首个括号括注后的正文；保留内部换行；trim |
| `parenthetical` | 行内首个 `（...）` / `(...)` 的内容，加上相邻 `#p` 的内容；无则为 `""` |
| `order` | 全局 0-based 文档顺序（跨场景单调递增，与 IR golden 一致） |

规则：

1. **行内括注**：先解析说话人，再在剩余正文中找**第一个**括号对，内容进 `parenthetical`，并从 `text` 删除。这与 story-web `parseDialogue` 的 `BRACKET_ACTION` 口径一致。
2. **独立 `#p`**：若上一个非空块是同一场景的 `#l`，绑定上一句；否则若下一个非空块是 `#l`，绑定下一句；都没有则进 `scene.summary` 并告警 `unattached-parenthetical`。
3. 多个括注用「；」连接，保持文档顺序。
4. `#p` 文本若自带外层括号，先剥掉括号再存。
5. `text` 为空（只有说话人或只有括注）→ 跳过该台词，`empty-dialogue` 警告；不编造「……」。
6. 多行 `#l`：块内换行保留为 `\n`；去掉首尾空行与行尾空格。
7. `%%...%%` 注释在语义解析前剥离，原文保留在 `sceneSources`。
8. 轻量 Markdown 内联标记（`**`、`*`、`==`、反引号、`[[目标|别名]]`）在 `text` 中剥成纯文本；原文保留在 `sceneSources`。
9. `V.O.` / `O.S.` / `内心独白` 不做特殊字段，原样保留在 `parenthetical`；IR 没有「发声通道」字段（见第 6 节）。

### 3.5 动作、转场、情绪

| L0 | IR v1.1 落点 | 规则 | 兜底 |
| --- | --- | --- | --- |
| `#a` 动作 | `scene.summary`（按文档顺序拼接） | 一段一个主要动作；`#v` 紧随其后时并入该段 | L0 元数据 `actions[]` 保留逐条动作与块 ID；`sceneSources` 保留原文 |
| `#x` 转场 | IR 场景层无字段；有镜头时写下一场首镜 `shot.transition` | 关键词映射到 6 档转场；`transition_source = { system: "ir", raw: <IR值>, exact: true }` | 无镜头时进 L0 元数据 `transitions[]`；未知词告警 `transition-unmapped` |
| `情绪:` 控制行 | IR 场景层无字段；有镜头时写 `shot.emotion` | 按 story-web 八情绪词表与中文别名解析；多个情绪去重保序 | 无镜头时进 L0 元数据 `scene_emotions`；story-web 导入时填 `Scene.declaredEmotions` |
| `#d` 非控制行 | `scene.summary` | 场景描述，按文档顺序 | `sceneSources` 保留原文 |

**转场关键词表**

| IR 值 | 关键词（最长匹配优先） |
| --- | --- |
| `cut` | 切、硬切、切至、直切、CUT |
| `fade` | 淡入、淡出、渐隐、渐显、黑场、FADE |
| `flash` | 闪白、白闪、闪、FLASH |
| `dissolve` | 叠化、溶、溶接、DISSOLVE |
| `wipe` | 划像、划、WIPE |
| `zoom` | 变焦、推近、拉远、ZOOM |

规则：

1. `#x` 的语义是「从当前场进入下一场」；story-web 的 `shot.transition` 是「入场转场」，所以有镜头时写到**下一场首镜**，而不是当前场末镜。
2. 没有下一场（片尾转场）时不硬塞到末镜；进 L0 元数据并告警 `transition-tail`。
3. 关键词只做**词表精确匹配**，不做模糊猜测；未知词保留原文、告警，不设默认 `cut`。
4. 转场原文（如「切至天台」）保留在 L0 元数据，IR 只存映射后的枚举与来源留痕。
5. `transition_source.exact` 描述的是 IR 来源端（`system: "ir"`）能否原样还原，不描述中文词到枚举的同义映射；后者记录在 L0 元数据 `transitions[].exact`。

**情绪解析**

1. `情绪:` 后按 `、,，;；/|→` 与空白切分。
2. 每个 token 先查 IR 八情绪英文键与中文标签，再查 story-web 的同义词表（愤怒/怒/暴怒、悲伤/难过/痛苦、喜悦/开心/幸福、恐惧/害怕/惊恐、震撼/震惊、紧张/焦虑、决心/坚定、压抑/沉重…），长词优先。
3. 只认**显式声明**的情绪；不从动作/对白文本推断。推断留给 story-web 现有链路。
4. 映射失败的 token 告警 `emotion-unmapped`，不阻断导入。
5. 有镜头时，只填充 `emotion` 缺失的镜头；不覆盖已有镜头情绪。

### 3.6 非剧本块

| 块类型 | 处理 |
| --- | --- |
| 无标记 heading | 结构标题；进 `actStack`；不进 `summary` |
| 带标记 heading | 按对应语义处理（`#s` 场景、`#r` 角色等）；**不**进 `actStack` |
| 无标记段落 / 列表 / 引用（场景内） | 追加到 `scene.summary`；保留原文 |
| 表格 | 忽略；`ignored-block` 信息级警告 |
| 代码围栏 | 忽略；`ignored-block` 信息级警告 |
| frontmatter | 只读已知键；其余忽略 |
| `%%...%%` 注释 | 语义解析前剥离；原文保留 |
| 空块 / 空行 | 跳过 |

### 3.7 与 story-web 宿主结构的落点

| IR / 投影 | story-web `Project` 落点 | 说明 |
| --- | --- | --- |
| `work.work_id` | `Project.id` | 首次导入可用 IR work_id；已有项目则保留原 id |
| `work.title / episode_no / aspect / pipeline` | `Project.title / episode / aspect / pipeline` | 直接对应 |
| `ProjectionScene.id / act / title / description / source` | `Scene.id / act / title / description / source` | `description` 即 IR `summary` |
| `ProjectionScene.place / time_of_day` | **无对应字段** | 建议 P4 给 `Scene` 增加可选 `place?` / `timeOfDay?`；否则只能进 `description` 或 L0 元数据 |
| `ProjectionScene.dialogues[].character / text / action` | `Dialogue.character / text / action` | `action` 即 IR `parenthetical` |
| `ProjectionScene.characters` | `Scene.characters` | 由镜头 `character_ids` 派生；无镜头时为空，需用 L0 元数据 `scene_cast` 补 |
| `ProjectionScene.emotions` | `Scene.emotions` | 由镜头情绪派生；无镜头时为空，需用 L0 元数据 `scene_emotions` 补 |
| `ProjectionElement`（character） | `StoryElement`（kind `character`） | `description/anchor/details` 来自宿主状态；`refs` 来自 IR |
| `ProjectionElement`（location/prop…） | `StoryElement`（对应 kind） | IR 只承载 character；其余走 `host.otherElements` |
| `ProjectionShot` | `Shot` | 景别/转场按 IR 映射降档；`emotion` 数组取首值给 `Shot.emotion`，全量留在 IR |
| `IRSceneAnchor` | **无对应字段** | 建议 P4 给 `Scene` 增加可选 `anchor?`；否则需项目级 sidecar 保存 |
| L0 元数据 `scene_cast` | `Scene.characters` | 导入时补齐 |
| L0 元数据 `scene_emotions` | `Scene.declaredEmotions` / `Scene.emotions` | 导入时补齐 |
| L0 元数据 `transitions` | 生成镜头时应用 | 写到下一场首镜 `Shot.transition` |
| L0 元数据 `actions` | `Scene.description` 已含；逐条动作留作下游分镜提示 | 不额外建 IR 字段 |

---

## 4. `#l` 显式说话人方案

### 4.1 语法

```text
dialogue-line := "#l" WS dialogue-body
dialogue-body := explicit-speaker | legacy-body

explicit-speaker :=
    "@" name [ inline-paren ] WS text
  | name [ inline-paren ] (":" | "：") text

inline-paren := "（" paren-text "）" | "(" paren-text ")"

legacy-body := text
```

约束：

- `#l` 后必须有空白（`matchTagAtLine` 要求标记后是空白或行尾），因此 `#l@阿棠` **不合法**；必须写 `#l @阿棠 台词`。
- `@` 形式的 `name` 到第一个空白结束，不支持空格；带空格的名字用冒号形式。
- 冒号形式的 `name` 最长 16 字符，与 story-web `parseDialogue` 的 `{1,16}` 对齐。
- 冒号只认第一个 `:` / `：`；名字里含冒号时用 `@` 形式。
- 行内括注只在**说话人前缀内**或**正文首个括号对**出现时被识别；正文后续括号不反复抠。

### 4.2 解析算法

对每个 `#l` 块，按以下顺序解析：

1. **剥标记与注释**：去掉块首 `#l`、`%%...%%`、块 ID。
2. **`@` 形式**：若正文匹配 `^@([^\s（(]{1,24})(?:[（(]([^）)]*)[）)])?\s+(.+)$`：
   - 基础名 = 捕获组 1；
   - 括号内容（捕获组 2，可选）= `parenthetical` 候选；
   - 正文 = 捕获组 3；
   - 若基础名未声明，创建隐式角色（`role_type = extra`），`undeclared-speaker` 警告；
   - 继续解析正文里的行内括注。
3. **冒号形式**：若正文匹配 `^([^:：\n]{1,16})\s*[:：]\s*(.+)$`：
   - 候选名 = 捕获组 1，trim；
   - 候选名内的括号括注先剥出，作为 `parenthetical` 候选；
   - 用 `normalizeCharName` 在「已声明角色名 + 别名」索引里做**精确**匹配：
     - 唯一命中 → 说话人；
     - 多命中 → `ambiguous-speaker` 警告，走 4.3 回退；
     - 零命中 → 若候选名「像名字」（见 4.5），创建隐式角色并告警；否则**不**当作说话人，整行按无说话人回退（保留冒号在正文里）。
4. **无显式说话人**：走 4.3 的五级回退。
5. **剥离行内括注**：在正文里找第一个括号对，内容并入 `parenthetical`，从 `text` 删除。
6. **空正文**：`text` 为空则跳过该台词，`empty-dialogue` 警告。

### 4.3 无说话人旧文本的五级回退

| 级别 | 规则 | 置信度 | 警告 |
| --- | --- | --- | --- |
| 1 | 显式 `@` 或冒号命中 | 1.0 | 无（未声明时 `undeclared-speaker`） |
| 2 | 同一场景内，向上跳过 `#e` 块后最近的 `#r` 是唯一候选 | 0.9 | `speaker-from-preceding-role` |
| 3 | 全局已声明角色恰好 1 个 | 0.7 | `speaker-from-single-cast` |
| 4 | 同场景上一句台词的说话人不是占位角色 | 0.5 | `speaker-inherited` |
| 5 | 固定占位角色 `chr_unspecified` | 0.0 | `speaker-unresolved` |

规则细节：

- 第 2 级只在同一场景内扫描；跨 `#s` 不继承。`#r` 与 `#l` 之间允许有 `#e`，但不能有 `#a/#p/#l/#x`。
- 第 3 级只认**全局**角色数；有 2 个及以上候选时不用「最近出现」猜。
- 第 4 级只继承**上一句**，不继承更早；上一句是占位角色时不继承（否则会把所有未解析台词粘成一个说话人）。
- 第 5 级必须保证 IR 的 `speaker_id` 非空且可引用。
- 每一句的解析结果写进 L0 元数据 `speaker_resolution`，供 UI 显示「低置信度说话人」并引导用户补 `#r` 或 `@`。

### 4.4 占位角色

当且仅当至少一句台词落到第 5 级时，向 `characters[]` 追加一个固定角色：

```json
{
  "character_id": "chr_unspecified",
  "name": "未标注说话人",
  "aliases": [],
  "role_type": "extra",
  "refs": []
}
```

- ID 固定，保证多次导入稳定，不会每次生成新角色。
- 所有未解析台词共用这一个占位角色；这是明确的取舍（见 6.1）。
- 宿主导入时把 `chr_unspecified` 映射为 `StoryElement`，`description = "来自 Lenscript 未标注说话人的旧台词"`，便于用户在 story-web 里改名/合并。
- 若用户后续补了 `#r` 或 `@`，下次导入不再产生占位角色；旧台词按新说话人更新。

### 4.5 边界案例

| 输入 | 结果 | 说明 |
| --- | --- | --- |
| `#l 阿棠：船靠岸了。` | 说话人 阿棠，text「船靠岸了。」 | 已声明角色 |
| `#l 阿棠: 船靠岸了。` | 同上 | 半角冒号 |
| `#l 阿棠（压低声音）：先别出声。` | 说话人 阿棠，parenthetical「压低声音」，text「先别出声。」 | 前缀括注 |
| `#l 沈砚：他说：先别出声。` | 说话人 沈砚，text「他说：先别出声。」 | 只认第一个冒号 |
| `#l @老周 这潮水不对。` | 说话人 老周（未声明则隐式创建） | `@` 逃生口 |
| `#l @老周（喘气） 这潮水不对。` | 说话人 老周，parenthetical「喘气」 | `@` + 前缀括注 |
| `#l 一盒烟，还有火吗？` | 走五级回退 | 旧无说话人文本 |
| `#l 阿棠` + 下一块 `#v 台词` | 说话人 阿棠，text「台词」 | 旧模板兼容 |
| `#l` + 下一块 `#t 台词` | 走回退，text「台词」 | 旧模板兼容 |
| `#l 阿棠：` | 跳过，`empty-dialogue` | 空台词不能进 IR |
| `#l ：台词` | 无说话人，走回退 | 候选名为空 |
| `#l 众人：上！`（未声明「众人」） | 若「众人」像名字则隐式创建；否则回退 | 建议显式 `#r 众人（群演）` |
| `#l 旁白：三年后。`（未声明） | 同上；建议 `#r 旁白（群演）` 或 `#l @旁白 三年后。` | 旁白不是保留词 |
| `#l 阿棠（V.O.）：三年后。` | parenthetical「V.O.」 | IR 无发声通道字段 |
| `#l 阿棠（内心独白）：……` | parenthetical「内心独白」 | 同上 |

「像名字」的判定（仅用于冒号形式零命中时决定是否创建隐式角色）：

- 长度 1–16；
- 不含句末标点 `。！？!?，,；;、`；
- 不含常见句子助词 `的/了/着/过/吗/呢/吧/啊/呀/嘛`；
- 不在停用词表：`他/她/它/我/你/您/他们/她们/我们/你们/大家/众人/有人/某人/对方/两人/三人/所有人/场景/情绪/环境/地点/时间/画面/镜头/字幕/标题/备注/动作`；
- 否则不当作说话人，整行走无说话人回退。

> 设计取舍：冒号形式优先服务「已声明角色」，避免把「他说：」误判成角色「他说」。未声明角色用 `@` 逃生口，语义明确、零歧义。

---

## 5. 锚点策略

### 5.1 锚点对象

IR 只给**场景**锚点：

```json
{
  "md_file": "剧本/第01集.md",
  "block_id": "ls-3f9a1c",
  "heading_path": ["第01集", "第一幕", "码头·黄昏"],
  "fingerprint": "码头 黄昏"
}
```

| 字段 | 取值 | 说明 |
| --- | --- | --- |
| `md_file` | vault 相对路径 | 与 Lenscript `TFile.path` 一致；含 `.md` |
| `block_id` | `DocBlock.blockId` | 只接受 Obsidian 合法块 ID `^[A-Za-z0-9-]+$`；非法/重复时见 5.4 |
| `heading_path` | `DocBlock.headingPath` 原样 | 必须与 `resolveAnchor` 的 `samePath` 口径一致 |
| `fingerprint` | `DocBlock.fingerprint`（`normalizeText` 结果） | **不是** SHA；字段名是历史命名。保留归一化文本才能做相似度匹配 |

> 关于 `fingerprint` 的契约歧义：IR schema 只要求非空字符串，冻结包的 golden 示例写成 `sha256:...` 只是示例，并不构成格式约束。本规格明确选择「归一化文本」作为语义，因为三级兜底需要相似度。如果契约方最终要求 `sha256:` 格式，则 IR 锚点只做精确等值，Lenscript 的相似度兜底改用 L0 元数据里的 `NodeRef.fingerprint`（见 5.5），二者不要混用。

`anchorMode` 三种模式：

| 模式 | 行为 | 适用 |
| --- | --- | --- |
| `strict`（默认） | 只有真实块 ID 才输出 `anchor`；否则省略并告警 `missing-block-id` | 不想改 Markdown 的纯导出 |
| `synthetic` | 无块 ID 时生成确定性合成 `block_id`，一级必不命中，靠二/三级兜底；告警 `synthetic-block-id` | 想保留锚点但不想写文件 |
| `inject` | 调用 `injectBlockIds` 把 ID 注入返回的 `markdown`，由调用方写回；一级可命中 | 用户确认「注入块 ID」 |

### 5.2 三级兜底

直接复用 [anchor.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/anchor.ts#L88-L201) 的判定：

| 级别 | 证据 | 匹配类型 | 状态 | 置信度 |
| --- | --- | --- | --- | --- |
| 1 | `blockId` 在 `byId` 中命中 | `id` | `ok` | 1.0 |
| 1b | 块 ID 命中但指纹相似度 < 0.995 | `id` | `ok` + `contentChanged` | 1.0 |
| 2 | `headingPath` 一致且指纹相似度 ≥ 0.55 | `heading` | `moved` | `0.5 + sim * 0.25` |
| 3 | 指纹相似度 ≥ 0.80（跨 heading 也能找） | `fingerprint` | `moved` | `0.6 + sim * 0.1` |
| 3b | 指纹相似度 ≥ 0.995 | `fingerprint` | `moved` | 0.8（路径一致 0.9） |
| 4 | 只有 `headingPath`、无指纹、且唯一命中标题块 | `heading` | `moved` | 0.6 |
| — | 候选置信度 < 0.5 | — | `broken` | 0 |

补充：

- 表中按「证据强度」排列，**不是** `findCandidate` 的 if 顺序。实际代码先判 `sim ≥ 0.995` 的精确指纹，再判 `headingPath + sim ≥ 0.55`，再判 `sim ≥ 0.8`；实现时不要按表格行序写分支。
- 指纹相似度是字符二元组 Dice 系数，见 [similarity](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/blocks.ts#L99-L124)。
- `fingerprint` 为空时不会进入 2/3 级；因此场景标题不能为空。
- 第 4 级只对 heading 块生效，且 `resolveAnchor` 只在**没有指纹**时走；本适配器始终带指纹，所以一般不会用到，但保留为兼容。
- IR 锚点没有 `offsetHint`，同分候选只能按文档顺序稳定取第一个；这是 IR v1.1 的已知限制。

### 5.3 解析伪代码

```ts
const index = indexAnchors(markdown)
const res = resolveAnchor(index, {
  blockId: anchor.block_id,
  headingPath: anchor.heading_path,
  fingerprint: anchor.fingerprint,
  // IR 没有 offsetHint；L0 内部可用 NodeRef.offsetHint 补强
})

switch (res.status) {
  case "ok":
    // 内容可能已改：res.contentChanged
    break
  case "moved":
    // 需要把 res.block 的当前位置写回 L0 元数据；block 无 ID 时可用旧 ID 重挂
    break
  case "broken":
    // 保留旧锚点，标记 anchorStatus = "broken"，UI 提示人工确认
    break
}
```

### 5.4 修复与写回

| 场景 | 处理 |
| --- | --- |
| `moved` 且目标块无块 ID | 用 `attachBlockId(markdown, blockIndex, 旧ID)` 把旧 ID 重挂回去（Lenscript 已支持）；返回新的 `markdown` 由调用方写回 |
| `moved` 且目标块已有新 ID | 更新 IR 锚点的 `block_id / heading_path / fingerprint`；提升 `revision` |
| `ok` + `contentChanged` | 更新 `fingerprint`；提升 `revision`；场景内容以 Markdown 为准 |
| `broken` | 不删除锚点；L0 元数据记 `anchorStatus: "broken"`；UI 提示「场景已找不到」 |
| 块 ID 重复 | `indexAnchors` 把首次出现放进 `byId`，重复项进 `duplicateBlockIds`；适配器对重复项**不输出锚点**，改用合成 ID 派生实体 ID，并告警 |
| 块 ID 非法（含下划线/中文等） | 不输出锚点；告警 `invalid-block-id`；建议运行块 ID 清理 |
| 文件被重命名/移动 | `md_file` 失效，锚点全断；L0 元数据可按文件名/basename 做一次人工修复，IR 本身不自动跨文件找回 |

### 5.5 实体引用（L0 元数据）

IR 只锚场景，但 Lenscript 侧需要锚角色/台词，才能做增量导入不重复。L0 元数据里保存 `NodeRef`（[ref.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/ref.ts#L16-L66)）：

```ts
interface LenscriptEntityRefs {
  scenes: Record<string, NodeRef>      // scene_id → 场景块
  characters: Record<string, NodeRef>  // character_id → #r 块
  dialogues: Record<string, NodeRef>   // dialogue_id → #l 块
}
```

`NodeRef` 比 IR 锚点多出 `offsetHint / range / label / kind`，因此：

- Lenscript 内部重导入优先用 `NodeRef`，同分时按原行号偏移优先；
- IR 消费方（story-web/Kify）只拿到 IR 场景锚点，按三级兜底；
- 两套锚点不混用：IR 锚点是跨端契约，`NodeRef` 是编辑器内部增强。

### 5.6 锚点限制

1. **IR 锚点没有 `offsetHint`**：同分候选按文档顺序取第一个，长文档中可能偏移。
2. **`heading_path` 含语义标记 heading**：如果场景嵌在 `### #r` 下面，锚点路径会包含角色标题；这是 `splitBlocks` 的真实路径，必须原样保存才能解析。`act` 另走结构标题栈，二者不混。
3. **段落形态的 `#s` 不在 `heading_path` 末位**：`#s 场景名` 作为段落时，`DocBlock.headingPath` 只到外层 heading，不含场景名；场景名由 `fingerprint` 承载。标题形态 `## #s 场景名` 才会把场景名放进 `heading_path`。适配器两种都支持，但不要假设末位一定是场景名。
4. **指纹是归一化文本，不是内容哈希**：改标点/大小写不影响，改实词会影响；这正是重定位需要的。如果契约方要求 SHA，见 5.1 的歧义说明。
5. **`md_file` 是路径，不是文件 ID**：文件移动会导致全断；P3 不做跨文件找回。
6. **合成 ID 只能走二/三级**：`synthetic` 模式下不要声称一级命中。

---

## 6. 不可映射字段与取舍

### 6.1 总表

| L0 字段/形态 | 为什么进不了 IR v1.1 | 处置 | 风险 | 缓解 |
| --- | --- | --- | --- | --- |
| `#a` 动作 | IR 没有 action 节点；镜头才有 `visual_prompt` | 拼进 `scene.summary`；L0 元数据保留逐条动作 | 动作粒度与「动作/台词交错顺序」在 L1 丢失（IR 把 summary 与 dialogues 分开） | 下游分镜读取 L0 元数据/原文；`actions[].order` + `sceneSources` 保留原始顺序 |
| `#x` 转场 | IR 只有 `shot.transition`，没有场景级转场 | 有镜头时写下一场首镜；否则 L0 元数据 | 纯文本导入时转场不生效 | story-web 生成镜头时应用 `transitions[]` |
| `情绪:` | IR 只有 `shot.emotion`，没有场景情绪 | 有镜头时补 `shot.emotion`；否则 L0 元数据 | 纯文本导入时场景情绪丢失 | story-web 导入时填 `Scene.declaredEmotions` |
| `#e` 角色小传 | IR 角色只有 name/aliases/role_type/refs | 进 `host.elements[id].description/details` | 宿主状态丢了就丢 | 导出信封同时带 host；story-web 落 `StoryElement` |
| `#v/#t/#c` 注释 | IR 无注释字段 | L0 元数据 `annotations[]` | 跨端不可见 | UI 显示；需要时人工转成正文 |
| `#r` 场景登场 | IR 场景没有 characters | L0 元数据 `scene_cast` | 无镜头时 `Scene.characters` 为空 | story-web 导入时用 `scene_cast` 补 |
| `内外` | IR 场景没有 indoor/outdoor | L0 元数据 `scene_space` | 地点类型丢失 | story-web `StoryElement.space` |
| 角色参考图 | L0 没有素材引用 | IR `refs = []` | 首次导入无视觉身份 | story-web 元素库按 name/aliases 匹配 |
| 场景/道具元素 | IR 只承载 character | 可选 `host.otherElements`；默认不派生 | 地点/道具一致性资产缺失 | P4 从 `#s/#d` 派生 location/prop |
| `#l` 多说话人/合唱 | IR `speaker_id` 单值 | 建「众人」角色，或拆成多句 | 同时说话无法表达 | 拆句；未来 IR v1.2 |
| V.O./O.S./内心独白 | IR 无发声通道字段 | 保留在 `parenthetical` | TTS/配音无法区分 | 约定括注词；未来 IR 字段 |
| 歌词/诗歌/字幕 | IR 无对应类型 | 按对白/动作处理 | 类型丢失 | 原文保留；下游特殊处理 |
| 节拍/停顿 | IR 只有 `shot.beats` | 保留在 `text`/`parenthetical` | 文本层无法结构化 | 下游分镜拆 beats |
| 场号（`1-1`） | IR 的 `order` 是文档顺序 | 保留在 `title`；不解析为 order | 手工场号与 order 不一致 | 建议用 `#s` 顺序；场号只做展示 |
| 镜头七要素/时长/产物 | L0 不写分镜 | `shots = []` | IR 单独不完整 | 由 story-web `generateShots` 或导演链路生成 |
| `style` | IR 不承载画风 | `host.style` | 纯 IR 消费方看不到 | 投影带 `style`；Kify 可忽略 |
| `Scene.place/time_of_day/anchor` 的宿主字段 | story-web `Scene` 类型没有 | 建议 P4 扩展可选字段 | 应用投影时字段无家可归 | 暂存 L0 元数据/项目 sidecar |

### 6.2 镜头层缺口（最重要的取舍）

IR v1.1 是 **L1 故事板**，`shots` 是导演决策，不是文本层能凭空生成的。P3 明确：

- 纯 Markdown 导入 → `shots: []`。
- 场景的 `summary` 只承载「这场发生了什么」，不假装是镜头 prompt。
- `#a` 的逐条动作、`#x` 的转场、`情绪:` 的基调，都在 L0 元数据里等下游消费。
- 如果业务要求「导入即有镜头」，那是 P4/P5 的镜头生成阶段，不是 P3 文本层。

这样做的好处：IR 永远是合法的、可校验的；不会用模板镜头污染用户的分镜工作。

### 6.3 宿主字段缺口

story-web 的 `Scene` 没有 `place / time_of_day / anchor`。投影层有，但落到 `Project.Scene` 时无家可归。三个选项：

| 选项 | 做法 | 评价 |
| --- | --- | --- |
| A（推荐） | P4 给 `Scene` 增加可选 `place? / timeOfDay? / anchor?` | 非破坏性；投影字段不丢；未来可回写 IR |
| B | 把 `place/time_of_day` 拼进 `Scene.description` 前缀 | 会污染 prompt/展示，不推荐 |
| C | 放项目级 sidecar，`Scene` 不扩字段 | 可行但查询不便；anchor 需要额外索引 |

P3 规格按 A 记录，但不在本轮改代码。

### 6.4 L0 元数据

```ts
interface LenscriptL0Meta {
  v: "l0-1"
  md_file: string
  entity_refs: LenscriptEntityRefs
  scene_emotions: Record<string, IREmotion[]>
  scene_cast: Record<string, string[]>          // scene_id → character_id[]
  scene_space: Record<string, "indoor" | "outdoor" | "mixed" | "">
  actions: Record<string, Array<{
    order: number
    text: string
    block_id?: string
    line: number
  }>>
  transitions: Array<{
    after_scene_id: string
    raw: string
    ir: IRTransition | null
    exact: boolean
    applied_to_shot_id?: string
  }>
  annotations: Array<{
    kind: "e" | "v" | "t" | "c" | "other"
    text: string
    block_id?: string
    line: number
    attached_to?: string
  }>
  speaker_resolution: Record<string, {
    speaker_id: string
    confidence: number
    rule: "explicit" | "preceding-role" | "single-cast" | "inherited" | "placeholder"
  }>
  warnings: LenscriptWarning[]
}
```

存放位置二选一：

- 导出信封 `<basename>.lens-ir.json` 的 `meta` 字段（推荐，随 IR 一起走）；
- `.lens.json` 的 `_lens_ir` key（编辑器内部缓存，便于下次导出复用）。

---

## 7. 适配器设计

### 7.1 模块边界

```text
lenscript-obsidian/
  src/core/ir/
    contract.ts      // IR v1.1 类型/枚举的本地镜像（或依赖 @storin/storyboard-ir）
    types.ts         // LenscriptImportOptions / Result / L0Meta / Warning
    parseL0.ts       // Markdown → LenscriptDoc（纯函数）
    speaker.ts       // 说话人解析与回退
    ids.ts           // 稳定 ID
    anchors.ts       // IR 锚点构建/解析（复用 core/anchor）
    buildIR.ts       // LenscriptDoc → StoryboardIR + host + meta
    validate.ts      // IR 校验 + 跨表引用检查
    export.ts        // 信封序列化
    index.ts         // 公共出口
```

原则：

- `src/core/ir/*` **不 import `obsidian`**，与现有 `src/core/*` 一致，可在 Node 下单测。
- `main.ts` 只做 Obsidian 适配：读文件、弹确认、写回注入的块 ID、写 `.lens-ir.json`。
- 不在适配器里调用 LLM；不做网络请求。
- IR 契约可用两种方式锁定：
  1. 直接依赖 `@storin/storyboard-ir`（推荐，若跨仓依赖可接受）；
  2. 把 `types.ts/enums.ts/schema/*` 作为只读快照 vendoring，并加 `IR_VERSION === "1.1"` 与 golden 校验，防止漂移。

### 7.2 数据结构

```ts
interface LenscriptImportOptions {
  mdFile: string                  // vault 相对路径，含 .md
  workId?: string                 // 覆盖 frontmatter
  revision?: number
  baseRevision?: number | null
  commandId?: string
  previous?: StoryboardIR         // 增量合并
  previousHost?: ProjectionHostState
  anchorMode?: "strict" | "synthetic" | "inject"
  defaultAspect?: IRAspect        // 默认 9:16
  defaultPipeline?: IRPipeline    // 默认 sketch
  deriveLocationElements?: boolean // 默认 false
}

interface LenscriptWarning {
  code: string
  severity: "info" | "warn" | "error"
  message: string
  blockIndex?: number
  startLine?: number
  entityId?: string
  suggestion?: string
}

interface LenscriptImportResult {
  ir: StoryboardIR
  host: ProjectionHostState
  meta: LenscriptL0Meta
  markdown: string                // 可能含注入的块 ID
  warnings: LenscriptWarning[]
}
```

### 7.3 处理流水线

| 阶段 | 输入 | 输出 | 关键动作 |
| --- | --- | --- | --- |
| 1. 切块 | Markdown | `DocBlock[]` | `splitBlocks`；跳过 frontmatter/code/table |
| 2. 提取文档级 | frontmatter + headings | `WorkSeed` | title/episode/aspect/pipeline/work_id/actStack |
| 3. 分组场景 | blocks | `SceneDraft[]` | `#s` 起场景；结构 heading 收束；隐式场景 |
| 4. 解析内容 | SceneDraft | `SceneDraft + 角色/台词/动作/注释` | 控制行、`#r`、`#l`、`#p`、`#a`、`#x`、`情绪:` |
| 5. 说话人解析 | 台词草稿 + 角色表 | `speaker_id` + 置信度 | 五级回退；占位角色 |
| 6. ID 与锚点 | 场景/角色/台词 | 稳定 ID + IR 锚点 | `anchorMode`；`NodeRef` 进 meta |
| 7. 组装 IR | 草稿 | `StoryboardIR` | `work/scenes/characters/dialogues`；`shots` 合并旧值或空 |
| 8. 宿主状态 | 草稿 + 旧 host | `ProjectionHostState` | `sceneSources/elements/shots/otherElements` |
| 9. 校验 | IR | `ParseResult` | `validateIR` + 跨表引用检查；失败不返回半成品 |
| 10. 序列化 | IR/host/meta | 信封 JSON | 稳定键序；可选 `serializeIR` |

### 7.4 稳定 ID 算法

Lenscript 已有 32 位 FNV-1a [hashText](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/blocks.ts#L127-L134)，输出 6 位 base36。为避免大项目碰撞，规格要求 **12 位稳定哈希**：

```ts
function stableHash12(seed: string): string {
  return hashText(seed) + hashText("v2:" + seed)   // 6 + 6
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 24)
}
```

| 实体 | 公式 | 稳定性 |
| --- | --- | --- |
| `work_id` | `wrk_` + stableHash12(mdFile or title) | 文件/标题变则变；建议 frontmatter 固定 |
| `scene_id` | `scn_` + 有块 ID 用 `sanitizeId(blockId)`，否则 stableHash12(`${mdFile}\|S\|${headingPath.join("/")}\|${order}`) | 有块 ID 最稳；无 ID 时标题/顺序变则变 |
| `character_id` | `chr_` + 有块 ID 用 `sanitizeId(blockId)`，否则 stableHash12(`C\|${normalizeCharName(name)}`) | 名字不变则稳；改名视为新角色 |
| `dialogue_id` | `dlg_` + 有块 ID 用 `sanitizeId(blockId)`，否则 stableHash12(`${scene_id}\|D\|${localOrder}`) | 有块 ID 最稳；无 ID 时插入会漂移 |
| 占位角色 | 固定 `chr_unspecified` | 永远稳定 |

碰撞处理：

- 生成后放入 `used` 集合；冲突时追加 `-2`、`-3`。
- 同一文档内同类实体的 ID 必须唯一；跨文档由 `md_file` 参与哈希。
- 块 ID 重复时，首次使用原 ID，后续用哈希+后缀；后续实体不输出锚点（见 5.4）。
- **ID 作用域是单个 IR/单个作品**。Obsidian 块 ID 只在文件内唯一；本适配器按单文件导入。如果 story-web 要把多章 IR 合并进一个项目，必须在 ID 前加 chapter 作用域，或改用全局 `work_id` 参与哈希，避免跨章碰撞。

### 7.5 增量合并（再次导入）

| 情况 | 策略 |
| --- | --- |
| `previous` 为空 | 首次导入：`revision = 0`，`shots = []`，所有 `dialogue.shot_id = null` |
| 场景 ID 仍存在 | 更新 `act/title/place/time_of_day/summary/anchor`；保留该场景的 `shots` |
| 场景 ID 消失 | 其 `shots` 不能再引用不存在的场景；从 IR 删除并告警 `shots-orphaned`；story-web 侧应先入回收站 |
| 台词 ID 仍存在 | 更新 `speaker_id/text/parenthetical/order`；保留 `shot_id`（若镜头仍存在） |
| 台词 ID 消失 | 删除；若原来挂了镜头，告警 `dialogue-removed` |
| 新台词 | `shot_id = null` |
| 角色 ID 仍存在 | 更新 `name/aliases/role_type/refs`；保留 `host.elements[id]` 的视觉字段 |
| 角色 ID 消失 | 删除；若仍被 `shot.character_ids` 引用，告警 `character-orphaned` 并阻止导入（IR 引用完整性） |
| `shot_no` | 按 `(scene.order, shot.order)` 重新编号 1-based 全局镜号 |
| `revision` | `previous.revision + 1`；`base_revision = previous.revision` |
| `host` | 合并 `sceneSources/elements/shots/otherElements`；旧值优先保留人工字段 |

导入必须是**事务性**的：先构造完整 IR/host/meta，校验通过后再交给宿主应用；任何 `error` 级警告都不返回半成品。

### 7.6 警告码

| 码 | 级别 | 含义 | 建议 |
| --- | --- | --- | --- |
| `missing-block-id` | warn | 场景无块 ID，未输出锚点 | 运行「注入块 ID」或改用 `synthetic` |
| `synthetic-block-id` | info | 使用了合成块 ID | 一级锚点不可用，靠指纹兜底 |
| `invalid-block-id` | warn | 块 ID 不合法或重复 | 清理块 ID |
| `duplicate-block-id` | warn | 文档内块 ID 重复 | 首次生效，后续不锚定 |
| `implicit-scene` | warn | 无 `#s` 但出现了剧本内容 | 补 `#s` |
| `empty-scene` | info | 场景无内容 | 确认是否空场 |
| `empty-dialogue` | warn | `#l` 无正文 | 补台词或删除 |
| `undeclared-speaker` | warn | 说话人未在 `#r` 声明，已隐式创建 | 补 `#r` 或保留隐式角色 |
| `ambiguous-speaker` | warn | 名字/别名多命中 | 用 `@` 或 Unique 别名 |
| `speaker-unresolved` | warn | 落到占位角色 | 补 `#r` / `@` / 单角色场景 |
| `speaker-inherited` | info | 继承上一句说话人 | 确认是否正确 |
| `speaker-from-preceding-role` | info | 用前一个 `#r` 作为说话人 | 确认是否正确 |
| `speaker-from-single-cast` | info | 单角色场景自动补说话人 | 确认是否正确 |
| `duplicate-character` | warn | 角色重复声明，已合并 | 合并别名/删除重复 |
| `alias-conflict` | warn | 别名冲突 | 改用唯一别名 |
| `duplicate-control-line` | info | 控制行重复，首次生效 | 清理 |
| `unattached-parenthetical` | warn | `#p` 未绑定台词，已进 summary | 调整位置 |
| `transition-unmapped` | warn | 转场词不在词表 | 用标准词或保留原文 |
| `transition-tail` | info | 片尾转场无下一场 | 确认是否片尾 |
| `emotion-unmapped` | warn | 情绪词无法映射 | 用八情绪标准词 |
| `ignored-block` | info | 表格/代码等被忽略 | 无需处理 |
| `legacy-dialogue-body` | info | 旧模板 `#l` + `#v/#t` 兼容 | 建议改成行内台词 |
| `legacy-speaker` | info | 旧模板「角色名 + 正文」兼容 | 建议改成冒号形式 |
| `shots-orphaned` | warn | 场景删除导致镜头失去归属 | 先入回收站 |
| `dialogue-removed` | warn | 台词删除但曾挂镜头 | 确认镜头台词引用 |
| `character-orphaned` | error | 角色删除但镜头仍引用 | 阻止导入，先处理镜头 |

### 7.7 传输与验证

导出信封（建议文件名 `<basename>.lens-ir.json`）：

```json
{
  "kind": "lenscript-ir-export",
  "v": "1.0",
  "ir": { "ir_version": "1.1", "revision": 0, "base_revision": null, "command_id": "import:lenscript:剧本/第01集.md", "work": {}, "scenes": [], "characters": [], "dialogues": [], "shots": [] },
  "host": { "style": "anime", "updatedAt": 0, "sceneSources": {}, "elements": {}, "shots": {}, "otherElements": [] },
  "meta": { "v": "l0-1", "md_file": "剧本/第01集.md", "entity_refs": {}, "scene_emotions": {}, "scene_cast": {}, "scene_space": {}, "actions": {}, "transitions": [], "annotations": [], "speaker_resolution": {}, "warnings": [] }
}
```

验证顺序：

1. `JSON.parse` 信封；
2. `validateIR(envelope.ir)` 必须 `ok`；
3. 跨表引用检查：`scene_id`、`speaker_id`、`shot_id`、`character_ids` 必须存在；
4. `toProjection(envelope.ir, envelope.host)` 必须成功（同时验证枚举降档/来源留痕）；
5. story-web 应用前，把当前项目快照入回收站/备份；
6. 应用后核对 counts、场景数、台词数、角色数、锚点数。

> IR 校验拒绝未知字段，所以**不要把 `host/meta` 塞进 `ir`**；信封是外层对象，不是 IR。

---

## 8. 适配器落地步骤

### 8.1 阶段表

| 阶段 | 目标 | 交付物 | 退出标准 |
| --- | --- | --- | --- |
| P3.0 契约锁定 | 防 IR 漂移 | `contract.ts` 或依赖；golden `ep01.ir.golden.json`；`IR_VERSION` 断言 | `npm test` 中契约版本/字段快照通过 |
| P3.1 L0 解析器 | Markdown → `LenscriptDoc` | `parseL0.ts`；场景分组、角色、台词、控制行、旧模板兼容 | 单测覆盖 2.2/2.5 样例 |
| P3.2 说话人 | 显式 + 五级回退 | `speaker.ts`；占位角色；置信度 | 单测覆盖 4.5 全部边界 |
| P3.3 ID 与锚点 | 稳定 ID + 三级兜底 | `ids.ts`、`anchors.ts`；`anchorMode` | 锚点仿真 5.3 通过 |
| P3.4 IR 组装 | IR + host + meta | `buildIR.ts`；增量合并 | `validateIR` 通过；golden 字段相等 |
| P3.5 校验与导出 | 事务性导出 | `validate.ts`、`export.ts`；信封 | 失败不产出半成品；信封可再解析 |
| P3.6 Obsidian 命令 | 用户可用 | `main.ts` 命令「导出 IR v1.1」；块 ID 注入确认 | 在 Obsidian 内能导出到 vault |
| P3.7 story-web 导入 | 宿主落地 | `irImport.ts`、`apply` 映射；导入预览 | Project 场景/台词/角色/锚点正确 |
| P3.8 回归验收 | 稳定 | 第 9 节用例全绿 | 验收表逐项有证据 |

### 8.2 文件清单（建议，不在本轮创建）

**lenscript-obsidian**

- `src/core/ir/contract.ts`：IR v1.1 类型/枚举/校验入口。
- `src/core/ir/types.ts`：Options/Result/L0Meta/Warning。
- `src/core/ir/parseL0.ts`：块 → 文档模型。
- `src/core/ir/speaker.ts`：说话人解析。
- `src/core/ir/ids.ts`：稳定 ID。
- `src/core/ir/anchors.ts`：IR 锚点构建/解析。
- `src/core/ir/buildIR.ts`：组装 IR + host + meta。
- `src/core/ir/validate.ts`：IR + 跨表校验。
- `src/core/ir/export.ts`：信封序列化。
- `src/core/ir/index.ts`：公共出口。
- `test/ir-parse.test.ts`、`test/ir-speaker.test.ts`、`test/ir-anchor.test.ts`、`test/ir-golden.test.ts`。
- `main.ts`：命令与文件读写（薄适配层）。

**story-web**

- `src/engine/irImport.ts`：读信封、校验、投影、应用。
- `src/engine/irApply.ts`：Projection → Project 的字段映射。
- `src/engine/types.ts`：P4 可选扩展 `Scene.place? / timeOfDay? / anchor?`。
- `test/ir-import.test.mjs`、`test/ir-apply.test.mjs`（沿用现有 esbuild bundle 测试方式）。

### 8.3 测试策略

1. **纯函数单测**：`src/core/ir/*` 不依赖 Obsidian，Node 直接跑。
2. **Golden 测试**：第 9.1 节样例 → 期望 IR（稳定序列化逐字节比较）。
3. **Schema 测试**：`validateIR` 通过；`serializeIR` 幂等；未知字段被拒。
4. **投影往返**：`toProjection(ir, host)` → `fromProjection` → IR 字段相等（允许 `revision/command_id` 由调用方指定）。
5. **锚点仿真**：删除块 ID、改标题、改正文、彻底删除四种情况，断言 `ok/moved/broken` 与置信度。
6. **兼容回归**：旧模板、无说话人、CRLF、frontmatter、`%%...%%`、代码围栏、重复块 ID。
7. **宿主应用**：Project 快照 → 导入 → counts/字段/回收站/镜头保留。
8. **失败路径**：空标题、空台词、非法枚举、角色被镜头引用却删除，必须报错且不写半成品。

---

## 9. 验收用例

### 9.1 基准样例

使用 2.2 节的 Markdown。预期：

| 项 | 期望 |
| --- | --- |
| `work` | `wrk_guichao / 归潮 / 1 / 9:16 / cinematic` |
| `scenes.length` | 3 |
| `scenes[0].act` | `第01集·第一幕` |
| `scenes[0].title` | `码头·黄昏` |
| `scenes[0].place` | `南澳旧码头`（控制行覆盖标题） |
| `scenes[0].time_of_day` | `黄昏` |
| `scenes[0].summary` | `退潮后的旧码头，木栈桥延伸进画面深处。\n阿棠把沈砚从货舱里拽出来，远处传来汽笛。` |
| `scenes[2].act` | `第01集·第二幕` |
| `characters` | `沈砚(main) / 阿棠(supporting) / 老周(extra)` |
| `dialogues.length` | 5 |
| `dialogues[0]` | 阿棠 / 「船靠岸了，别磨蹭。」/ parenthetical `声音压低` |
| `dialogues[1]` | 沈砚 / 「先别出声。」/ parenthetical `先别出声` |
| `dialogues[2]` | 老周 / 「这潮水不对。」/ parenthetical `""` |
| `shots` | `[]` |
| `meta.scene_emotions[scn0]` | `["tension","depression"]` |
| `meta.transitions[0]` | `after_scene_id = scn0, ir = "fade", raw = "淡出"` |
| `meta.scene_cast[scn0]` | `[chr_shenyan, chr_atang, chr_laozhou]` |

> 注：`#l 沈砚（先别出声）：先别出声。` 的括注与正文重复，仅用于演示「前缀括注」；正式剧本建议写成 `#l 沈砚：先别出声。` + `#p 压低声音`。

### 9.2 预期 IR 摘要

```json
{
  "ir_version": "1.1",
  "revision": 0,
  "base_revision": null,
  "command_id": "import:lenscript:剧本/第01集.md",
  "work": {
    "work_id": "wrk_guichao",
    "title": "归潮",
    "episode_no": 1,
    "aspect": "9:16",
    "pipeline": "cinematic"
  },
  "scenes": [
    {
      "scene_id": "scn_xxx",
      "order": 0,
      "act": "第01集·第一幕",
      "title": "码头·黄昏",
      "place": "南澳旧码头",
      "time_of_day": "黄昏",
      "summary": "退潮后的旧码头，木栈桥延伸进画面深处。\n阿棠把沈砚从货舱里拽出来，远处传来汽笛。",
      "anchor": {
        "md_file": "剧本/第01集.md",
        "block_id": "ls-xxxxxx",
        "heading_path": ["第01集", "第一幕", "码头·黄昏"],
        "fingerprint": "码头 黄昏"
      }
    }
  ],
  "characters": [
    {
      "character_id": "chr_xxx",
      "name": "沈砚",
      "aliases": ["阿砚", "砚哥"],
      "role_type": "main",
      "refs": []
    }
  ],
  "dialogues": [
    {
      "dialogue_id": "dlg_xxx",
      "scene_id": "scn_xxx",
      "shot_id": null,
      "speaker_id": "chr_xxx",
      "text": "船靠岸了，别磨蹭。",
      "parenthetical": "声音压低",
      "order": 0
    }
  ],
  "shots": []
}
```

### 9.3 验收用例表

| ID | 用例 | 输入 | 期望 | 断言 |
| --- | --- | --- | --- | --- |
| AC-01 | 基准样例 | 2.2 节 | 3 场 / 3 角色 / 5 台词 / 0 镜头 | counts + 字段逐项 |
| AC-02 | 场景标题解析 | `#s 内·南澳旧码头·黄昏` | place 南澳旧码头 / time 黄昏 / space indoor | meta.scene_space |
| AC-03 | 控制行优先 | 标题 `码头·黄昏` + `#d 地点：旧码头` | place 旧码头 | 控制行覆盖 |
| AC-04 | 动作聚合 | 多个 `#a` 与 `#d` 交错 | summary 保持文档顺序 | 逐行相等 |
| AC-05 | 角色别名 | `#r 沈砚（主角；阿砚、砚哥）` | aliases `[阿砚,砚哥]` / main | IRCharacter |
| AC-06 | 角色小传 | `#r` + `#e` | IR 无 description；host.elements 有 | host 断言 |
| AC-07 | 行内括注 | `#l 阿棠（压低声音）：台词` | parenthetical 压低声音 / text 台词 | IRDialogue |
| AC-08 | 独立 `#p` | `#l` + `#p` | parenthetical 绑定上一句 | IRDialogue |
| AC-09 | 显式 `@` | `#l @老周 台词` | 隐式角色 + warning | characters + warnings |
| AC-10 | 未声明冒号 | `#l 阿棠：台词` 无 `#r` | 若像名字则隐式创建；否则回退 | 按 4.5 |
| AC-11 | 旧无说话人 | `#l 台词` | 五级回退；最差占位 | speaker_resolution |
| AC-12 | 旧模板 | `#### #l` + `#t 台词` | text=台词；legacy 警告 | IRDialogue |
| AC-13 | 单角色兜底 | 场景 1 个 `#r` + 无说话人 `#l` | 该角色；置信度 0.7 | speaker_resolution |
| AC-14 | 继承兜底 | 上一句有说话人 + 下一句无 | 继承；置信度 0.5 | speaker_resolution |
| AC-15 | 占位角色 | 多角色场景 + 无说话人 | `chr_unspecified`；不丢台词 | characters + dialogues |
| AC-16 | 别名冲突 | 两角色共享别名 | `alias-conflict` + 歧义回退 | warnings |
| AC-17 | 锚点一级 | 场景有块 ID | `ok` / confidence 1 | resolveAnchor |
| AC-18 | 锚点二级 | 删块 ID + 标题小改 | `moved` / match heading | resolveAnchor |
| AC-19 | 锚点三级 | 删块 ID + 标题大改但正文近似 | `moved` / match fingerprint | resolveAnchor |
| AC-20 | 锚点断裂 | 整段删除 | `broken` | resolveAnchor |
| AC-21 | 重复块 ID | 两个场景同 ID | 后续不锚定 + warning | warnings |
| AC-22 | 增量导入 | previous IR + 新 Markdown | revision+1；镜头保留；新台词 shot_id=null | IR 差异 |
| AC-23 | 删除场景 | previous 有镜头，场景消失 | `shots-orphaned`；不产生悬空引用 | warnings + IR |
| AC-24 | 枚举非法 | `aspect: 21:9` / `pipeline: foo` | 回退默认 + warning | work |
| AC-25 | CRLF/围栏 | CRLF、代码块、表格 | 不误解析；块数正确 | splitBlocks 结果 |
| AC-26 | 投影往返 | 导出 → toProjection → fromProjection | IR 字段相等 | deepEqual |
| AC-27 | story-web 应用 | 导入信封 | Scene/Dialogue/StoryElement 数量与字段正确 | Project 断言 |
| AC-28 | 事务失败 | 删除被镜头引用的角色 | error；不写半成品 | 抛错/拒绝 |

### 9.4 锚点仿真

使用 Lenscript 现有 `indexAnchors` / `resolveAnchor`，构造：

| 初始 | 变更 | 期望 |
| --- | --- | --- |
| `### #s 码头·黄昏 ^ls-a1` | 无 | `ok`，`match=id`，confidence 1 |
| 同上 | 删除 `^ls-a1`，正文不变 | `moved`，`match=fingerprint`，confidence ≥ 0.8 |
| 同上 | 删除 `^ls-a1`，标题改「码头·傍晚」 | `moved`，`match=heading`（同 heading 路径 + 相似度 ≥ 0.55） |
| 同上 | 删除整场 | `broken`，confidence 0 |
| 同上 | 标题改成完全无关 | 可能 `broken`（相似度 < 0.5） |
| 无块 ID | 标题不变 | 合成 ID 一级不命中；指纹 0.8+ → `moved` |

> 具体阈值以 [anchor.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/anchor.ts#L103-L139) 为准；上面是行为级验收，不是重新定义阈值。

---

## 10. 开放问题与建议

| # | 问题 | 建议 |
| --- | --- | --- |
| 1 | story-web `Scene` 是否增加 `place/timeOfDay/anchor` 可选字段？ | 建议 P4 增加；否则投影字段无家可归，IR 锚点在宿主侧丢失 |
| 2 | `#x` 写到下一场首镜还是当前场末镜？ | 建议下一场首镜；story-web 把 `transition` 标为「入场转场」 |
| 3 | 场景情绪是否要进 IR？ | IR v1.1 冻结，不能加；建议 L0 元数据 + story-web `declaredEmotions` |
| 4 | 导出时是否自动注入块 ID？ | 默认 `strict` 不写文件；UI 询问后再 `inject`，避免静默改稿 |
| 5 | 适配器放 Lenscript 还是共享包？ | 建议 Lenscript 本地 `src/core/ir`；契约依赖/快照 `@storin/storyboard-ir`；story-web 只做导入应用 |
| 6 | `众人` / 多人同时说话怎么处理？ | 先建一个「众人」角色或拆句；IR v1.2 再考虑多说话人 |
| 7 | V.O./O.S./内心独白是否要独立字段？ | 当前用 `parenthetical` 约定；若配音链路需要，IR v1.2 增加 `vocal_channel` |
| 8 | 角色别名与角色词混在括号里是否可接受？ | 接受，但建议用 `；` 分隔「角色词；别名」，减少歧义 |
| 9 | IR 锚点 `fingerprint` 用归一化文本还是 `sha256:`？ | 建议归一化文本以支持相似度兜底；若契约方坚持 SHA，IR 只做精确等值，相似度改用 L0 `NodeRef.fingerprint` |

---

## 附录 A：IR v1.1 字段速查

| 对象 | 字段 |
| --- | --- |
| `StoryboardIR` | `ir_version / revision / base_revision / command_id / work / scenes / characters / dialogues / shots` |
| `IRWork` | `work_id / title / episode_no / aspect / pipeline` |
| `IRScene` | `scene_id / order / act / title / place / time_of_day / summary / anchor?` |
| `IRSceneAnchor` | `md_file / block_id / heading_path[] / fingerprint` |
| `IRCharacter` | `character_id / name / aliases[] / role_type / refs[]` |
| `IRCharacterRef` | `ref_id / value / tag / label?` |
| `IRDialogue` | `dialogue_id / scene_id / shot_id\|null / speaker_id / text / parenthetical / order` |
| `IRShot` | `shot_id / scene_id / order / shot_no / shot_size / shot_size_source / angle / composition / lighting / tone / motion / transition / transition_source / duration_sec / duration_source / emotion? / visual_prompt / video_prompt / character_ids[] / beats[] / outputs[] / canvas_ref\|null` |
| `IREnumSource` | `system: "story-web" \| "kify" \| "ir" / raw / exact` |
| `IRBeat` | `t / action` |
| `IROutput` | `kind: "image" \| "video" \| "audio" \| "other" / uri` |

枚举：

- 景别 8 档：`extreme-wide / wide / full / medium / medium-close-up / close-up / extreme-close-up / detail`
- 转场 6 档：`cut / fade / flash / dissolve / wipe / zoom`
- 情绪 8 档：`anger / sadness / joy / fear / awe / tension / resolve / depression`
- 角色主次：`main / supporting / extra / unspecified`
- 时长来源：`auto / override / import`
- 画幅：`9:16 / 16:9 / 1:1 / 4:3`
- 路线：`sketch / cinematic`

## 附录 B：参考代码位置

**Lenscript**

- 剧本标记：[script-types.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/script-types.ts#L26-L77)
- 块切分与指纹：[blocks.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/blocks.ts#L350-L438)
- 块 ID 注入/重挂：[blocks.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/blocks.ts#L465-L532)
- 三级锚点：[anchor.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/anchor.ts#L88-L201)
- 轻量引用：[ref.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/ref.ts#L16-L129)
- 标题树：[outline.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/src/core/outline.ts#L71-L142)
- 块 ID 命令：[main.ts](file:///workspace/lenscript-obsidian-1nkxcl6h/main.ts#L363-L385)

**story-web**

- 剧本解析：[parser.ts](file:///workspace/story-web-fcol4r4p/src/engine/parser.ts#L55-L194)
- 场景/对白/镜头类型：[types.ts](file:///workspace/story-web-fcol4r4p/src/engine/types.ts#L49-L99)
- 元素类型：[types.ts](file:///workspace/story-web-fcol4r4p/src/engine/types.ts#L184-L247)
- 镜头生成：[storyboard.ts](file:///workspace/story-web-fcol4r4p/src/engine/storyboard.ts#L104-L175)
- 角色名/别名匹配：[reference.ts](file:///workspace/story-web-fcol4r4p/src/engine/reference.ts#L24-L82)
- 元素抽取：[elements.ts](file:///workspace/story-web-fcol4r4p/src/engine/elements.ts#L282-L330)
- 剧本符号规范：[screenplaySymbols.ts](file:///workspace/story-web-fcol4r4p/src/engine/screenplaySymbols.ts#L27-L33)
- 入场转场：[EditorView.vue](file:///workspace/story-web-fcol4r4p/src/views/EditorView.vue#L144)

**IR v1.1（冻结契约）**

- `@storin/storyboard-ir`（package version 0.2.0）：
  - `src/enums.ts`：`IR_VERSION = "1.1"`、八景别、六转场、八情绪。
  - `src/types.ts`：`StoryboardIR / IRScene / IRCharacter / IRDialogue / IRShot / IRSceneAnchor`。
  - `src/schema/ir.ts`、`src/schema/shared.ts`、`src/schema/core.ts`：结构与枚举校验；拒绝未知字段。
  - `src/projection.ts`：`toProjection / fromProjection / ProjectionHostState`。
  - `src/mapping/*`：景别/转场/情绪的跨端映射与来源留痕。

---

> 本规格仅新增文档，不修改 `lenscript-obsidian` 或 `story-web` 的任何代码，也不产生 commit / push。
