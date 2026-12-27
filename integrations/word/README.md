# 在 Word 正文里引用 DAWN 题录

[DAWNCitations.bas](DAWNCitations.bas) 是可选的桌面 Word VBA 模块。它只读取当前文档中已嵌入的 `DAWN1`、`DAWN2` 等题录。无需联网，不连接 DAWN 或 Zotero，不改全局源库。普通 Word 导出无需安装此模块。

## 试用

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
