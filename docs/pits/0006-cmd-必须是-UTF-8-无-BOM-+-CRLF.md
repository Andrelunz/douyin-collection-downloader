# 坑 6 · `.cmd` 必须是 UTF-8 无 BOM + CRLF

> 何时读：写或改 .cmd
> 类：平台
> 为什么单独成篇：坑号要被热层和其它坑按号引用，必须独立成条。
> 症状 / 关键词：UTF-8 无 BOM / CRLF

LF 会让 cmd 报
   `'not' is not recognized as an internal or external command`。
