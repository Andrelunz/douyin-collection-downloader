import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  api,
  fileUrl,
  formatSize,
  formatTime,
  type LibraryAuthor,
  type LibraryItem,
  type LibraryPage,
} from "./api";

const IMAGE_EXT = /\.(jpe?g|png|webp|bmp|gif|heic|avif)$/i;

type Mode = "works" | "authors";
type Kind = "all" | "video" | "album";
type Sort = "works" | "updated";

/** 网格里的封面：一律让主进程出 480px 缩略图（视频取首帧、图片缩放），
 *  存过盘的直接读缓存。不要直接 <img> 拉原图 —— 一张几 MB 的高清图解码就会卡一帧。 */
function Cover(props: { path: string; workId?: string; className?: string; alt?: string }) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const holder = useRef<HTMLDivElement | null>(null);
  const settle = useRef(0);

  // 只有滚到附近、并且停住一小会儿才去要缩略图。
  // 快速滑动时卡片会成片地挂上又卸掉，全都发请求会把主进程的队列堵死。
  useEffect(() => {
    const node = holder.current;
    setVisible(false);
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting) || settle.current) return;
        settle.current = window.setTimeout(() => setVisible(true), 150);
      },
      { rootMargin: "300px 0px" },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.clearTimeout(settle.current);
      settle.current = 0;
    };
  }, [props.path]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setSrc("");
    setFailed(false);
    const bridge = (
      window as unknown as {
        dsh?: { thumb?: (p: string, s?: number, w?: string) => Promise<string | null> };
      }
    ).dsh;
    if (!props.path || !bridge?.thumb) {
      setFailed(true);
      return () => {
        alive = false;
      };
    }
    bridge
      .thumb(props.path, 480, props.workId)
      .then((url) => {
        if (!alive) return;
        if (url) setSrc(url);
        else setFailed(true);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [props.path, props.workId, visible]);
  if (src) {
    return (
      <img
        src={src}
        alt={props.alt ?? ""}
        className={props.className}
        draggable={false}
        decoding="async"
        loading="lazy"
      />
    );
  }

  return (
    <div
      ref={holder}
      className={`flex items-center justify-center bg-gradient-to-br from-zinc-200 to-zinc-300 text-zinc-500 dark:from-zinc-800 dark:to-zinc-900 dark:text-zinc-600 ${props.className ?? ""}`}
    >
      <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.6">
        {failed ? (
          <>
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="M3 15l4-4 4 4 3-3 4 4" />
          </>
        ) : (
          <circle cx="12" cy="12" r="7" strokeDasharray="3 4" />
        )}
      </svg>
    </div>
  );
}

const GAP = 12;
const MIN_CARD = 158;
const TEXT_H = 68;

/**
 * 只渲染看得见的那几行。资料库有五千多个作品，全塞进 DOM 每一帧都要重排，
 * 滚动就会一顿一顿的 —— 所以自己算行高和列数，用一块占位高度撑住滚动条。
 */
function VirtualGrid(props: {
  count: number;
  square: boolean;
  render: (index: number) => ReactNode;
  stateKey: string;
  scrollStore: { current: Record<string, number> };
  ready: boolean;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [scrollTop, setScrollTop] = useState(0);
  const shownKey = useRef("");

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const measure = () =>
      setSize((prev) =>
        prev.width === node.clientWidth && prev.height === node.clientHeight
          ? prev
          : { width: node.clientWidth, height: node.clientHeight },
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // 换视图先把滚动条归零；等这一屏的数据真正回来后再恢复上次的位置。
  // 数据没回来就恢复，会被旧列表的高度截断成 0，位置就真丢了。
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    if (shownKey.current !== props.stateKey) {
      shownKey.current = props.stateKey;
      node.scrollTop = 0;
      setScrollTop(0);
    }
    if (!props.ready) return;
    const target = props.scrollStore.current[props.stateKey] ?? 0;
    node.scrollTop = target;
    const actual = node.scrollTop;
    props.scrollStore.current[props.stateKey] = actual;
    setScrollTop((prev) => (prev === actual ? prev : actual));
  }, [props.stateKey, props.ready, props.scrollStore]);

  const cols = Math.max(1, Math.floor((size.width + GAP) / (MIN_CARD + GAP)));
  const itemW = size.width > 0 ? (size.width - GAP * (cols - 1)) / cols : MIN_CARD;
  const cardH = (props.square ? itemW : (itemW * 5) / 4) + TEXT_H;
  const rowH = cardH + GAP;
  const rows = Math.ceil(props.count / cols);
  const firstRow = Math.max(0, Math.min(Math.max(rows - 1, 0), Math.floor(scrollTop / rowH) - 2));
  const lastRow = Math.min(rows, firstRow + Math.ceil((size.height || 600) / rowH) + 3);

  // 一行一个 flex 容器，高度写死 cardH —— 卡片里的文字再多也撑不高这一行。
  const lineItems: ReactNode[] = [];
  for (let row = firstRow; row < lastRow; row += 1) {
    const cells: ReactNode[] = [];
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col;
      if (index >= props.count) break;
      cells.push(
        <div key={index} className="h-full" style={{ width: itemW, flex: "0 0 auto" }}>
          {props.render(index)}
        </div>,
      );
    }
    lineItems.push(
      <div key={row} className="flex" style={{ gap: GAP, height: cardH }}>
        {cells}
      </div>,
    );
  }

  return (
    <div
      ref={box}
      className="min-h-0 flex-1 overflow-y-auto pb-4"
      onScroll={(event) => {
        const top = event.currentTarget.scrollTop;
        if (props.ready) props.scrollStore.current[props.stateKey] = top;
        setScrollTop(top);
      }}
    >
      <div style={{ height: rows * rowH, display: "flex", flexDirection: "column", gap: GAP }}>
        <div style={{ height: firstRow * rowH, flex: "0 0 auto" }} />
        {lineItems}
      </div>
    </div>
  );
}

/** 资料库：所有查看都在应用里完成，不弹资源管理器、不开外部播放器。 */
export const LibraryTab = memo(function LibraryTab(props: {
  active: boolean;
  refreshKey: number;
  focus?: { workId: string; nonce: number } | null;
  onError: (message: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("works");
  const [kind, setKind] = useState<Kind>("all");
  const [author, setAuthor] = useState("");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [items, setItems] = useState<(LibraryItem | LibraryAuthor)[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<LibraryItem | null>(null);
  const [lightbox, setLightbox] = useState<{ files: string[]; index: number } | null>(null);
  const [hideSmall, setHideSmall] = useState(false);
  const [sort, setSort] = useState<Sort>("works");
  const [loose, setLoose] = useState(false);
  const [returnToAuthors, setReturnToAuthors] = useState(false);
  const [loadedKey, setLoadedKey] = useState("");
  const [warm, setWarm] = useState<{ running: boolean; message: string }>({
    running: false,
    message: "",
  });
  const [warmStatus, setWarmStatus] = useState<{
    running: boolean;
    pending: number;
    total: number;
    done: number;
    failed: number;
  } | null>(null);
  const scrollStore = useRef<Record<string, number>>({});
  const requestId = useRef(0);

  const serverKey = `${mode}|${debounced}|${kind}|${author}|${sort}|${loose}`;
  const viewKey = mode === "authors" ? `${serverKey}|${hideSmall}` : serverKey;

  // 作者视角下可以藏掉只攒了一两个作品的作者（全量已拉完，前端筛就行）
  const shown = useMemo(() => {
    if (mode !== "authors" || !hideSmall) return items;
    return items.filter((item) => !("works" in item) || (item as LibraryAuthor).works > 2);
  }, [items, mode, hideSmall]);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 260);
    return () => clearTimeout(timer);
  }, [query]);

  // 后台抽帧进度（工作进程写的状态文件），每 2 秒看一眼。
  useEffect(() => {
    const bridge = (
      window as unknown as {
        dsh?: {
          warmStatus?: () => Promise<{
            running: boolean;
            pending: number;
            total: number;
            done: number;
            failed: number;
          }>;
        };
      }
    ).dsh;
    if (!bridge?.warmStatus) return;
    let alive = true;
    const poll = () => {
      bridge
        .warmStatus!()
        .then((status) => {
          if (alive) setWarmStatus(status);
        })
        .catch(() => {});
    };
    poll();
    const timer = setInterval(poll, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const page: LibraryPage = await api.library({
        q: debounced,
        kind,
        mode,
        author: mode === "works" ? author : "",
        sort,
        loose: mode === "works" ? loose : false,
        offset: 0,
        limit: 0, // 全量一次拉完，前端自己用 CSS 延迟渲染
      });
      if (id !== requestId.current) return;
      setTotal(page.total);
      setItems(page.items);
      setLoadedKey(serverKey);
    } catch (error) {
      props.onError((error as Error).message);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [debounced, kind, mode, author, sort, loose, props.onError, serverKey]);

  // 切页/切模式/改搜索/任务跑完都从头拉；离开这个页签就不必拉
  useEffect(() => {
    if (props.active) load().catch(() => {});
  }, [props.active, props.refreshKey, load]);

  const showAuthor = useCallback((name: string, fromAuthors = false) => {
    setMode("works");
    setKind("all");
    setAuthor(name);
    setReturnToAuthors(fromAuthors);
  }, []);
  const backToAuthors = useCallback(() => {
    setMode("authors");
    setAuthor("");
    setReturnToAuthors(false);
  }, []);

  // 手动把「所有纯视频作品」的封面首帧抽出来存缓存；已缓存的主进程会跳过。
  const warmVideoThumbs = useCallback(async () => {
    if (warm.running) return;
    setWarm({ running: true, message: "正在读取视频列表…" });
    try {
      const page = await api.library({
        kind: "video",
        mode: "works",
        sort: "works",
        offset: 0,
        limit: 0,
      });
      const entries = (page.items as LibraryItem[])
        .filter((item) => item.kind === "video")
        .map((item) => ({ workId: item.work_id, path: item.cover }));
      const bridge = (
        window as unknown as {
          dsh?: {
            warmThumbs?: (
              list: { workId: string; path: string }[],
            ) => Promise<{
              total: number;
              queued: number;
              warmed: number;
              skipped: number;
              failed: number;
            }>;
          };
        }
      ).dsh;
      if (!bridge?.warmThumbs) throw new Error("当前版本不支持批量抽帧");
      setWarm({ running: true, message: `正在把 ${entries.length} 个视频交给后台…` });
      const result = await bridge.warmThumbs(entries);
      setWarm({
        running: false,
        message: result.queued
          ? `已交给后台抽取 ${result.queued} 张（跳过已缓存 ${result.skipped} 张），可以继续用，封面会陆续出现`
          : `没有需要新抽的，已缓存跳过 ${result.skipped} 张`,
      });
    } catch (error) {
      setWarm({ running: false, message: (error as Error).message });
    }
  }, [warm.running]);

  // 作品表双击 → 切到这里并直接打开详情（同样不开资源管理器）
  const focusNonce = props.focus?.nonce ?? 0;
  useEffect(() => {
    const workId = props.focus?.workId;
    if (!props.active || !workId) return;
    let alive = true;
    api
      .libraryItem(workId)
      .then((item) => alive && setDetail(item))
      .catch((error) => props.onError((error as Error).message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce, props.active]);

  const renderCard = useCallback(
    (index: number) => {
      const item = shown[index];
      if (!item) return null;
      return "work_id" in item ? (
        <WorkCard key={item.work_id} item={item} onOpen={setDetail} />
      ) : (
        <AuthorCard key={item.name} item={item} onOpen={(name) => showAuthor(name, true)} />
      );
    },
    [shown, showAuthor],
  );

  const warmActive = Boolean(warm.running || (warmStatus?.pending ?? 0) > 0);
  const warmTotal = warmStatus?.total ?? 0;
  const warmDone = (warmStatus?.done ?? 0) + (warmStatus?.failed ?? 0);
  const warmPercent = warmTotal > 0 ? Math.min(100, Math.round((warmDone / warmTotal) * 100)) : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col px-5 pt-4">
      <div className="flex shrink-0 flex-wrap items-center gap-2 pb-3">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={mode === "works" ? "搜标题或作者" : "搜作者"}
          className="w-56 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[13px] outline-none placeholder:text-zinc-400 focus:border-indigo-400 dark:border-zinc-800 dark:bg-zinc-900"
        />

        <div className="flex overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
          {(
            [
              ["works", "作品"],
              ["authors", "作者"],
            ] as [Mode, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              onClick={() => {
                setMode(value);
                setAuthor("");
                setReturnToAuthors(false);
              }}
              className={`px-3 py-1.5 text-[13px] transition ${
                mode === value
                  ? "bg-indigo-500 text-white"
                  : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === "works" && (
          <div className="flex gap-1">
            {(
              [
                ["all", "全部"],
                ["video", "视频"],
                ["album", "图集"],
              ] as [Kind, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                onClick={() => setKind(value)}
                className={`rounded-lg px-2.5 py-1.5 text-[13px] transition ${
                  kind === value
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                }`}
              >
                {label}
              </button>
            ))}
            <button
              onClick={() => setLoose((value) => !value)}
              title="只显示还在 视频/ 和 图集/ 里的作品（还没进 作者/ 目录）"
              className={`rounded-lg px-2.5 py-1.5 text-[13px] transition ${
                loose
                  ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300"
                  : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              }`}
            >
              {loose ? "✓ 只看未归类" : "只看未归类"}
            </button>
          </div>
        )}

        {mode === "authors" && (
          <div className="flex gap-1">
            {(
              [
                ["works", "作品数量"],
                ["updated", "最后更新"],
              ] as [Sort, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                onClick={() => setSort(value)}
                title={value === "works" ? "作品多的排前面" : "最近有更新的排前面"}
                className={`rounded-lg px-2.5 py-1.5 text-[13px] transition ${
                  sort === value
                    ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {mode === "authors" && (
          <button
            onClick={() => setHideSmall((value) => !value)}
            title="只保留有 3 个及以上作品的作者"
            className={`rounded-lg px-2.5 py-1.5 text-[13px] transition ${
              hideSmall
                ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            {hideSmall ? "✓ 隐藏 ≤2 个作品" : "隐藏 ≤2 个作品"}
          </button>
        )}

        {mode === "works" && author && returnToAuthors && (
          <button
            onClick={backToAuthors}
            className="flex items-center gap-1 rounded-full border border-indigo-300 px-2.5 py-1 text-[12px] text-indigo-600 hover:bg-indigo-500/10 dark:border-indigo-700 dark:text-indigo-300"
          >
            ← 返回作者列表
          </button>
        )}

        {author && (
          <button
            onClick={() => {
              setAuthor("");
              setReturnToAuthors(false);
            }}
            className="flex items-center gap-1 rounded-full bg-indigo-500/15 px-2.5 py-1 text-[12px] text-indigo-600 dark:text-indigo-300"
          >
            {author}
            <span className="opacity-60">×</span>
          </button>
        )}

        <span className="ml-auto text-[12px] text-zinc-500 tabular">
          {loading
            ? "读取中…"
            : mode === "works"
              ? `共 ${total} 个作品`
              : `共 ${shown.length} 位作者`}
        </span>
        {warmActive ? (
          <div className="flex items-center gap-2">
            <div className="h-1.5 w-28 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all"
                style={{ width: `${warmPercent}%` }}
              />
            </div>
            <span className="text-[11px] text-zinc-500 tabular">
              {warmDone}/{warmTotal}
            </span>
          </div>
        ) : (
          (warm.message || (warmStatus?.total ?? 0) > 0) && (
            <span className="text-[12px] text-zinc-500">
              {warmStatus && warmStatus.total > 0
                ? `抽帧完成：成功 ${warmStatus.done}，失败 ${warmStatus.failed}`
                : warm.message}
            </span>
          )
        )}
        <button
          onClick={warmVideoThumbs}
          disabled={warm.running || (warmStatus?.pending ?? 0) > 0}
          title="把所有纯视频作品的封面首帧抽出来存到缓存，浏览时不再等"
          className="rounded-lg border border-zinc-200 px-3 py-1.5 text-[13px] text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800"
        >
          {warm.running
            ? "提交中…"
            : (warmStatus?.pending ?? 0) > 0
              ? `后台抽帧中（${warmStatus?.pending}）`
              : "抽视频首帧"}
        </button>
        <button
          onClick={() => load().catch(() => {})}
          className="rounded-lg border border-zinc-200 px-3 py-1.5 text-[13px] text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800"
        >
          重新扫描
        </button>
      </div>

      {shown.length === 0 && !loading ? (
        <div className="flex h-40 items-center justify-center text-[13px] text-zinc-500">
          {mode === "authors" && hideSmall ? "没有 3 个作品以上的作者" : "这里还没有内容，先下载一些作品吧"}
        </div>
      ) : (
        <VirtualGrid
          count={shown.length}
          square={mode === "authors"}
          render={renderCard}
          stateKey={viewKey}
          scrollStore={scrollStore}
          ready={!loading && loadedKey === serverKey}
        />
      )}

      {detail && (
        <DetailModal
          item={detail}
          onClose={() => setDetail(null)}
          onAuthor={(name) => {
            setDetail(null);
            showAuthor(name);
          }}
          onZoom={(files, index) => setLightbox({ files, index })}
        />
      )}

      {lightbox && (
        <Lightbox
          files={lightbox.files}
          index={lightbox.index}
          onIndex={(index) => setLightbox({ ...lightbox, index })}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
});

// 卡片用 memo 包一层：滚动时每帧都会重算要显示哪几行，
// 没变过的卡片就不用跟着重新渲染。
const WorkCard = memo(function WorkCard(props: {
  item: LibraryItem;
  onOpen: (item: LibraryItem) => void;
}) {
  const { item } = props;
  return (
    <div
      className="group flex h-full cursor-pointer flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white transition hover:-translate-y-0.5 hover:border-indigo-400 hover:shadow-lg hover:shadow-indigo-500/10 dark:border-zinc-800 dark:bg-zinc-900/40"
      style={{ contain: "layout paint" }}
      onClick={() => props.onOpen(item)}
    >
      <div className="relative min-h-0 flex-1 overflow-hidden bg-zinc-100 dark:bg-zinc-800">
        <Cover
          path={item.cover}
          workId={item.work_id}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
          alt={item.title}
        />
        <span className="absolute left-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] text-white backdrop-blur">
          {item.kind === "album" ? `图集 ${item.files}` : "视频"}
        </span>
        {item.kind === "video" && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur">
              ▶
            </span>
          </span>
        )}
      </div>
      <div className="shrink-0 overflow-hidden px-2 py-1.5" style={{ height: TEXT_H }}>
        <p className="line-clamp-2 text-[12.5px] leading-snug" title={item.title}>
          {item.title}
        </p>
        <p className="mt-1 truncate text-[11px] text-zinc-500">
          {item.author || "未知作者"} · {formatSize(item.size)}
        </p>
      </div>
    </div>
  );
});

const AuthorCard = memo(function AuthorCard(props: {
  item: LibraryAuthor;
  onOpen: (name: string) => void;
}) {
  const { item } = props;
  const kindText =
    [
      item.videos ? `${item.videos} 个视频` : "",
      item.albums ? `${item.albums} 个图集` : "",
    ]
      .filter(Boolean)
      .join(" · ") || "0 个作品";
  return (
    <div
      className="group flex h-full cursor-pointer flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white transition hover:-translate-y-0.5 hover:border-indigo-400 hover:shadow-lg hover:shadow-indigo-500/10 dark:border-zinc-800 dark:bg-zinc-900/40"
      style={{ contain: "layout paint" }}
      onClick={() => props.onOpen(item.name)}
    >
      <div className="relative min-h-0 flex-1 overflow-hidden bg-zinc-100 dark:bg-zinc-800">
        <Cover
          path={item.cover}
          workId={item.cover_work_id}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
          alt={item.name}
        />
        <span className="absolute right-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] text-white backdrop-blur">
          {item.works} 个作品
        </span>
        <span className="pointer-events-none absolute inset-x-2 bottom-2 rounded-md bg-black/55 px-2 py-1 text-center text-[11px] text-white opacity-0 backdrop-blur transition group-hover:opacity-100">
          在应用内查看 TA 的作品
        </span>
      </div>
      <div className="shrink-0 overflow-hidden px-2 py-1.5" style={{ height: TEXT_H }}>
        <p className="truncate text-[12.5px] font-medium" title={item.name}>
          {item.name}
        </p>
        <p className="mt-1 truncate text-[11px] text-zinc-500">
          {kindText} · {formatSize(item.size)}
        </p>
      </div>
    </div>
  );
});

function DetailModal(props: {
  item: LibraryItem;
  onClose: () => void;
  onAuthor: (name: string) => void;
  onZoom: (files: string[], index: number) => void;
}) {
  const { item } = props;
  const images = item.items.filter((file) => IMAGE_EXT.test(file.name)).map((file) => file.path);
  const video = item.kind === "video" ? item.items[0]?.path : "";

  // 关窗回调每次渲染都是新函数，用 ref 存住，Esc 监听只注册一次
  const closeRef = useRef(props.onClose);
  closeRef.current = props.onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm"
      onClick={props.onClose}
    >
      <div
        className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-4 border-b border-zinc-200 p-4 dark:border-zinc-800">
          <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-zinc-100 dark:bg-zinc-800">
            <Cover path={item.cover} workId={item.work_id} className="h-full w-full object-cover" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[15px] font-medium leading-snug">{item.title}</p>
            <p className="mt-1 text-[12px] text-zinc-500">
              {item.kind === "album" ? `图集 ${item.files} 张` : "视频"} · {formatSize(item.size)} ·{" "}
              {formatTime(item.mtime)}
            </p>
            {item.author && (
              <button
                onClick={() => props.onAuthor(item.author)}
                className="mt-2 rounded-full bg-indigo-500/15 px-2.5 py-1 text-[12px] text-indigo-600 hover:bg-indigo-500/25 dark:text-indigo-300"
              >
                {item.author}
              </button>
            )}
          </div>
          <button
            onClick={props.onClose}
            className="rounded-lg px-2 py-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            ×
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {video && (
            <video
              key={video}
              className="mx-auto max-h-[62vh] w-full rounded-xl bg-black"
              src={fileUrl(video)}
              poster={IMAGE_EXT.test(item.cover) ? fileUrl(item.cover) : undefined}
              preload="metadata"
              controls
              autoPlay
            />
          )}
          {images.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
              {images.map((path, index) => (
                <button
                  key={path}
                  onClick={() => props.onZoom(images, index)}
                  className="group overflow-hidden rounded-lg bg-zinc-100 dark:bg-zinc-800"
                  title="在应用内查看大图"
                >
                  <img
                    src={fileUrl(path)}
                    alt=""
                    loading="lazy"
                    draggable={false}
                    className="aspect-square w-full object-cover transition group-hover:scale-105"
                  />
                </button>
              ))}
            </div>
          )}
          {!video && !images.length && (
            <ul className="space-y-1 text-[12.5px] text-zinc-500">
              {item.items.map((file) => (
                <li key={file.path} className="truncate rounded px-2 py-1">
                  {file.name}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/** 应用内看图：左右切换、Esc 关闭，不打开系统图片查看器。 */
function Lightbox(props: {
  files: string[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}) {
  const { files, index } = props;
  const total = files.length;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") props.onClose();
      if (event.key === "ArrowLeft" && index > 0) props.onIndex(index - 1);
      if (event.key === "ArrowRight" && index < total - 1) props.onIndex(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props, index, total]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/85" onClick={props.onClose}>
      <div className="flex items-center justify-between px-5 py-3 text-[12.5px] text-zinc-300">
        <span className="tabular">
          {index + 1} / {total}
        </span>
        <span className="truncate px-4 opacity-70">{files[index].split(/[\\/]/).pop()}</span>
        <button className="rounded-lg px-2 py-1 hover:bg-white/10" onClick={props.onClose}>
          关闭
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-14 pb-5">
        {index > 0 && (
          <button
            onClick={(event) => {
              event.stopPropagation();
              props.onIndex(index - 1);
            }}
            className="absolute left-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-xl text-white hover:bg-white/20"
          >
            ‹
          </button>
        )}
        <img
          src={fileUrl(files[index])}
          alt=""
          className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          onClick={(event) => event.stopPropagation()}
          draggable={false}
        />
        {index < total - 1 && (
          <button
            onClick={(event) => {
              event.stopPropagation();
              props.onIndex(index + 1);
            }}
            className="absolute right-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-xl text-white hover:bg-white/20"
          >
            ›
          </button>
        )}
      </div>
    </div>
  );
}
