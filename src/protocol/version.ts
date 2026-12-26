/**
 * Workbench Protocol 的版本与兼容策略（Task 2.1）。
 *
 * 依据 Rho 的原则：**UI 只依赖版本化协议，不依赖实现内部**。
 * 版本号是这条依赖关系的唯一凭据——UI 启动时握手，不匹配就响亮报错，
 * 不静默降级（规格 7.5）。
 */
/**
 * 1.1（2026-08-08）：新增凭证的三个操作。
 * 1.2（2026-08-08）：新增 `getProviders`——界面要列出可选 agent 才能建会话，
 *   此前只能靠硬编码猜。minor 递增 = 向后兼容的新增。
 * 1.3（2026-08-08）：新增 `subscribeSession` / `unsubscribeSession`。
 *   此前协议**只能写不能读会话**——`writeToSession` 有，读的一个都没有，
 *   也就是说界面根本拿不到 agent 的回复。这是 MVP 那条路上断掉的一环。
 * **2.0（2026-08-08，破坏性）**：会话读取从 `seq + 环形缓冲 + dropped` 改为
 *   `snapshot + revision`（借自 pi-protocol）。`subscribeSession` 的响应形状变了，
 *   事件信封整体替换，故 major 递增。同批新增 `abortSession` / `steerSession`。
 *   **换来的不只是简单**：旧设计跳号只能出声，新设计跳号可以重新取快照——能自愈。
 * 2.1（2026-08-09）：新增 `setSessionModel`，会话级模型覆盖（①-B″ · U2）。**这一行是补记的**——
 *   当时升了版号却没在这里留下说明，于是这个清单和实际版本对不上了。
 *   版本清单漏一条，它作为「唯一凭据」的作用就打了折。
 * 2.2（2026-08-09）：transcript 新增 `subagents` 条目（①-B″ · S1）。
 *   **一条记录装一组子 agent**，界面据此画 chip 组。
 *   minor 递增 = 向后兼容的新增：老界面遇到不认识的条目类型会被 zod 挡下，
 *   而握手时版本不匹配已经会响亮报错，所以不会静默画错。
 * 2.3（2026-08-09）：会话 `kind` 新增 `cli`（①-C）——外部 CLI 的 headless 模式。
 *   **判别式在协议里出现三处**（SessionSummary / getProviders / SessionSnapshot），
 *   三处一起加。漏一处的表现是「某条路径上这个会话凭空消失」，
 *   而 strict 校验会把它变成一个与业务无关的报错信息。
 *   仍是 minor：既有取值一个没动。
 * 2.4（2026-08-09）：cli agent 能报模型清单（`getProviders` 的 `models`），
 *   且 `setSessionModel` 的 `provider` 放宽为可选——**外部 CLI 没有 provider 概念**。
 *   放宽必填字段是**兼容的方向**（老客户端照旧会传），故仍是 minor。
 * 2.5（2026-08-10）：新增 `listKernels`（②-A · K2）——界面要能列出本机内核，
 *   **且必须连解释器路径一起列**。作者机器上五个 kernelspec 里三个是 conda 环境，
 *   光看名字分不出哪个是哪个，而挑错的后果是**跑在了另一个环境里而不自知**。
 *   响应里同时给 `problems`（坏掉的注册项）与 `shadowed`（被同名挡住的），
 *   两者都是「不静默」的直接要求。纯新增，故 minor。
 * 2.6（2026-08-10）：会话 `kind` 新增 `kernel`（②-A · K4），
 *   transcript 新增 `kernelOutput` 条目——内核的输出是**结构化条目**
 *   （图/表/报错各是一种东西），不是文本流。
 *   **判别式的三处一起加**（SessionSummary / getProviders / SessionSnapshot）——
 *   这条是 2.3 留下的教训：漏一处的症状是「某条路径上这个会话凭空消失」。
 *   仍是 minor：既有取值一个没动。
 * 2.7（2026-08-10）：`SessionSnapshot` 新增 `kernelInstanceId`（②-A · K5 · S13）。
 *   界面据它与每条输出自带的那个一比，判断输出是不是**上一个内核**算出来的。
 *   **缺省 = 还没有内核**，不是「不陈旧」——拿不到就不判断，不猜。
 *   纯新增可选字段，故 minor。
 * 2.8（2026-08-10）：新增 `listVariables`（②-A · K5 · S14）。
 *   响应是**三态**而不是一个列表：「不支持 + 原因」与「支持但为空」
 *   必须分得开——混成空列表就是把「我们没去问」说成「这里什么都没有」。
 *   纯新增，故 minor。
 * 2.9（2026-08-10）：新增 `getInterpreters` / `setInterpreter`。
 *   **两个解释器路径是调用 Python / R 的机制**（作者定）：没配就不能用，
 *   而不是退回某个扫描出来的默认——猜一个的后果不是跑不起来，
 *   是**跑在了另一个环境里而不自知**。
 *   **没配的那个不给字段**，不是空串：「还没配」与「配了一个空路径」
 *   在界面上要说不同的话。纯新增，故 minor。
 * 2.10（2026-08-10）：新增 `listDirectory` / `readFile`（②-A′ · F2）。
 *   数据科学平台的分水岭之一——**agent 跑完分析，人要能看见产出**。
 *   **只读**：写、删、改名不在这一阶段（它们要走授权门，阶段 ④）。
 *   图片回 base64 而**不回 `file://` 路径**——后者等于把路径守卫的判断权
 *   交给渲染进程。纯新增，故 minor。
 * 2.11（2026-08-10）：新增 `openExternally`（②-A′ · F3）。
 *   **它收的是工作区内的相对路径**，由后端解析并校验之后才交给系统——
 *   直接给绝对路径调 `shell.openPath` 等于把路径守卫绕过去。纯新增，故 minor。
 * 2.12（2026-08-10）：`SessionSummary` 新增可选 `title`。
 *   纯新增字段，老界面照常工作（只是仍然分不清会话）。
 *   **缺省 = 还没说过话**，不是空标题。
 * 2.13（2026-08-10）：新增 `deleteSession` / `deleteProject` / `deletionImpact`。
 *   纯新增。**`deleteProject` 不碰磁盘上的文件夹**——它移除的是工作台里的记录。
 * 2.14（2026-08-10）：新增 `listKnownProviders`。纯新增。
 *   **与 `getProviders` 不是一回事**：那是「我配过谁」，这是「我能配谁」。
 * 2.15（2026-08-10）：`readFile` 新增 `pdf` 一档（②-A′ · F5）。
 *   **与 `image` 分开**：它在界面上走 blob + `<embed>`，交给 Chromium 自带的阅读器；
 *   混进 `image` 会让界面拿 `<img>` 去画 PDF——那是一个空框。
 * 2.16（2026-08-10）：新增 `getEnvironment`（②-B · S17）。纯新增。
 *   **三态**：不支持 / 还没拿到 / 拿到了——一份空快照会被读成
 *   「这个环境什么都没有」，而实情是「我们没问到」。
 * 3.0（2026-08-10）：`SessionSummary` 新增**必填**的 `pinned` / `sortOrder`。
 *   **必填即破坏性**——老服务端不会发这两个字段，新界面的 zod 校验会直接拒。
 *   同批新增 `renameSession` / `setSessionPinned` / `moveSession`。
 *
 *   本可以把它们做成可选来躲开 major。**没有那么做**：
 *   `sortOrder` 缺省时列表该按什么排没有诚实的答案，而「可选 + 各处兜底」
 *   正是 schema v8 那笔烂账的翻版（见 `store/schema.ts` 的说明）。
 * 3.1（2026-08-10）：新增 `reorderSessions`（拖拽排序）。纯新增，故 minor。
 * 3.2（2026-08-10）：transcript 的 `turn` 条目新增可选 `usage`。纯新增。
 *   **缺席 = 不知道**，不是 0——界面据此说的话完全不同。
 * 3.3（2026-08-10）：新增 `createAgent`。纯新增。
 *   **只支持 `kind: native`**——cli 与 pty 要填命令行，在这里顺手支持
 *   等于让一个「加个模型」的按钮悄悄能起任意进程。
 * 3.4（2026-08-10）：新增 `setProviderBaseUrl`；`listKnownProviders` 带上
 *   `needsBaseUrl` / `baseUrls`。纯新增。
 * **4.0（2026-08-10，破坏性）**：`setProviderBaseUrl` → `setProviderConnection`
 *   （多收 `api` / `models`）；`listKnownProviders` 的 `baseUrls` → `connections`
 *   （一个 provider 的三样一起回）。
 *
 *   **两处都是替换，不是新增**，所以 major 递增。本可以两边并存躲开这次 major——
 *   没有那么做：设置里那个编辑器要能改任何一项，而两个写口子（一个只写地址、
 *   一个写三样）迟早会各写各的，那时「我到底改没改上」没有人答得出来。
 *
 *   起因是作者：*「我觉得可以在设置里面，通过 baseUrl、api、models
 *   分别留出可以填写的地方，然后自行填写。」*
 * 4.1（2026-08-11）：`getProviders` 的 `providers[]` 带上 `name`（pi 给的显示名）。
 *   纯新增。作者：*「ds-chat 我感觉不如直接叫 DeepSeek。」*——agent id 是配置里的键，
 *   **是我们的内部标识，不是这家服务的名字**。
 * 4.2（2026-08-11）：新增 `createTemporarySession` / `listTemporarySessions`；
 *   `ProjectSummary` 带上可选的 `temporary`。纯新增。
 *   作者：*「会话其实更倾向于，没有设置工作路径的、或者没有设置项目的临时会话。」*
 *   **临时会话仍然有工作区**（每个一个独立目录）——agent 要有地方读写、
 *   账本要有归属；`temporary` 只是告诉界面它归上面那一列。
 * 4.3（2026-08-11）：新增 `createTerminalSession`。纯新增。
 * 4.8（2026-08-12）：任务——`listTasks` / `createTask` / `setTaskWorkspace`。
 * 4.11（2026-08-12）：`getDefaultWorkspace` / `setDefaultWorkspace`——
 *   App 的默认工作目录（mac 是 `~/DAWN`，Windows 是桌面）。
 * 4.10（2026-08-12）：`listSkills`——把 `.dawn/agents/*.md` 里的子 agent 端出来。
 *   它本来就能跑，只是界面上看不见。**读不进来的文件也一并端出来**。
 * 4.9（2026-08-12）：`deleteTask`——**按 taskId 删**。
 *   界面手上只有「当前项目 + 临时」两拨会话摘要，迁移过来的任务指向别处，
 *   于是那些行既没有删除键也进不了批量。**删除不该需要先认识那段会话。**
 *   纯新增，**旧的 project / session 操作原样保留**：界面与后端不该在同一次
 *   升级里同时换，那样一旦出错就分不清是谁的问题。
 * 4.7（2026-08-12）：`TurnItem.by`——这一轮是谁答的。纯新增。
 *   就地换服务之后，答话的那一行仍标着建会话时那个 agent 名——**界面在说谎**。
 *   **不能一律显示当前那家**：那会把历史也改写。所以每一轮各自记下。
 * 4.6（2026-08-11）：`createRemoteSession`；`SessionSummary.remote`；
 *   会话更新多一种 `cwd`。纯新增。
 *   **起点是那台机器的家目录，由服务端定**——「从哪个目录开始」是一条边界。
 * 4.5（2026-08-11）：远端连接名单——`listConnections` / `saveConnection` /
 *   `removeConnection` / `connectRemote` / `disconnectRemote`，
 *   以及连接状态的推送通道。纯新增。
 *   **`secret` 只进不出**：请求里有，响应里永远没有，只用 `hasSecret` 说配过没有。
 * 4.4（2026-08-11）：工具调用带上 `startedAt` / `endedAt`。纯新增。
 *   因为 bash 不设默认超时（作者定），**「还在跑」与「卡死了」在界面上长得一样**，
 *   唯一能分开两者的是「已经跑了多久」。时刻必须由后端打，界面自己掐表
 *   在重新订阅一个已运行的会话时会从零数起——那是看起来很确定地错。
 *   **终端的 cwd 由服务端定**：给了项目就用项目的工作区，没给就用家目录
 *   （作者：*「如果没有选择的话，那么终端就在家目录下」*）。
 *   不做成 `createSession` 的一个 `cwd` 参数——那等于把「shell 从哪儿开」
 *   的决定权交给渲染进程，而那条边界决定了 `rm -rf .` 会删掉谁。
 * 4.12（2026-08-13）：`writeToSession` 多一个 `images`——**真的把图片送进模型**
 *   （作者：*「是否识别图片，那是 LLM 的事情……别忘了我还有 kimi-2.7」*）。纯新增。
 *
 *   **传的是路径，不是字节。** 读盘、按 provider 上限缩放、转 base64
 *   都在主进程做（pi 的 `processImage`）——渲染进程连 fs 都没有，
 *   让它读文件就得给它一条新的文件读取通道，而**那条通道一旦开出来，
 *   就不只能用来读图片**。边界比省一次拷贝重要。
 *
 *   **不支持图片的运行时必须报错，不许静默丢掉**：一段 pty / cli 会话收到图片时
 *   抛 `invalid_request`。悄悄丢的表现是「我明明附了图，它却说没看见」——
 *   而那种 bug 会被归咎到模型头上。
 * 4.13（2026-08-13）：`images` 从「一串路径」改成判别式联合，多出 `bytes` 一支——
 *   **粘贴板里的图片没有路径**（作者：*「能否……直接复制粘贴图片」*）。
 *   剪贴板里的截图不是磁盘上的一个文件，硬给它编一个临时路径写到盘上，
 *   等于为了迁就形状去制造垃圾文件。
 *
 *   **这是一次破坏性改形**，但 4.12 是同一天加的、还没有任何外部使用者，
 *   所以就地改形比再叠一个字段干净——**两个字段表达同一件事，
 *   迟早有人只填其中一个**。
 * 4.14（2026-08-13）：转录里的 `turn` 多一个 `images`——**发完之后，
 *   对话里要看得见自己附了什么**（作者：*「能否放入到对话窗口里面？」*）。纯新增。
 *
 *   存的是**缩略图的 `data:` URL**，不是原图。转录会被反复读、
 *   会随快照整个发过来，**塞原图进去等于每次切会话都搬一遍几 MB**；
 *   而这里要回答的只是「附的是哪几张」。
 * 5.0（2026-08-13）：**T4 迁移收尾——七个旧操作从协议上摘掉**。
 *   `createSession` / `createTemporarySession` / `openProject` / `getProject` /
 *   `previewTakeover` / `steerSession` / `createAgent`。
 *
 *   **major 递增，因为这是删除**：老界面调它们会得到「不认识这个操作」，
 *   而握手时的版本比对会先一步把话说清楚。
 *
 *   任务模型（4.8 起）之后，「开一段对话」只有一个动作：`createTask`，
 *   工作目录在开口之前选。那七个是它之前的形状——
 *   **它们在界面上早就没有入口了**（这次是先确认渲染进程一个调用点都没有，
 *   才动的协议）。
 *
 *   **留着的那些不是漏网**：`listProjects` / `listSessions` /
 *   `listTemporarySessions` / `deleteProject` / `deletionImpact` /
 *   `deleteSession` / `renameSession` / `setSessionPinned` / `moveSession` /
 *   `reorderSessions` 仍然在用——项目与会话作为**记录**还在（账本挂在上面），
 *   不再作为**入口**存在。摘掉的是入口，不是记录。
 * 5.1（2026-08-13，②-B · R5）：**环境快照从一种变成两种**。
 *   `getEnvironment` 的「拿到了」那一支分成 `kind: "kernel"` 与 `kind: "shell"`；
 *   `RunSummary` 多一个可选的 `environmentSnapshotId`。纯新增，故 minor。
 *
 *   内核快照答的是「这个解释器里有什么」，机器快照答的是「这台机器是什么」——
 *   计划 §3.4：*「两种环境快照，不共用一个名字。」* **它们不可比**：
 *   一台机器上装着三个 conda 环境，机器还是那台机器。塞进一个对象、
 *   靠可空字段区分的话，界面就能写出「版本是 undefined」这种句子，
 *   而真相是它问错了问题。
 *
 *   `RunSummary.environmentSnapshotId` 补的是一个更难看的洞：此前环境只挂在
 *   **溯源链**上（资源 → 产出它的 run → 环境），**Run 自己指不到自己的环境**——
 *   于是 ②-B 那条判据「两次运行都留下可查的 Run 记录，**且记录里有环境快照**」
 *   连内核会话都不成立。**缺省 = 不知道**，不是「没有环境」。
 * 5.2（2026-08-13）：`getPermissionMode` / `setPermissionMode`——**工具权限门**。纯新增。
 *
 *   补的是一个「看起来有、其实没接」的洞：`native.ts` 里那道 `ToolGate` 写好之后
 *   **从来没被传给运行时**，于是 `providers.yaml` 里那行 `capabilities: [chat, exec]`
 *   至今没有任何东西在执行。
 *
 *   **只有两档**（`allow-all` / `deny-risky`），因为只做得到两档：「问一句人」
 *   需要主进程↔界面的一次往返，那条还没有。现在就把「请求批准」的名字占上、
 *   行为却是直接拒绝，正是规格 7.5 禁止的静默偏离。
 *
 *   **它不是沙箱**：沙箱是操作系统层的强制隔离（Codex 走 seatbelt / landlock），
 *   这里是我们代码里的一道门——模型走我们包装过的工具时拦得住，绕过去拦不住。
 *   名字不许比能力大，所以界面上也不叫它沙箱。
 * 5.3（2026-08-14）：`initScienceLayout`——按科研目录结构初始化一个项目。纯新增。
 *
 *   建目录骨架 + 把作者定的产物落位约定写进工作区的 `AGENTS.md`。
 *   **不是我们自己发明的注入路**：pi 的 `DefaultResourceLoader` 本来就读
 *   `AGENTS.md` / `CLAUDE.md`，写成文件模型自然看得到，而且**人能直接改**。
 *   硬编码进系统提示词的话它既看不见也改不动。
 *
 *   **已经有指令文件的项目一个字都不动**，并如实回「没写、为什么、该贴什么」。
 *   那份文件里可能是这个仓库攒了很久的约定，覆盖掉不可撤销。
 * 5.4（2026-08-14）：`readFile` 多一支 `table`——**打开 csv 看见一张表**。纯新增。
 *
 *   此前 `.csv` 落在 `text` 那一支上（`text/csv` 也是 `text/`），
 *   界面上是一坨逗号原文——一个叫 DAWN **Science** 的应用打开数据文件
 *   却看不见数据。首页那张起手卡写着「读一份数据」，点下去底下没有东西接着。
 *
 *   **不起内核**：打开就见，不用先选 R 还是 Python。
 *   **类型是推断的**，所以字段叫 `inferred`——CSV 没有 schema，
 *   把猜出来的摆成事实，下一步就会有人拿它当依据。
 *   **`totalRows` 只有完整读完才给**：没读完却报一个总数，那个数是假的。
 * 5.5（2026-08-14，②）：`kernelOutput` 多一个**可选**的 `language`。纯新增。
 *
 *   一段普通对话可以同时挂 Python 与 R 两台内核（作者定的），
 *   而事件回来时只带内核自己的 sessionId——**不标的话两台的输出混在同一条
 *   转录里就没有判据**。`kind: kernel` 那条既有的路一段会话只有一个内核，
 *   不填即可，**缺席读作「这条转录只有一个内核」**，不是「不知道哪来的」。
 * 5.6（2026-08-15）：`writeToSession` 多一个**可选**的 `behavior`
 *   （`steer` 插队 / `followUp` 排队）。纯新增。
 *
 *   在此之前，上一轮还在跑时又发一条，pi 会拒收并回
 *   `Agent is already processing`。我们先把那条路堵上了（守卫），
 *   但**堵住不是答案**——作者要的是 Hermes / Codex 那种：
 *   *「对话框依旧能传上去，但是却不执行新的内容，而是等上一条结束再执行。」*
 *
 *   **两个词都是 pi 的**（`AgentSession.prompt` 的 `streamingBehavior`）：
 *   `steer` 在当前轮跑完工具、下一次调模型之前送进去；
 *   `followUp` 等这一轮再没有工具调用与插队消息了才送。
 *   Hermes 自己写了 358 行队列，是因为它后端不是 pi；**我们坐在 pi 上，
 *   重写一份就是「学会了，自己写一个」**。放弃的是「排队中那条可以编辑/撤回」。
 *
 *   **不忙时无意义；忙时缺席读作 `followUp`**——排队不丢消息，
 *   而 pi 在流式中没有 behavior 会直接抛错，那时人打的那句话就没了。
 * 5.7（2026-08-15）：MCP 的四个操作——`listMcpServers` / `testMcpServer` /
 *   `setMcpFlag` / `setMcpSecret`。纯新增。
 *
 *   **一次回清楚三件事**：配了哪几台、此刻连没连上、连不上是为什么。
 *   分三个操作去问的话，界面上会出现「配着但不知道状态」的中间态。
 *   `state: unknown` 是**「还没试过」**，与「试过、连不上」是两回事——
 *   后者一定带 `error`。列名单**不顺手去连**：打开一个设置屏就悄悄拉起
 *   五个进程是不能接受的。
 *
 *   `setMcpSecret` **只进不出**：请求里有，任何响应里都没有（与凭证同一条）。
 *   `setMcpFlag` 拨的是本机的两个开关，**它们不写进任何会被分享的文件**——
 *   项目级名单会跟着仓库被 clone，让它声明自己可信等于没有门。
 * 5.8（2026-08-15）：`saveMcpServer` / `removeMcpServer`。纯新增。
 *
 *   作者：*「我准备如何配置其他的 MCP 呢？就和配置大模型或 Skill 似的，
 *   是不是应该搞一个配置的接口？」*——他是对的，而这个仓库早就为同一件事
 *   下过结论（`config/writer.ts` 的文件头：*「让人打开一个 yaml 手写一段，
 *   本身就是这个应用没做完。」*）。
 *
 *   **`saveMcpServer` 收的是 JSON 文本，不是拆好的字段**：每台服务器的
 *   README 给的都是 Claude Desktop 的那一段，让人照着填格子既慢又容易抄漏。
 *   解析在服务端做——**密钥的值在那里就被丢掉了**，永不进配置文件。
 *
 *   存完**原地更新**内存里的名单，不用重启（同加模型那条路）。
 *   删完**顺手断开连接**：不断的话，删掉的那台还在池子里活着、工具还挂着。
 * **6.0（2026-08-15，破坏性）**：`listSkills` → `listSubagents`，
 *   同时新增 `listAgentSkills`。
 *
 *   **major 递增，因为这是改名**：老界面调 `listSkills` 会得到
 *   「不认识这个操作」，而握手时的版本比对会先一步把话说清楚。
 *
 *   本可以让两个名字并存躲开这次 major。**没有那么做**：
 *   「技能」这个词此前同时指两种东西——
 *   **Agent Skill**（写给模型读的说明书，模型自己判断何时用）与
 *   **子 agent**（派一个分身去干活）。作者拍板把「技能」让给前者
 *   （名字跟 Hermes / Codex / Claude 的生态走）。
 *   **两个不同的东西共用一个名字**，正是这个仓库最忌讳的含混——
 *   留着旧名字并存，等于把它永久化。
 */
/**
 * ## 7.11（2026-08-18，分支 `feat/远端文件`）：表格文件的结构化摘要
 *
 * 纯新增，故 minor：`fileDiff.response` 多一个可选的 `table`。
 *
 * **逐行 diff 用在数据表上会骗人**：改一个列名它说「每一行都变了」，
 * 一列换单位（g → mg）它还是说「每一行都变了」，重排它说「全文件重写」。
 * 后两种是数据分析里天天发生的事。所以表格文件在 diff **上方**多一句
 * 结构化的话（「这一列乘了 1000」「一行都没少，只是顺序变了」），
 * 下面仍是那份逐行差异——**两个都在，人自己决定信哪个**。
 *
 * `kind: "skipped"` 是**「是表，但没比」**：太大时只比前面一段会得出错的
 * 结论（前 200 行互为置换 ≠ 一行都没少），**宁可说没比**。
 * 字段整个缺席则是「这里本来就没有摘要可说」——不是表、是新增的、
 * 或者工作区里已经没有它了。**两件事分得开**。
 */
/**
 * ## 7.10（2026-08-18，分支 `feat/远端文件`）：审阅——跟 `git HEAD` 比
 *
 * 纯新增，故 minor：`reviewChanges` / `fileDiff`。
 *
 * **两个来源必须分得开**：`tracked` 是仓库里的改动（会被提交的），
 * `produced` 是账本记得、而 git 看不见的产物。`out/` 这类目录写进
 * `.gitignore` 是科研仓库的常态——只看 git 的话，一次分析生成 40 张图，
 * 这一屏会说「什么都没变」。**git 答不出的那一半，账本答得出。**
 *
 * `baseline: "none"` 是「这个工作区不是 git 仓库」，**如实说不知道，不编**。
 */
/**
 * ## 7.9（2026-08-18，分支 `feat/远端文件`）：删目录，以及删之前先数清楚
 *
 * 纯新增，故 minor：`pathInfo`；`deletePath` 开始接受目录。
 *
 * **数清楚是「自己为自己的数据负责」的前提**：一个只写着 `out/` 的确认框
 * 给不了这个。`counted: "partial"` 时那两个数的意思是「**至少**这么多」——
 * 远端遍历可能很慢，**数不完就如实说，编一个数字比不给数字更坏**。
 */
/**
 * ## 7.8（2026-08-17，分支 `feat/远端文件`）：删一个文件
 *
 * 纯新增，故 minor：`deletePath`。
 *
 * **返回值里那个 `trashed` 是要害**：本地走废纸篓（可恢复），
 * 远端只有 `unlink`（没了就是没了）。界面据它写两套文案——
 * 同一颗按钮、同一个「删除」二字，一边可恢复一边不可恢复，
 * **这次的代价是数据**。
 *
 * 这也推翻了 `files/access.ts` 文件头那句「写、删、改名一概不做」：
 * 那条禁令针对的是 **agent 通过工具去写**（所以它说「要走授权门」，
 * 而授权门管的是 agent）；这次是**人自己点删除**。作者 2026-08-17 拍板。
 */
/**
 * ## 7.7（2026-08-17，分支 `feat/远端文件`）：往服务器上传文件
 *
 * 纯新增，故 minor：`startUpload`。
 *
 * **它有两种回法**：目标已存在且 `onConflict` 是 `ask` 时什么都不做，
 * 回一句「撞名了」，由界面去问「覆盖 / 另存一份 / 取消」，人选完再叫一次。
 * 默默覆盖是这里唯一不能选的——**你可能正在覆盖昨天那一版数据**。
 */
/**
 * ## 7.6（2026-08-17，分支 `feat/远端文件`）：从服务器下载文件
 *
 * 纯新增，故 minor：`getDownloadDir` / `setDownloadDir` /
 * `startDownload` / `transferStatus` / `cancelTransfer`。
 *
 * **`startDownload` 不等传完就返回**，进度由 `transferStatus` 轮询。
 * 推送那条通道是会话专属的（信封里带 `sessionId`），而传输不是会话事件；
 * 另开一条推送通道相对 200ms 轮询的收益，在一根进度条上人眼看不出来。
 *
 * `total` **取不到就缺席**，不拿 0 冒充——那会让进度条一直是满的。
 */
/**
 * ## 7.5（2026-08-17，分支 `feat/远端文件`）：文件操作能指向一台服务器
 *
 * 纯新增，故 minor：`listDirectory` / `readFile` 多一个可选的 `connectionId`，
 * 与 `projectId` **二选一**（两个都给或都不给，都是调用方没想清楚在看哪台机器）。
 *
 * **`path` 的含义跟着变**：本地是相对工作区的，远端是那台机器上的绝对路径。
 * 这一处不对称是有意的——一句 `out/` 在两台机器上指两个地方，
 * 而**本地那条守卫（出不了工作区）在远端没有对应物**：
 * 你就是那个账号本人，SFTP 已经能碰它能碰的一切。
 *
 * 来由：在一段远端会话里打开「文件」，此前看到的是**本机的一个临时目录**
 * ——它不报错，就是安静地给你看错东西。
 */
/**
 * ## 7.4（2026-08-17，分支 `acp`）：`getUsage` 多一格 `silentTurns`
 *
 * 纯新增，故 minor。
 *
 * **来由是拿真适配器撞出来的**：`@zed-industries/claude-code-acp` 0.16.2
 * 的 `session/prompt` 回执只有 `{"stopReason":"end_turn"}`——**没有 usage**
 * （同一天量的 codex 1.4.0 报得很全）。我们照「缺席不补 0」办，
 * 于是那些回合在「用量」那一屏上**完全不出现**。
 *
 * 一屏「一切正常」的统计，比一个标着「不知道」的格子更容易骗人。
 * 所以多这一格，把它们数出来。
 *
 * **措辞只能是「没记到」，不能是「这个适配器不报」**——
 * 本版之前的历史回合也落在这里，而我们分不出这两者。
 */
/**
 * ## 7.3（A3，2026-08-16，分支 `acp`）：会话开关
 *
 * 纯新增，故 minor：快照上多一格 `configOptions`，
 * 外加一个 `setSessionConfigOption` 操作。
 *
 * **ACP 里没有「换模型」这个操作**——它有的是一串开关，每一条是
 * 「选一个」或「开/关」，而**模型只是 `category` 的一个取值**
 * （还有 `mode`、`thought_level`，规范还允许出现我们没见过的）。
 * 所以我们照单全收，**不挑出「模型」那一条塞进原来那颗 pill**：
 * 挑的话，agent 加了新开关我们就看不见了，
 * 而那正是 ACP 比 `cli` 多出来的东西。
 *
 * ## 7.2（A2，2026-08-16，分支 `acp`）：权限询问
 *
 * 纯新增，故 minor：快照上多一格 `pendingPermission`，
 * 外加一个 `answerPermission` 操作。
 *
 * **它为什么不是一条转录条目**：转录说的是「发生过什么」，
 * 而这个是**一个还没结果的问题**——有生命周期，屏幕上还要能点。
 * 混进转录的话，答完之后那张卡还留在历史里、按钮还能按。
 *
 * ## 7.1（A1，2026-08-16，分支 `acp`）：多一种会话种类 `acp`
 *
 * 纯新增，故 minor。**它必须是单独一种，不能混进 `cli`**：
 * 两者的区别不是形态而是**谁说了算**——ACP 那边 agent 会主动问权限，
 * 界面据此多画一样东西（权限卡）。混进 `cli` 会让
 * 「这段会话会不会问我」变成一个问不出来的问题。
 *
 * ## 7.0（S21，2026-08-16）：撤掉 `setUsageBudget`
 *
 * **major，因为这是删操作**——6.1 的界面会调一个 7.0 的服务端不认识的东西，
 * 而握手时的版本比对要先一步把话说清楚。
 *
 * 它只活了一个小时：同一天上午加的「每日预算」，下午被作者撤掉——
 * *「不需要每日预算，因为不用 token，怎么干活呢，对不对」*。
 * **他是对的**：超了我们也不会拦（拦住才是坏事），
 * 那条进度条于是只剩下让人焦虑这一个作用。Codex 那条的分母是它的套餐额度，
 * 我们用的是自己的 key——**没有额度这回事**。
 *
 * 本可以把这个操作留着不管（反正没人调）躲开这次 major。**没有那么做**：
 * 一段没有调用点的协议表面，下一个人会以为它在服役。
 *
 * ## 6.1（S21，2026-08-16）：token 用量
 *
 * 两件都是**加法**，老界面照旧能跑，所以是 minor：
 *
 * 1. **新操作 `getUsage` / `setUsageBudget`**——「设置 → 用量」那一屏。
 * 2. **`Cost` 的 `visible: false` 那一支现在允许带 token 三档。**
 *
 *   第二条修的是一个长期的表达缺口：`visible` 说的一直是**金额**，
 *   而 token 却只能挂在 `visible: true` 上——于是
 *   **「钱看不见、token 看得见」没地方表达**，而那正是我们每一轮的实况
 *   （provider 报 token，一分钱都不报）。结果是账本里一个 token 都没有，
 *   而运行时其实一直知道。作者要做「用量」那一屏时才发现。
 *
 * 7.12（2026-08-20）：视觉服务——`getVision` / `saveVision` / `testVision`。
 *   纯新增。让目录里没声明收图的模型（DeepSeek 等）借一个视觉端点看图。
 *
 * 7.13（2026-08-21）：`setAcpRemoteCapable`——给已接入的 ACP 标上／摘掉「能上服务器」。
 *   纯新增。T3 之前接入的适配器没有这个标记，此前只能删了重加。
 *
 * 7.14（2026-08-21）：远程助理 · 微信——`weixinGetStatus` / `weixinStartLogin` /
 *   `weixinSubmitCode` / `weixinCancelLogin` / `weixinUnbind` / `weixinBindSession`。纯新增。
 *
 * 7.15（2026-08-21）：提示词增强——`enhancePrompt` / `cancelEnhance`。纯新增。
 *
 * 7.16（2026-08-21）：文件面板按名字搜——`searchFiles`。纯新增。
 *
 * 7.17（2026-08-21）：技能管理——`listAgentSkills` 多 `invocation` / `mutable`；
 *   新增 `setSkillInvocation` / `importSkill` / `deleteSkill`。纯新增。
 *
 * 7.18（2026-08-22）：会话归档——`SessionSummary.archivedAt`；`setSessionArchived` /
 *   `listArchivedSessions` / `deleteArchivedSessions`；`deleteSession` 多回 `transcriptTrashed`。纯新增。
 *
 * 7.19（2026-08-22）：定时任务——`listSchedules` / `createSchedule` / `updateSchedule` / `deleteSchedule` /
 *   `runScheduleNow` / `listScheduleRuns`。纯新增。
 *
 * 7.20（2026-08-22）：子 agent 名册——`listSubagents` 多三层 / 分组 / 停用且 `projectId` 可不给；
 *   新增 `setSubagentEnabled` / `importSubagents` / `deleteSubagent`。纯新增。
 *
 * 7.21（2026-08-22）：`exportSession`——一段对话导成 markdown。纯新增。
 * 7.22（2026-08-22）：团队（team-board）——快照多 `team`、更新多一种 `team`。纯新增，没有新操作。
 * 7.23（2026-08-23）：`getAtFileSettings` / `setAtFileSettings`——`@` 引用的第二档（粘贴不算、文件名过滤）。纯新增。
 * 7.24（2026-08-26）：产物——新增实体 `Artifact`、只读操作 `listArtifacts`、
 *   会话事件 `artifactsChanged`（spec `2026-08-26-产物`）。纯新增。
 *
 *   **`artifactsChanged` 只带信封，不带清单**——与 `dropItem` 同一纪律：
 *   事件只说「变了」，数据永远走 `listArtifacts` 现查，两条路径不许分叉。
 *   `listArtifacts` 的 `unknown` 是「`filesCreated` 缺省的那几次工具调用」，
 *   **必须能被数出来**，不许把「不知道」并进「确认没有」。
 *
 * 7.25（2026-08-26）：`readFile` 多一种寻址 `sessionId`——相对会话自己的工作区读。临时会话的产物住在
 *   scratch 根下一层，按 projectId 读差一层（作者首用撞上的）。纯新增。
 *
 * 7.26（2026-08-26）：笔记本（spec `2026-08-26-笔记本`）。transcript 新增 `cell` 项——
 *   你在对话挂着的内核里自己敲的一段，与 agent 跑的 `tool` 项 `run_code` 是两回事。
 *   快照与更新新增 `kernels`（内核状态列表：starting/idle/busy/exited）；
 *   `kernels` 更新与 `team` 同一纪律——**整份换掉**，合并只会多一种「合错了」。
 *   新增操作 `runInKernel`（走与 `run_code` 同一台内核）/ `interruptKernel`
 *   （按 `sessionId` + `language` 这一对定位要中断哪台）。
 *   `listVariables.request` 加可选 `language`——一段对话可能同时挂两台内核，
 *   只给 `sessionId` 分不出问哪台。都是新增，仍是 minor。
 */
/**
 * 7.27（2026-08-26）：`cell` 项加可选 `interrupted: true`——按「中断」停下的那段，面板要标「（已中断）」，
 *   而不是让它与普通报错长得一样。纯新增可选字段，故 minor（与 2.7 同一条）。
 *
 * 7.28（2026-08-27）：`exportNotebook`——笔记本导成 `.ipynb` / `.md`；`exportSession` 的落点改为
 *   项目会话 → `<项目>/docs/`（契约没变，只是目录规则）。纯新增。
 *
 * 7.29（2026-08-27）：`probeInterpreters`——首启向导列本机 Python / R 候选。只读、纯新增。
 *
 * 7.30（2026-09-03）：远程内核——probeInterpreters 可带 connectionId、setRemoteInterpreter、连接记录 interpreters。纯新增可选字段。
 *
 * 7.31（2026-09-04）：远端内核猝死与接回——`KernelState.state` 多 `detached`；`fakeSshControl`（测试专用，
 *   只在 `DAWN_FAKE_SSH=1` 时放行）。纯新增。
 *
 * 7.32（2026-09-06）：应用内更新（规格 `2026-09-06-应用内更新-design.md`）——六个操作
 *   `checkUpdate` / `getUpdateState` / `setUpdatePrefs` / `downloadUpdate` / `cancelUpdate` / `applyUpdate`，
 *   **回同一个信封**（完整状态 + 那个开关）；事件通道多**第四种载荷** `UpdatePush`（推整份状态，
 *   与 `RemoteUpdate`、`remoteList` 同一个模式，在会话那句判据之前按形状分派）。纯新增，故 minor。
 *
 * 7.33（2026-09-09）：`enhancePrompt` 的响应多一个 `borrowed`——**这次改写是不是借了别人的模型**。
 *   起因是作者问「优化输入是不是锁死在某一个 LLM」。答案是没锁死（native 会话用的就是
 *   会话此刻那个模型），**但 cli / ACP 会话和空态屏够不着自己的模型，只能借配置里第一个 native**，
 *   而界面此前对此一个字都不说——响应里早就带着 `model`，界面把它扔了。
 *   「失败/差异必须出声」（规格 7.5）管的正是这一类：不静默降级，也不静默换人。
 *   **只在借了的时候说**：没借时说一遍「用的是你屏幕上那个模型」是纯噪音。纯新增，故 minor。
 *
 * 7.34（2026-09-15）：新增只读操作 `fetchLocalImage`——主进程从**本机地址**取一张图回 base64。
 *   给对话里的 MLAI 案例卡片显示封面用：界面 CSP 不许直接加载 127.0.0.1 的图，也不打算放宽。纯新增，故 minor。
 *
 * 7.35（2026-09-21）：`listKnownProviders` 新增可选 `anthropicProtocol`——整家都走 Anthropic 协议的 provider。
 *   pi 0.86 起这条协议的地址不能带 `/v1`（SDK 自己拼 `/v1/messages`），设置页据此提醒。纯新增，故 minor。
 *
 * 7.36（2026-09-23）：待发单（学自 Codex，spec `2026-09-23-待发消息-design.md`）。新增操作 `editQueue`（取回 / 改插队）、
 *   会话快照可选 `queued` 与更新 `queued`、`abortSession` 响应可选 `withdrawn`（停下时排着的话交回界面）。
 *   **语义有一处变了**：native 会话忙着时 `writeToSession` 带 `behavior` 的那句话，不再在写的一刻进转录，
 *   而是真送到模型时才进。线上形状全是新增，故 minor。
 *
 * 7.37（2026-09-24）：侧边对话（spec `2026-09-24-侧边对话-design.md`）。新增操作 `setSideSession`——
 *   界面告诉后端坞里挂的是哪段、主区是哪段，后端据此给坞里那段开关只读工具 `read_main_session`。全是新增，故 minor。
 *
 * **8.0（2026-09-25，破坏性）**：调整方向（学自 Codex，spec `2026-09-25-调整方向-design.md`）。
 *   `writeToSession.behavior`：`"steer" | "followUp"` → `"followUp" | "redirect"`；`editQueue.action`：`"remove" | "steer"` →
 *   `"remove" | "redirect"`；`editQueue` 响应的 `withdrawn` 由一条改成数组、`writeToSession` 响应可带 `withdrawn`
 *   （调整方向时重排不上的那几句交回界面）；待发单 `QueuedMessage.behavior` 只剩 `"followUp"`；
 *   `tool` 项加可选 `interrupted: true`（停止 / 调整方向时被停下的那一步）。
 *   **删掉 `steer` 是收窄请求取值**——与 7.0 撤 `setUsageBudget` 同一个理由：不留一个没人调的值躲版本。
 *
 * 8.1（2026-09-27）：上下文用量与压缩（spec `2026-09-27-上下文用量与压缩-design.md`）。
 *   转录新增 `compaction` 项（正在压 / 压完 / 没压成 / 停下了，带摘要与前后用量）；新增操作 `compactSession`；
 *   `getContextUsage` 新增可选 `estimated` / `afterCompaction` / `compactAt`。
 *   **`usedTokens` 的口径变了**：从「最近一次请求的 input + cacheRead」改成 pi 的 `getContextUsage()`
 *   （含上一次输出与缓存写入，再加最近回复之后新加的估值）——与 pi 判自动压缩线同一族函数。形状不变，故仍是 minor。
 *
 * 8.2（2026-09-27）：回退这一轮（spec `2026-09-27-回退这一轮-design.md`）——`previewRewind`（只读）/ `rewindTurn`。
 *   文件那一半坐我们自己的影子存档（`project/checkpoints.ts`），对话那一半坐 pi 的 `navigateTree`。纯新增，故 minor。
 *
 * 8.3（2026-09-27）：子 agent 看得见（spec `2026-09-27-子agent看得见-design.md`）。`subagents` 条目的每个 chip 加可选 `activity`；
 *   快照加可选 `subagent`、更新加 `{ type: "subagent" }`（子转录的头信息）；新增操作 `openSubagent`（打开 / 订阅一段子转录，必要时读盘）
 *   与 `askSubagent`（接着问一个跑完的子 agent，答复不回主 agent）。子转录的 id 形如 `<会话>#sub:<toolCallId>:<序号>`（`subagent-id.ts`）。全是新增，故 minor。
 *
 * 8.4（2026-09-27）：桌面通知（spec `2026-09-27-桌面通知-design.md`）。三个操作 `desktopGetNotify` / `desktopSetNotify` /
 *   `desktopTestNotify`（开关形状与微信 / 飞书同一个，多 `lang` 与只读的 `supported`）；事件通道**第五种载荷** `openSession`
 *   （主进程在通知被点时发，界面据此切会话）；
 *   同一轮（未发布）补 `takePendingOpenSession`（读了就清）：通知被点时窗口还没有 / 页面还没听，推送会丢，界面起来后来**拉**。全是新增，故 minor。
 *   同一轮（未发布）再补：`notice` 条目可选 `failed: true`（这一轮没做成的那句），界面据它收掉「正在等回话」。纯新增可选字段。
 *
 * 8.5（2026-09-27）：会话全文搜索（spec `2026-09-27-会话全文搜索-design.md`）。加只读操作 `searchSessionContent`：
 *   扫 native 会话的 pi 记录，回按段成卡的命中（片段 + 高亮位置 + 与转录同一套的 `itemId` + 第几处 `nth`）与截断计数。只加操作，不动旧形状，故 minor。
 *
 * 8.6（2026-09-27）：先出方案（spec `2026-09-27-先出方案-design.md`）。转录条目新增 `plan`（一版方案：正文、版本、
 *   状态、存档路径）；新增操作 `answerPlan`（批准 / 不做了）。开关不加操作——走已有的 `setSessionConfigOption`（`dawn.plan`）。全是新增，故 minor。
 *   同一轮（未发布，2026-09-28）：`plan` 条目可选 `fileChanged: true`（工作区里那份与批准时不一样了——人两轮之间改过，界面写「你改过」）。纯新增可选字段。
 *
 * 8.7（2026-09-28）：添加模型服务时的「测试」——只读操作 `testProviderKey`：用填着、还没保存的 key（自定义端点再带地址 / 协议 / 模型）
 *   真发一次 1 token，回通了（模型、耗时）或没通（`soft` 区分「key 不对」与「没能判定」）。只加操作，故 minor。
 * 8.8（2026-10-01）：失败的 `notice` 可带可选 `rawError`，供界面折叠展示原始错误；旧 notice 形状不变，故 minor。
 * 8.9（2026-10-01）：`SessionUpdate` 新增 `append`，按 id 与 `text` / `thinking` 字段发送纯追加 delta；其他更新形状不变，故 minor。
 * 8.10（2026-10-08）：新增结构化 question 条目与 answerQuestion 操作，问答状态随快照同步。
 */
/** 8.11: optional native-session next-prompt suggestion. */
/** 8.12: optional turn.at for actual message timestamps, including restored history. */
/** 8.13: Bot CRUD, scoped history and dispatch; optional Bot team fields. */
/** 8.14: persistent Bot peer requests, handoffs and correlated replies in team snapshots. */
/** 8.15: shared Bot Team conversation, nested clarification and user messages. */
/** 8.16 (2026-10-14): 会话标题摘要完成后按 sessionId 推送 title 元信息。 */
/** 8.17 (2026-10-17): tool 条目可选 caseResults，案例卡片不再依赖截断正文。 */
/** 8.18 (2026-10-18): session analysis route snapshot, actions and application-observed evidence. */
/** 8.19 (2026-10-18): listArtifacts 可选路线交付引用，与工具观察的新建事实分开。 */
/** 8.20 (2026-10-18): explicit analysis delivery selection, interpretation and independent verification records. */
/** 8.21: directory transfer jobs, paged entries, cancellation, retry and explicit conflict decisions. */
/** 8.22: selected-file upload batches and paged attention filters. */
/** 8.23: single-file downloads join persistent transfer batches and existing retry/conflict actions. */
/** 8.24: per-language kernel state includes its optional current instance identity. */
/** 8.25: explicit terminal ownership/control and shared PTY dimensions. */
/** 8.26：终端面板默认AI对话，sendTerminalPrompt按确切终端提交自然语言。 */
/** 8.27：桌面模型连接的 CLI 及真实终端模式切换。 */
/** 8.28：终端 Agent 状态附带权威会话与模型，返回会话沿用同一上下文。 */
/** 8.29：终端 Agent 待发图片与按图片 ID 的缩略/原图读取。 */
/** 8.30: scoped terminal history listing and explicit CLI resume identity. */
/** 8.31: read-only effective session permission snapshot for terminal/conversation parity. */
/** 8.32: terminal planning reads the existing session flag and latest plan card. */
/** 8.33: remote terminals share the existing SSH connection and owning conversation. */
/** 8.34: provider catalog exposes credential-free endpoint defaults for setup. */
/** 8.35: endpoint defaults include per-model API and base URL metadata. */
/** 8.40：团队任务可选契约与宿主验收回执；执行权限快照不进入 UI。 */
/** 8.41：可选科学结果载荷、流程检查点摘要和宿主观测；内部冻结设置不进入 UI。 */
/** 8.42：可选内容版本回执、绑定状态及有界科研批量摘要；冻结模板设置留在宿主。 */
/** 8.44：运行中纠偏回执与可恢复的有界科研批量。 */
/** 8.45：会话隔离的只读运行总览。 */
/** 8.46：宿主阶段/锁等待历史与可显式设置的持久会话委派预算。 */
/** 8.47：有界证据交接 v2，正文选择、路线记录与历史验收版本投影。 */
/** 8.48: on-demand, execution-bound original tool record inspection. */
/** 8.49: bind existing run history to the corresponding Team task attempt. */
/** 8.50 (2026-11-08): approved automatic arrangements bind to frozen Team tasks; answerPlan adds explicit execute/stop/finish; snapshots expose plan mapping and pause state. */
/** 8.51: accepted task artifact sources and explicit content checks. */
/** 8.53: optional explicit missing-unit facts in confirmed templates and scientific acceptance. */
/** 8.54: explicit user file browsing beyond the workspace, with canonical directory identity. */
/** 8.55: complete code document reads and optimistic, atomic human saves. */
/** 8.56: optional local tool discovery, explicit executable selections and per-launch local command environments. */
/** 8.57: explicit project creation, display metadata and persistent favorites. */
/** 8.58: explicit thought activity for the shared conversation/terminal process presentation. */
/** 8.59: per-reply model identity and ordered thinking fragments. */
/** 8.60: selected conversation/terminal text context and scoped terminal pending quotes. */
/** 8.61: version-bound PDF reading records and PDF selection sources. */
/** 8.62: PDF region sources and explicit, cancellable page OCR. */
/** 8.66: independent literature libraries, bibliography/Zotero preview imports, source snapshots, figure collections and bilingual Word export. */
/** 8.67: host-observed response timing and pre-tool progress markers on transcript items. */
/** 8.68: session-scoped, tool-free code suggestions. */
/** 8.69: bounded editor metadata and local project actions. */
/** 8.70: interpreter analysis and interactive editor services. */
/** 8.71: lightweight variable inventory for the editor. */
/** 8.72: getEnvironment can target an exact attached kernel instance. */
/** 8.73: native answers expose branchEntryId and createTask accepts contextThroughEntryId. */
/** 8.74: per-session checklist, direct composer provenance, goal controls and review stages. */
/** 8.75: turn-scoped file change summaries and on-demand checkpoint diffs. */
/** 8.76: read-only project layout preview and optional revision check before applying. */
/** 8.77: layout preview includes activation of automatic analysis reports. */
/** 8.78: reserved (unreleased report draft operation removed). */
/** 8.79: optional session token ledger on getContextUsage. */
/** 8.80: conversation analysis steps, selection explanations and explicit report publishing. */
/** 8.81: per-question countdown, manual takeover and attributed model defaults. */
/** 8.82: connected server home directories, folder creation, remote project selection and layout setup. */
/** 8.83: persistent server project folders and offline conversation filing. */
/** 8.84: register a server project and its description without starting a conversation. */
/** 8.85: optional saved remote Python execution, scoped save for rerun and cell progress. */
/** 8.86: user-initiated file dock operations. */
/** 8.87: project folder status, offline previews and relocation. */
/** 8.88: Open a managed SSH terminal before starting an Agent conversation. */
/** 8.89: Persistent research summaries in the owning chat transcript. */
/** 8.90: Session-scoped model overrides on four-role planning requests and planner receipts. */
export const WORKBENCH_PROTOCOL_VERSION = "8.90"

const VERSION_RE = /^(\d+)\.(\d+)$/

function parse(v: string): { major: number; minor: number } | undefined {
  const m = VERSION_RE.exec(v)
  if (!m) return undefined
  return { major: Number(m[1]), minor: Number(m[2]) }
}

/**
 * UI 能否与服务端通话。
 *
 * 规则：
 *   - **major 必须相同** —— major 递增即破坏性变更
 *   - **UI 的 minor 不得高于服务端** —— minor 递增只加字段；
 *     UI 比服务端新，意味着它会去读服务端根本不返回的字段
 *   - 反过来（服务端更新）是允许的：多出来的字段 UI 用不到，无害
 *
 * 格式非法一律判为不兼容——**不抛错也不放行**。放行会让一个畸形的版本号
 * 静默通过握手，那正是握手要防的事。
 */
export function isCompatible(uiVersion: string, serverVersion: string): boolean {
  const ui = parse(uiVersion)
  const server = parse(serverVersion)
  if (!ui || !server) return false
  return ui.major === server.major && ui.minor <= server.minor
}

/** 8.36: optional artifact observations, source history and selected result retention. */

/** 8.37: public GitHub Skill discovery, pinned previews, installation and offline origin records. */
/** 8.38: installed Skill package inspection, personal tags, bulk invocation and live session refresh. */

/** 8.39: host-issued Skill instruction-read receipts on tool records. */

/** 8.52: session-owned confirmed scientific planning sources and read-only contract catalog. */
