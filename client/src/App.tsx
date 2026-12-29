import { FormEvent, useEffect, useRef, useState } from "react";

const SPLASH_IMAGE = "/art/splash-screen.webp";
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

type Screen = "splash" | "rotate" | "checking" | "create" | "resume" | "error" | "telegram";
type District = { id: string; name: string };

type BootstrapResponse = { district: District | null };

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string;
        ready?: () => void;
        expand?: () => void;
        setHeaderColor?: (color: string) => void;
        setBackgroundColor?: (color: string) => void;
        requestFullscreen?: () => void;
        lockOrientation?: () => void;
      };
    };
  }
}

function isLandscape() {
  return window.matchMedia("(orientation: landscape)").matches;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("splash");
  const [imageFailed, setImageFailed] = useState(false);
  const [districtName, setDistrictName] = useState("");
  const [district, setDistrict] = useState<District | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [constructionOpen, setConstructionOpen] = useState(false);
  const bootstrapStarted = useRef(false);

  useEffect(() => {
    const telegram = window.Telegram?.WebApp;
    telegram?.ready?.();
    telegram?.expand?.();
    telegram?.setHeaderColor?.("#9bc9e8");
    telegram?.setBackgroundColor?.("#a9d2ee");

    const image = new Image();
    image.src = SPLASH_IMAGE;
    image.onload = () => window.setTimeout(() => {
      if (!telegram?.initData) {
        setScreen("telegram");
        return;
      }
      if (isLandscape()) {
        bootstrapStarted.current = true;
        void loadPlayer(telegram.initData);
      } else {
        setScreen("rotate");
      }
    }, 900);
    image.onerror = () => setImageFailed(true);
  }, []);

  useEffect(() => {
    if (screen !== "rotate") return;
    const onOrientationChange = () => {
      if (!isLandscape() || bootstrapStarted.current) return;
      const initData = window.Telegram?.WebApp?.initData;
      if (!initData) {
        setScreen("telegram");
        return;
      }
      bootstrapStarted.current = true;
      try {
        window.Telegram?.WebApp?.lockOrientation?.();
      } catch {
        // Orientation locking is optional; the in-app prompt remains the fallback.
      }
      void loadPlayer(initData);
    };
    window.addEventListener("resize", onOrientationChange);
    window.addEventListener("orientationchange", onOrientationChange);
    onOrientationChange();
    return () => {
      window.removeEventListener("resize", onOrientationChange);
      window.removeEventListener("orientationchange", onOrientationChange);
    };
  }, [screen]);

  async function loadPlayer(initData: string) {
    setScreen("checking");
    try {
      const response = await fetch(`${API_BASE_URL}/api/player/bootstrap`, {
        headers: { "X-Telegram-Init-Data": initData }
      });
      if (!response.ok) throw new Error(response.status === 503
        ? "Сервер игры пока не подключён. Попробуй позже."
        : "Не удалось загрузить данные игрока.");
      const data = await response.json() as BootstrapResponse;
      if (data.district) {
        setDistrict(data.district);
        setScreen("resume");
      } else {
        setScreen("create");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка соединения.");
      setScreen("error");
    }
  }

  async function createDistrict(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = districtName.trim();
    if (name.length < 3 || name.length > 24) {
      setMessage("Название должно содержать от 3 до 24 символов.");
      return;
    }
    const initData = window.Telegram?.WebApp?.initData;
    if (!initData) {
      setMessage("Создание района доступно только внутри Telegram.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`${API_BASE_URL}/api/districts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Init-Data": initData
        },
        body: JSON.stringify({ name })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "Не удалось создать район.");
      setDistrict(data.district);
      setScreen("resume");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка соединения.");
    } finally {
      setBusy(false);
    }
  }

  if (screen === "resume" && district) {
    return <main className={`yard-screen${constructionOpen ? " is-construction" : ""}`}><div className="yard-scene">
      <img className="yard-scene__art" src="/art/yard-background.webp" alt="Игровой двор района" />
      <svg className="yard-build-slots" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <g className="yard-build-cell" data-slot-id="plot-01">
          <polygon className="yard-build-slot" points="278,300 320,294 326,329 284,335" />
          <polygon className="yard-build-slot__inner" points="284,303 317,298 321,326 287,331" />
          <path className="yard-build-slot__corners" d="M 278 300 l 8 0 M 320 294 l 0 8 M 326 329 l -8 0 M 284 335 l 0 -8" />
          <circle className="yard-build-spark" cx="302" cy="314" r="2.1" />
          <circle className="yard-build-spark yard-build-spark--second" cx="314" cy="324" r="1.5" />
        </g>
        <g className="yard-build-cell" data-slot-id="plot-02">
          <polygon className="yard-build-slot" points="330,292 372,286 378,321 336,327" />
          <polygon className="yard-build-slot__inner" points="336,295 369,290 373,318 339,323" />
          <path className="yard-build-slot__corners" d="M 330 292 l 8 0 M 372 286 l 0 8 M 378 321 l -8 0 M 336 327 l 0 -8" />
          <circle className="yard-build-spark" cx="354" cy="306" r="2.1" />
          <circle className="yard-build-spark yard-build-spark--second" cx="366" cy="316" r="1.5" />
        </g>
        <g className="yard-build-cell" data-slot-id="plot-03">
          <polygon className="yard-build-slot" points="382,284 424,278 430,313 388,319" />
          <polygon className="yard-build-slot__inner" points="388,287 421,282 425,310 391,315" />
          <path className="yard-build-slot__corners" d="M 382 284 l 8 0 M 424 278 l 0 8 M 430 313 l -8 0 M 388 319 l 0 -8" />
          <circle className="yard-build-spark" cx="406" cy="298" r="2.1" />
          <circle className="yard-build-spark yard-build-spark--second" cx="418" cy="308" r="1.5" />
        </g>
        <g className="yard-build-cell" data-slot-id="plot-04">
          <polygon className="yard-build-slot" points="850,313 892,307 898,342 856,348" />
          <polygon className="yard-build-slot__inner" points="856,316 889,311 893,339 859,344" />
          <path className="yard-build-slot__corners" d="M 850 313 l 8 0 M 892 307 l 0 8 M 898 342 l -8 0 M 856 348 l 0 -8" />
          <circle className="yard-build-spark" cx="874" cy="327" r="2.1" />
          <circle className="yard-build-spark yard-build-spark--second" cx="886" cy="337" r="1.5" />
        </g>
        <g className="yard-build-cell" data-slot-id="plot-05">
          <polygon className="yard-build-slot" points="902,305 944,299 950,334 908,340" />
          <polygon className="yard-build-slot__inner" points="908,308 941,303 945,331 911,336" />
          <path className="yard-build-slot__corners" d="M 902 305 l 8 0 M 944 299 l 0 8 M 950 334 l -8 0 M 908 340 l 0 -8" />
          <circle className="yard-build-spark" cx="926" cy="319" r="2.1" />
          <circle className="yard-build-spark yard-build-spark--second" cx="938" cy="329" r="1.5" />
        </g>
        <g className="yard-build-cell" data-slot-id="plot-06">
          <polygon className="yard-build-slot" points="954,297 996,291 1002,326 960,332" />
          <polygon className="yard-build-slot__inner" points="960,300 993,295 997,323 963,328" />
          <path className="yard-build-slot__corners" d="M 954 297 l 8 0 M 996 291 l 0 8 M 1002 326 l -8 0 M 960 332 l 0 -8" />
          <circle className="yard-build-spark" cx="978" cy="311" r="2.1" />
          <circle className="yard-build-spark yard-build-spark--second" cx="990" cy="321" r="1.5" />
        </g>
      </svg>
      <div className="yard-scene__shade" />
      <header className="yard-topbar">
        <div className="yard-district"><small>ТВОЙ РАЙОН</small><strong>{district.name}</strong></div>
      </header>
      <nav className="yard-nav" aria-label="Игровое меню">
        <button className={`yard-nav__item${constructionOpen ? " is-active" : ""}`} type="button" aria-pressed={constructionOpen} onClick={() => setConstructionOpen(open => !open)}>
          <span aria-hidden="true">🏗️</span><small>{constructionOpen ? "Закрыть стройку" : "Стройка"}</small>
        </button>
      </nav>
    </div></main>;
  }

  if (screen === "splash") {
    return <main className="splash" aria-label="РАЙОН: СВОИ">
      {!imageFailed ? <img className="splash__image splash__image--ready" src={SPLASH_IMAGE} alt="РАЙОН: СВОИ" /> :
        <section className="splash__error" role="alert"><strong>РАЙОН: СВОИ</strong><span>Не удалось загрузить заставку.</span><button onClick={() => window.location.reload()}>Повторить</button></section>}
      {!imageFailed && <div className="splash__loading"><span className="splash__loading-label">ЗАГРУЗКА...</span><span className="splash__track"><span /></span></div>}
    </main>;
  }

  if (screen === "rotate") {
    return <main className="rotate-screen" aria-label="Поверните устройство">
      <div className="rotate-screen__glow" />
      <div className="rotate-screen__content">
        <div className="rotate-screen__phone" aria-hidden="true"><span /></div>
        <span className="rotate-screen__eyebrow">РАЙОН: СВОИ</span>
        <h1>Поверните устройство</h1>
        <p>Для комфортной игры переведите телефон в горизонтальное положение.</p>
        <div className="rotate-screen__hint"><span /> Ожидаем поворот экрана</div>
      </div>
    </main>;
  }

  return <main className="entry">
    <div className="entry__backdrop" />
    <section className="entry__panel">
      <div className="entry__brand">РАЙОН: СВОИ</div>
      {screen === "checking" && <>
        <div className="entry__spinner" />
        <h1>Проверяем твой район</h1>
        <p>Подключаемся к игровому серверу...</p>
      </>}
      {screen === "telegram" && <>
        <h1>Открой игру в Telegram</h1>
        <p>Чтобы создать и сохранить свой район, запусти мини-приложение через бота <strong>@Rayonsvoibot</strong>.</p>
      </>}
      {screen === "create" && <>
        <span className="entry__eyebrow">ТВОЯ ИСТОРИЯ НАЧИНАЕТСЯ ЗДЕСЬ</span>
        <h1>Создай свой район</h1>
        <p>Придумай название. Это будет твоя территория.</p>
        <form onSubmit={createDistrict}>
          <label htmlFor="district-name">Название района</label>
          <input id="district-name" value={districtName} onChange={e => setDistrictName(e.target.value)} minLength={3} maxLength={24} placeholder="Например, Южный" autoComplete="off" required />
          <span className="entry__hint">От 3 до 24 символов</span>
          <button className="entry__button" type="submit" disabled={busy || districtName.trim().length < 3}>{busy ? "СОЗДАЁМ..." : "СОЗДАТЬ РАЙОН"}</button>
        </form>
      </>}
      {screen === "resume" && <>
        <span className="entry__eyebrow">СНОВА ДОМА</span>
        <h1>Твой район найден</h1>
        <p className="entry__district">{district?.name}</p>
        <p>Сохранённые данные получены. Следующий этап — подключение игрового двора.</p>
      </>}
      {screen === "error" && <>
        <h1>Не удалось подключиться</h1>
        <p>{message}</p>
        <button className="entry__button" onClick={() => {
          const initData = window.Telegram?.WebApp?.initData;
          if (initData) void loadPlayer(initData);
          else setScreen("telegram");
        }}>ПОВТОРИТЬ</button>
      </>}
      {message && screen === "create" && <p className="entry__message" role="alert">{message}</p>}
    </section>
  </main>;
}
