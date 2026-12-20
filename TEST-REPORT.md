# lenscript-obsidian 本域测试报告（0.7.5 基线）

- 基线：默认分支 `trae/agent-68e8c67faa78e940` 最新提交 `dea2796`（0.7.5：拖回上级时合并菜单稳定出现）
- 环境：Linux / Node v22.23.4 / npm 10.9.9；Obsidian 1.x 宿主不可用
- 范围：Markdown 剧本语义、大纲导轨与侧栏同步、可编辑思维导图、嵌套白板、键盘/IME/可访问性、构建产物可加载性
- 结论：修复本域 22 个问题（高风险 7 个、中风险 9 个、低风险 6 个），新增 35 个用例；全量 165 用例通过，`tsc --noEmit` 与生产构建通过。未 commit / push / 部署。

## 一、问题清单

严重级别定义：高 = 数据丢失、结构损坏或跨文件写错；中 = 功能不符合预期、同步失效、明显 a11y 缺口；低 = 边界场景或体验问题。

### 高风险（已修复）

| ID | 问题 | 复现步骤 |
| --- | --- | --- |
| H1 | 「大纲 · 把当前结构回写 Markdown」会删掉 frontmatter、代码块、表格 | 笔记含 YAML frontmatter、``` 代码块、Markdown 表格 → 命令面板执行「大纲 · 把当前结构回写 Markdown」→ 确认 → 三类内容全部消失 |
| H2 | 回写把列表 / 引用降级成普通段落 | 笔记含 `- 列表项`、`> 引用` → 执行回写 → 列表符号与 `>` 丢失；再次解析时节点类型变成段落 |
| H3 | 回写生成非法块 ID，且每执行一次就累加一截 | 无块 ID 的笔记执行回写 → 标题行尾出现 `^h:1:0`（`:` 不是合法块 ID 字符，Obsidian 不认）→ 再执行一次 → 变成 `^h:1:0 ^h:1:0`，无限累积 |
| H4 | 标题拖到另一个标题下，level 不更新，回写后结构又变回去 | 大纲侧栏把 `# D` 拖到 `# A` 下 → 侧栏显示为子节点 → 执行回写 → 重新解析后 D 仍是根节点 |
| H5 | 大纲折叠一次就把 `.lens.json` 里的 `refs` 整块抹掉 | 笔记已有 `.lens.json`（含 `refs` 锚点引用）→ 在大纲侧栏折叠任意节点 → 等 300ms 保存 → `refs` 消失 |
| H6 | 白板撤销栈不随文件切换清空，会把 A 画布内容写进 B 画布 | 打开画布 A，拖动一张卡片（产生撤销快照）→ 同一标签页打开画布 B → 按 Ctrl+Z → B 被 A 的快照覆盖并自动保存 |
| H7 | 回写可能拿错文件的大纲（侧栏已关闭时） | 打开笔记 A（大纲 store 载入 A）→ 关闭大纲侧栏 → 打开笔记 B → 在 B 上执行回写 → 用 A 的节点位置去切 B 的 Markdown，B 内容被写乱 |

### 中风险（已修复）

| ID | 问题 | 复现步骤 |
| --- | --- | --- |
| M1 | 换文件继承上一篇的折叠状态 | 大纲侧栏折叠 A 的某标题 → 打开 B（标题 ID 可能相同）→ B 的对应节点直接是折叠状态 |
| M2 | 侧栏当前行高亮在任意重绘后消失 | 点选某场景行（高亮）→ 在同一行输入一个字符 → 内容重绘后高亮消失，直到光标再移动 |
| M3 | 侧栏高亮不跟随纯光标移动 | 用方向键 / 鼠标在正文里移动光标 → 侧栏高亮不动（代码里 `editor.on("cursor")` 在 Obsidian Editor 上不存在，是空调用） |
| M4 | 导轨刻度不跟随光标，跳转后也不更新 | 点击导轨某刻度跳转 → 高亮刻度仍停在原章节；纯移动光标同样不更新 |
| M5 | 侧栏拖拽被拒绝后落点错误（永远回 root） | 把父标题拖到自己的子标题上（非法）→ 代码回退到「插到目标前」，但用了平铺 DOM 找父行，恒为 null → 结果插到了根级 |
| M6 | 导轨 / 侧栏没有键盘路径与 ARIA | Tab 无法进入导轨或侧栏行；读屏只能读到零散文字，无法获知层级、展开状态 |
| M7 | 导图 / 脑图 / 白板节点几乎没有可访问性语义 | 读屏只能读到画布本身；任务复选框 `role=checkbox` 没有可读名称 |
| M8 | 中文输入法组词期间可能被 DOM 改写打断 | 在导图节点内用中文输入法输入，触发 `input` 时若文本与清洗结果不同会改写 `textContent` 并把光标移到末尾；Chromium 下会中断组词（代码审查结论，真机 IME 未实测） |
| M9 | 多 visibleRange 时剧本标记装饰整体消失 | 长文档出现多个可视区间且同一行跨区间 → 同一行被重复加装饰 → `RangeSetBuilder` 抛错 → 被 catch 后整篇 marker 装饰消失（边界场景） |

### 低风险（已修复）

| ID | 问题 | 复现步骤 |
| --- | --- | --- |
| L1 | 折叠会丢掉节点的 x/y，设置坐标又会丢掉 collapsed | 先 `setPosition` 再 `setCollapsed` → `.lens.json` 里只剩 `collapsed`，坐标丢失（反向同理） |
| L2 | 删除父节点后，子节点的布局记录残留在 `.lens.json` | 折叠子节点 → 删除其父节点 → 重载后出现「已消失节点」 |
| L3 | 侧栏「添加子节点」在 `.lens.json` 里写重复条目 | 通过右键菜单添加子节点 → 侧栏树和 extras/saved 各写一次 |
| L4 | `.nestmind` 节点编辑状态可能永久卡住 | 进入编辑时若取不到 `.ls-nm-text`，`editingId` 已被占用且不会复位 → 之后 Delete / Tab / Enter 全部失效 |
| L5 | 只读白板仍可通过 Ctrl+Z 写盘 | 只读画布中按 Ctrl+Z，撤销栈里若有本次会话早先的快照，会恢复并保存 |
| L6 | noteRef 子路径未转义正则 | 卡片 content 的 `subpath` 含 `(`、`[` 等字符 → `readExcerpt` 抛异常或误匹配，卡片显示错误 |

### 未修复 / 仅记录

| ID | 问题 | 级别 | 说明 |
| --- | --- | --- | --- |
| U1 | `injectBlockIds` 对表格把 `^id` 追加到最后一行表格行 | 中 | 可能破坏表格解析；Obsidian 对表格的块 ID 通常要求单独一行。改动会影响 `InjectedBlockId.endLine` 与引用锚点，需在 Obsidian 里实测后再动 |
| U2 | 导图 Tab 键把焦点困在画布（Tab=加子节点） | 中 | 键盘用户只能靠 Ctrl+Tab 离开；是否让 Shift+Tab / Esc 释放焦点属交互决策 |
| U3 | 节点、卡片不能逐个 Tab 聚焦 | 中 | 已补 `role/aria-*`，但仍是「画布级键盘操作」；完整 roving tabindex 改动较大 |
| U4 | 白板不监听 vault 外部修改，多窗口并发保存后写覆盖 | 中 | 需设计与 Obsidian 文件事件的合并策略，属白板保存模型问题 |
| U5 | 侧栏「添加子节点」只写 `.lens.json`，不回写 Markdown | 低 | 当前设计如此；用户需再执行回写才落到正文，建议文案说明 |
| U6 | `src/views/MindmapView.ts` 旧导图视图仍在打包但未注册 | 低 | 死代码增加包体，建议后续单独清理（跨域风险，未动） |
| U7 | `trackEditorCursor` / `watchActiveEditor` 仍调用不存在的 `editor.on` | 低 | 已被新增的 `selectionchange` 兜底覆盖；保留空调用无功能影响，建议后续删除 |
| U8 | 回写会规范化被移动子树的标题级别、保留列表原缩进 | 低 | 属当前数据结构转换策略，需产品确认是否符合预期 |

## 二、修复清单

补丁：[lenscript-fixes.patch](computer:///workspace/lenscript-obsidian-0y5al0xe/lenscript-fixes.patch)（相对基线 `dea2796`，已用干净 clone `git apply --check` 验证）。

不包含 `main.js`：已执行 `npm run build` 重新生成（工作区里的 `main.js` 是新的）。应用补丁后请重新构建。

| 文件 | 修复内容 |
| --- | --- |
| `src/core/outline.ts` | `serializeTree` 保留 frontmatter/代码块/表格；列表/引用前缀；生成合法且稳定的块 ID（幂等）；`reparent` 平移标题 level 并拒绝「标题挂到段落/标记块下」 |
| `src/views/OutlineStore.ts` | `load` 重置跨文件布局；`persist` 合并旧 sidecar 保留 `refs`；`setCollapsed/setPosition` 合并写；删除子树同步清理 saved；去掉重复 custom 条目；新增 `filePath` |
| `main.ts` | 回写命令先校验大纲 store 与当前文件一致，不一致则重新载入 |
| `src/views/ScriptOutlineView.ts` | 重绘后恢复 active 行；`selectionchange` 同步光标；拖拽回退用节点 `parentId`；行级键盘（Enter/空格/↑↓/←→）与 `role=tree/treeitem`、`aria-level/expanded/label` |
| `src/editor/OutlineRail.ts` | 光标移动同步 active 刻度；跳转后立即更新；导轨可聚焦、面板行可 Tab/方向键操作、补 `aria-expanded/label/treeitem`；刻度加 `title` |
| `src/editor/scriptDecorations.ts` | 多 visibleRange 行去重，避免整篇装饰丢失 |
| `src/omm/view/Editor.ts` | 组词期间（`isComposing`）不改写 DOM；`compositionend` 补偿一次 |
| `src/omm/view/NodeRenderer.ts` | 节点 `role=treeitem`、`aria-level/label/expanded/selected`；任务复选框补可读名称 |
| `src/omm/view/Canvas.ts` | 画布与内容层补 ARIA 名称 / `role=tree` |
| `src/views/NestMindView.ts` | 画布/节点 ARIA；编辑状态只在拿到文本元素后置位；编辑结束把焦点收回画布 |
| `src/views/BoardView.ts` | 加载文件清空撤销/重做栈与交互态；只读禁止撤销/重做；noteRef 子路径正则转义；画布/卡片补 ARIA |
| `package.json` / `package-lock.json` | 新增 `jsdom` 开发依赖；`test` 脚本追加 4 个测试套件 |
| `test/regression.test.ts` | 新增：大纲回写内容保留、幂等 ID、标题重挂、sidecar refs、跨文件隔离、删除清理（9 例） |
| `test/omm-keyboard.test.ts` | 新增：增删节点、折叠、方向键、重排、reconcile（10 例） |
| `test/nboard.test.ts` | 新增：`.nboard` 嵌套卡往返、脏数据、连线清理、`.nestmind` 树（7 例） |
| `test/dom.test.ts` | 新增：阅读视图 marker 渲染、自定义标签、行内 Markdown 转义、任务 ARIA（9 例） |
| `test/stubs/obsidian.ts` | 测试用最小 Obsidian 桩（TFile / renderMath） |

## 三、测试与构建结果

### 基线

```
$ npm install            # 依赖安装成功
$ npm run build          # 成功，main.js 461,857 字节
$ npm test               # 16 个套件、130 个用例全部通过
```

### 修复后

```
$ npx tsc --noEmit
# 退出码 0，无类型错误

$ npm test
# 20 个套件、165 个用例：165 passed, 0 failed
# 明细：20 + 12 + 13 + 8 + 9 + 9 + 5 + 7 + 6 + 11 + 9 + 6 + 5 + 5 + 3 + 2
#      + 7（nboard）+ 10（键盘链路）+ 9（回归）+ 9（DOM）

$ npm run build
# 成功，main.js 457.1kb（468,048 字节）
# 确认 @codemirror/* 仍为 external require，未把 jsdom 打进产物
```

### 构建产物加载冒烟（无 Obsidian 宿主）

用桩 `obsidian` 模块 + jsdom 全局，`require("./main.js")`：

```
default export: function
has onload: function
manifest: lenscript 0.7.5 minApp 1.7.2
```

说明：这只证明单文件 bundle 语法完整、外部依赖解析正常、默认导出是可实例化的 Plugin 子类；**没有**实例化 Plugin、没有调用 `onload`、没有验证视图生命周期与 Obsidian 主题/移动端手势。

### 补丁可应用性

```
$ git clone . /tmp/basecheck && cd /tmp/basecheck && git apply --check lenscript-fixes.patch
# APPLY_CHECK_OK（HEAD = dea2796）
```

## 四、未覆盖项说明

1. **Obsidian 宿主行为**：插件真实加载、`onload` 注册命令、视图创建/销毁、设置面板、阅读视图真实 DOM 结构、主题 CSS 均未在宿主中验证。阅读视图测试用 jsdom 模拟，可能与 Obsidian 实际输出（标签链接、包含块）有差异。
2. **CodeMirror 装饰器**：`scriptDecorations` 只做了代码级去重与纯函数测试，未用真实 `EditorView` 跑多 visibleRange 场景。
3. **移动端**：长按、双指缩放、手势冲突、移动端 IME 未验证。
4. **真实输入法**：IME 修复基于 Chromium 组词行为与代码路径分析，未在 macOS/Windows/移动端中文输入法实测。
5. **思维导图指针交互**：拖拽节点、拖拽连线、折叠按钮、视口平移缩放只测了底层 `EditPlan/tree`，没有 DOM 事件层测试。
6. **嵌套白板交互**：卡片拖拽、连线、分组、双击进入子画布、`.nestmind` 画布编辑只测了格式层与级联删除，未测 `BoardView` 交互与保存时序。
7. **可访问性**：只加了 ARIA 属性与键盘入口，未用 NVDA/VoiceOver 实测朗读顺序；Tab 焦点在导图画布内仍是设计性占用（见 U2/U3）。
8. **多窗口/多设备并发**：白板与大纲的跨窗口合并策略未覆盖（见 U4）。
9. **表格块 ID**：U1 需要 Obsidian 内实测，未改。
