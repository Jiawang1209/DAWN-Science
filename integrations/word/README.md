# 在 Word 正文里引用 DAWN 题录

[DAWNCitations.bas](DAWNCitations.bas) 是可选的桌面 Word VBA 模块。它只读取当前文档中已嵌入的 `DAWN1`、`DAWN2` 等题录。无需联网，不连接 DAWN 或 Zotero，不改全局源库。普通 Word 导出无需安装此模块。

## 在 Word 修改正文，再回 DAWN 核对

这项功能只需要 DOCX，无需运行下面的 VBA 模块。

1. 从 DAWN 的「综述 → 论文与组会」打开「Word 动态引文与参考文献域」，导出一份含已核题录的文稿。DAWN 使用匿名书签定位每条论断。
2. 用 Word 编辑文稿副本，保留原书签及引文域。先接受或拒绝跟踪修订，再将工作副本保存为 DOCX。使用 Word 刷新引文和书目域时，缓存的样式会改为 Word 自身样式。
3. 在原 DAWN 专题中打开「论文与组会 → 核对 Word 修订稿」，选择文件。逐条对照并勾选，采纳后原证据链接及笔记仍保留，改过的论断需要重新评估支持程度。
4. 如果本地正文或来源已有改变，或修订稿出现书签异常、引文不一致、跨段和复杂对象，请在综述中手工核实。不会自动删除缺失段落或创建新论断。书签仅用于定位和发现旧副本，不能证明文件来源。

支持本轮动态导出的单段书签正文。只接收 24 MiB 以内的 DOCX，正文 XML 解压上限 5 MiB。Word 中另存为 DOCM 后应先另存一份不带宏的 DOCX 再核对。Word for Mac 16.61 已在独立测试文稿中实际刷新动态域、修改正文、保存并由 DAWN 重新读取。

## 在文稿副本中试用可选的 VBA 模块

1. 在 DAWN「综述 → 论文与组会」勾选「Word 动态引文与参考文献域」，导出含已核来源的文稿。保留原件，在支持 VBA 和引文功能的桌面 Word 中将副本另存为 `.docm`。
2. 审阅模块源码。若本机策略允许，在 Word 的 Visual Basic 编辑器选中**这份副本的工程**，用「文件 → 导入文件」选择 `DAWNCitations.bas`。不要导入全局模板，不要降低宏安全设置。没有自动安装或自动运行步骤。
3. 将光标放在正文的普通文字间，不要选中文字。手动运行 `DAWNInsertCitation`，输入完整标签或题名的一部分。逐条预览时选择 Yes 插入，No 查看下一个，Cancel 退出。题名可输入中文。
4. 需要刷新时手动运行 `DAWNRefreshCitations`，确认后按 Word 自身样式更新。若需保留 DAWN 的 CSL 样式，使用未刷新原件。分享时可另存为无宏的 `.docx`。

## 范围与验收

- 模块要求活动文稿正是导入模块的工作副本。只读、受保护的文档不可操作。已有选择、页眉脚注或域内光标无法插入。
- 刷新只处理正文中可识别的 `CITATION DAWN1`、`CITATION DAWN1 \m DAWN2` 等纯 DAWN 引文及普通 `BIBLIOGRAPHY` 域。遇到锁定域、含有子域的域、未知来源、混合引用或其他开关会跳过。Word 重排书目时可能包含本篇其他已引来源。不会批量刷新其他域。
- 题录标签是识别约定，不能证明来源真实性。运行前请核对题名。建议先在副本中测试取消、选中文本时拒绝、插入单条和刷新组合引用，并检查无关域未变化。
- 在本目录执行 `python3 check_word_module.py` 可静态检查 ASCII 编码、入口及操作范围。追加一个本机导出的动态 `.docx` 文件路径可核对标签和域格式。静态检查不执行宏，不能代替在 Word 中编译和实测。

## 官方接口

当前文稿题录由 [Document.Bibliography](https://learn.microsoft.com/en-us/office/vba/api/word.document.bibliography) 和 [Bibliography.Sources](https://learn.microsoft.com/en-us/office/vba/api/word.bibliography.sources) 提供。查找使用 [Source.Tag](https://learn.microsoft.com/en-us/office/vba/api/word.source.tag) 和 [Source.Field](https://learn.microsoft.com/en-us/office/vba/api/word.source.field)。

[Fields.Add](https://learn.microsoft.com/en-us/office/vba/api/word.fields.add) 会替换非折叠范围，因此插入前复核光标。刷新时按 [WdFieldType](https://learn.microsoft.com/en-us/office/vba/api/word.wdfieldtype) 和 [Field.Code](https://learn.microsoft.com/en-us/office/vba/api/word.field.code) 筛选，再逐个调用 [Field.Update](https://learn.microsoft.com/en-us/office/vba/api/word.field.update)。
