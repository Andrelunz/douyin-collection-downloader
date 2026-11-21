# 坑 11 · `content-visibility: auto` 和 IntersectionObserver 互斥

屏幕外被跳过的内容不会触发 IO
    回调，封面永远停在加载态。要懒加载就只靠 IO，别叠 content-visibility。
