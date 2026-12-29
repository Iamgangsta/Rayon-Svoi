import { FormEvent, useEffect, useRef, useState } from "react";
import { CONSTRUCTION_SLOTS, slotCornerMarks, slotPolygon } from "./constructionSlots";

const SPLASH_IMAGE = "/art/splash-screen.webp";
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

type Screen = "splash" | "rotate" | "checking" | "create" | "resume" | "error" | "telegram";
type District = { id: string; name: string };

type BootstrapResponse = { district: District | null };
type PlacedBuilding = { slot_id: string; building_type: string; status: "placed" | "building" | "complete"; placed_at: string };
type ConstructionResponse = { buildings: PlacedBuilding[] };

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
  const [placedBuildings, setPlacedBuildings] = useState<Record<string, PlacedBuilding>>({});
  const [constructionLoadError, setConstructionLoadError] = useState("");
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

  useEffect(() => {
    if (!district) return;
    const initData = window.Telegram?.WebApp?.initData;
    if (!initData) return;
    const controller = new AbortController();
    void fetch(`${API_BASE_URL}/api/districts/${encodeURIComponent(district.id)}/construction`, {
      headers: { "X-Telegram-Init-Data": initData }, signal: controller.signal
    }).then(async response => {
      if (!response.ok) throw new Error("Не удалось загрузить постройки района.");
      return await response.json() as ConstructionResponse;
    }).then(data => {
      setPlacedBuildings(Object.fromEntries(data.buildings.map(building => [building.slot_id, building])));
      setConstructionLoadError("");
    }).catch(error => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setConstructionLoadError(error instanceof Error ? error.message : "Ошибка загрузки построек.");
    });
    return () => controller.abort();
  }, [district]);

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
        {CONSTRUCTION_SLOTS.map((slot) => (
          <g className={`yard-build-cell${placedBuildings[slot.id] ? " is-occupied" : ""}`} data-slot-id={slot.id} key={slot.id}>
            <polygon className="yard-build-slot" points={slotPolygon(slot.corners)} />
            <polygon className="yard-build-slot__inner" points={slotPolygon(slot.corners, 0.14)} />
            <path className="yard-build-slot__corners" d={slotCornerMarks(slot.corners)} />
            <circle className="yard-build-spark" cx={slot.spark[0]} cy={slot.spark[1]} r="2.1" />
            <circle className="yard-build-spark yard-build-spark--second" cx={slot.secondarySpark[0]} cy={slot.secondarySpark[1]} r="1.5" />
          </g>
        ))}
      </svg>
      <div className="yard-scene__shade" />
      <header className="yard-topbar">
        <div className="yard-district"><small>ТВОЙ РАЙОН</small><strong>{district.name}</strong></div>\n        <div className="yard-building-count" aria-live="polite">Зданий: {Object.keys(placedBuildings).length}</div>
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
