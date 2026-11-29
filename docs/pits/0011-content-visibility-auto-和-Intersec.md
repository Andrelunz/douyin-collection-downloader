# 坑 11 · `content-visibility: auto` 和 IntersectionObserver 互斥

> 何时读：同时用 content-visibility 和 IO
> 类：平台
> 为什么单独成篇：坑号要被热层和其它坑按号引用，必须独立成条。
> 症状 / 关键词：互斥 / 不触发

屏幕外被跳过的内容不会触发 IO
    回调，封面永远停在加载态。要懒加载就只靠 IO，别叠 content-visibility。
